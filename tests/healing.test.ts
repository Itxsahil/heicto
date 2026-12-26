import { describe, expect, it } from "vitest";
import { applyHit } from "../src/combat/CombatSystem";
import { LONGSWORD_MOVES, THRALL_MOVES } from "../src/combat/moves";
import { HEALING } from "../src/core/Game";
import { DT, frame, makeGame, removeEnemies, run, walkTo } from "./helpers";

function hurt(g: ReturnType<typeof makeGame>, fraction: number) {
  g.player.vitals.hp = g.player.vitals.maxHp * (1 - fraction);
}

describe("winning health back in the world", () => {
  it("slain thralls can drop life motes that heal when picked up", () => {
    const g = makeGame();
    removeEnemies(g);
    const t = g.thralls[0];
    t.active = true;
    g.rng = () => 0; // always drop
    t.vitals.hp = 0;
    run(g, 0.1);
    expect(g.lifeMotes.length).toBe(1);
    hurt(g, 0.5);
    const before = g.player.vitals.hp;
    const m = g.lifeMotes[0];
    walkTo(g, m.position.x, m.position.z, 30, 0.8);
    run(g, 0.1);
    expect(g.lifeMotes.length).toBe(0);
    expect(g.player.vitals.hp).toBeGreaterThan(before + g.player.vitals.maxHp * HEALING.moteHeal * 0.9);
  });

  it("life motes fade if left alone", () => {
    const g = makeGame();
    removeEnemies(g);
    g.rng = () => 0;
    const t = g.thralls[0];
    t.active = true;
    t.vitals.hp = 0;
    run(g, 0.1);
    expect(g.lifeMotes.length).toBe(1);
    run(g, HEALING.moteLife + 1);
    expect(g.lifeMotes.length).toBe(0);
  });

  it("hitting back soon after taking a hit wins some health back", () => {
    const g = makeGame();
    const t = g.thralls[0];
    removeEnemies(g, [t]);
    g.player.position.set(t.position.x, t.position.y, t.position.z - 2);
    g.player.yaw = 0;
    t.yaw = Math.PI;
    applyHit(t, g.player, THRALL_MOVES[1], 60, g.events);
    const afterHit = g.player.vitals.hp;
    expect(g.rallyPool).toBeGreaterThan(0);
    applyHit(g.player, t, LONGSWORD_MOVES.light1, 58, g.events);
    expect(g.player.vitals.hp).toBeGreaterThan(afterHit);
    expect(g.player.vitals.hp).toBeLessThanOrEqual(g.player.vitals.maxHp);
  });

  it("the window to win health back closes after a few seconds", () => {
    const g = makeGame();
    const t = g.thralls[0];
    removeEnemies(g, [t]);
    t.active = false;
    g.player.yaw = 0;
    applyHit(t, g.player, THRALL_MOVES[1], 60, g.events);
    run(g, HEALING.rallyWindow + 0.5);
    expect(g.rallyPool).toBe(0);
  });

  it("lighting a brazier heals fully, gives a flask charge back, and resting beside it heals", () => {
    const g = makeGame();
    removeEnemies(g);
    const b = g.layout.braziers[0];
    g.player.flasks = 0;
    walkTo(g, b.x, b.z, 60, 1.6);
    hurt(g, 0.6);
    expect(g.nearbyInteractable()?.kind).toBe("brazier");
    g.update(DT, frame({ press: ["interact"] }));
    expect(g.player.vitals.hp).toBe(g.player.vitals.maxHp);
    expect(g.player.flasks).toBe(1);
    expect(g.braziersLit.has(b.id)).toBe(true);
    hurt(g, 0.5);
    g.calmTime = 0;
    run(g, 2);
    const early = g.player.vitals.hp;
    run(g, HEALING.calmTime + 3);
    expect(g.player.vitals.hp).toBeGreaterThan(early);
    expect(g.healingSource === "brazier" || g.player.vitals.hp === g.player.vitals.maxHp).toBe(true);
  });

  it("lighting every brazier completes a side quest that adds a flask charge", () => {
    const g = makeGame();
    removeEnemies(g);
    for (const b of g.layout.braziers) g.lightBrazier(b.id);
    expect(g.quests.quests.get("embers-in-the-dark")?.completed).toBe(true);
    expect(g.player.maxFlasks).toBe(4);
  });

  it("standing in the healing spring restores health", () => {
    const g = makeGame();
    removeEnemies(g);
    const w = g.layout.wellspring;
    walkTo(g, w.x, w.z, 60, 0.5);
    hurt(g, 0.5);
    const before = g.player.vitals.hp;
    run(g, 2);
    expect(g.player.vitals.hp).toBeGreaterThan(before + g.player.vitals.maxHp * HEALING.springRate * 1.5);
  });

  it("three kills in a row without being hit earn a heal", () => {
    const g = makeGame();
    removeEnemies(g);
    let streaks = 0;
    g.events.on("streak", () => streaks++);
    hurt(g, 0.6);
    const before = g.player.vitals.hp;
    for (const t of g.thralls.slice(0, 3)) {
      t.active = true;
      t.vitals.hp = 0;
      run(g, 0.05);
    }
    expect(streaks).toBe(1);
    expect(g.player.vitals.hp).toBeGreaterThan(before);
  });

  it("Ember Shards from the satchel heal when used", () => {
    const g = makeGame();
    removeEnemies(g);
    g.player.inventory.add("pilgrims-ring");
    g.interact({ id: g.layout.satchel.id, kind: "loot", x: 0, z: 0, radius: 1, prompt: "" });
    expect(g.player.inventory.count("ember-shard")).toBe(2);
    hurt(g, 0.7);
    const before = g.player.vitals.hp;
    expect(g.useItem("ember-shard")).toBe(true);
    expect(g.player.vitals.hp).toBeGreaterThan(before);
    expect(g.player.inventory.count("ember-shard")).toBe(1);
  });
});
