import { describe, expect, it } from "vitest";
import { EventBus } from "../src/core/events";
import { levelOf, levelUpCost, maxHpFor } from "../src/entities/Progression";
import { Inventory } from "../src/items/Inventory";
import { QuestManager } from "../src/quests/QuestManager";
import { questsFor } from "../src/quests/quests";
import { generateLayout } from "../src/world/layout";
import { MemoryStore, SaveSystem, checksum } from "../src/save/SaveSystem";
import { makeGame } from "./helpers";

describe("Inventory", () => {
  it("stacks, respects capacity, and sorts by category then rarity", () => {
    const inv = new Inventory(3);
    expect(inv.add("hollow-bone", 120)).toBe(120); // 99 + 21 in two slots
    expect(inv.usedSlots).toBe(2);
    expect(inv.add("pilgrims-ring")).toBe(1);
    expect(inv.add("crown-shard")).toBe(0); // full
    expect(inv.sorted().map((s) => s.id)).toEqual(["pilgrims-ring", "hollow-bone", "hollow-bone"]);
  });

  it("equips gear into slots and sums stats", () => {
    const inv = new Inventory();
    inv.add("pilgrim-longsword");
    inv.add("pilgrims-ring");
    expect(inv.equip("pilgrim-longsword")).toBe(true);
    expect(inv.equip("pilgrims-ring")).toBe(true);
    expect(inv.equip("hollow-bone")).toBe(false);
    expect(inv.equippedStat("attack")).toBe(58);
    expect(inv.equippedStat("staminaRegen")).toBeCloseTo(0.25);
    inv.unequip("ring");
    expect(inv.equippedStat("staminaRegen")).toBe(0);
    inv.unequip("weapon"); // not allowed in the slice
    expect(inv.isEquipped("pilgrim-longsword")).toBe(true);
  });

  it("round-trips through save data", () => {
    const inv = new Inventory();
    inv.add("hollow-bone", 7);
    inv.add("pilgrims-ring");
    inv.equip("pilgrims-ring");
    const copy = new Inventory();
    copy.load(JSON.parse(JSON.stringify(inv.toData())));
    expect(copy.count("hollow-bone")).toBe(7);
    expect(copy.isEquipped("pilgrims-ring")).toBe(true);
  });
});

describe("Progression", () => {
  it("every level costs more and raises a stat", () => {
    expect(levelUpCost(2)).toBeGreaterThan(levelUpCost(1));
    const base = { vitality: 10, endurance: 10, strength: 10 };
    expect(levelOf(base)).toBe(1);
    expect(maxHpFor({ ...base, vitality: 11 })).toBeGreaterThan(maxHpFor(base));
  });
});

describe("SaveSystem", () => {
  it("saves and loads a game", () => {
    const game = makeGame();
    game.player.aether = 321;
    game.kindled.add("first-embers");
    const store = new MemoryStore();
    const saves = new SaveSystem(store);
    expect(saves.save(game.toSaveData())).toBe(true);
    const loaded = saves.load();
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.data.player.aether).toBe(321);
      expect(loaded.data.world.kindled).toContain("first-embers");
      expect(loaded.fromBackup).toBe(false);
    }
  });

  it("falls back to the backup when the latest save is damaged", () => {
    const game = makeGame();
    const store = new MemoryStore();
    const saves = new SaveSystem(store);
    game.player.aether = 1;
    saves.save(game.toSaveData());
    game.player.aether = 2;
    saves.save(game.toSaveData());
    // Simulate a write cut off half-way.
    const raw = store.get("mythos.slot1")!;
    store.set("mythos.slot1", raw.slice(0, raw.length / 2));
    const loaded = saves.load();
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.fromBackup).toBe(true);
      expect(loaded.data.player.aether).toBe(1);
    }
  });

  it("rejects edited saves and reports empty slots", () => {
    const store = new MemoryStore();
    const saves = new SaveSystem(store);
    expect(saves.load()).toEqual({ ok: false, reason: "empty" });
    store.set("mythos.slot1", JSON.stringify({ sum: checksum("x"), body: "y" }));
    expect(saves.load()).toEqual({ ok: false, reason: "corrupt" });
  });
});

describe("QuestManager", () => {
  it("advances objectives from events and pays out once", () => {
    const events = new EventBus();
    let rewards = 0;
    const qm = new QuestManager(events, questsFor(generateLayout(1)), () => rewards++);
    expect(qm.currentObjective()?.objective.id).toBe("kindle");
    events.emit("rested", { sanctuaryId: "somewhere-else", firstTime: true });
    expect(qm.isDone("crownless-throne", "kindle")).toBe(false);
    events.emit("rested", { sanctuaryId: "first-embers", firstTime: true });
    expect(qm.currentObjective()?.objective.id).toBe("thralls");
    for (let i = 0; i < 4; i++) events.emit("enemyKilled", { enemy: null as never, kind: "hollow-thrall" });
    expect(qm.currentObjective()?.objective.id).toBe("boss");
    events.emit("bossDefeated", { boss: null as never, kind: "forgotten-king" });
    // With the main quest done, the side quest is what's left.
    expect(qm.currentObjective()?.quest.id).toBe("embers-in-the-dark");
    expect(rewards).toBe(1);
    events.emit("bossDefeated", { boss: null as never, kind: "forgotten-king" });
    expect(rewards).toBe(1);
    expect(qm.journal.some((j) => j.id === "quest-crownless-throne")).toBe(true);
  });
});
