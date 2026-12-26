import { describe, expect, it } from "vitest";
import { Game } from "../src/core/Game";
import { MemoryStore, SaveSystem, checksum } from "../src/save/SaveSystem";
import { WORLD, generateLayout } from "../src/world/layout";
import { Terrain, distToPath } from "../src/world/Terrain";
import { buildProps } from "../src/world/Props";
import { frame, removeEnemies, run, terrainFor, walkTo } from "./helpers";

const SEEDS = [1, 2, 3, 42, 777, 9001, 123456, 4294967295];

describe("random levels", () => {
  it("gives a different world for each seed, and the same world for the same seed", () => {
    const a = generateLayout(1);
    const b = generateLayout(2);
    expect(generateLayout(1)).toEqual(a);
    expect(a.arena.x === b.arena.x && a.chapel.x === b.chapel.x).toBe(false);
    const ta = new Terrain(a, 60);
    const tb = new Terrain(b, 60);
    expect(ta.heightAt(30, 30)).not.toBeCloseTo(tb.heightAt(30, 30), 3);
  });

  for (const seed of SEEDS) {
    it(`builds a playable world for seed ${seed}`, () => {
      const L = generateLayout(seed);
      const t = new Terrain(L, 120);
      // Landmarks sit inside the playable area.
      for (const p of [L.sanctuary, L.arena, L.chapel, L.lake, L.wellspring, ...L.braziers, ...L.thrallSpawns, ...L.loreStones, L.satchel]) {
        expect(Math.hypot(p.x, p.z)).toBeLessThan(WORLD.playRadius);
      }
      // The courtyard is flat and the gate faces the path.
      expect(Math.abs(t.heightAt(L.arena.x + 8, L.arena.z) - L.arena.floorHeight)).toBeLessThan(0.6);
      const end = L.path[L.path.length - 1];
      expect(Math.hypot(end.x - L.arena.gate.x, end.z - L.arena.gate.z)).toBeLessThan(0.01);
      // The chapel and lake don't sit on top of each other or the path.
      expect(Math.hypot(L.chapel.x - L.lake.x, L.chapel.z - L.lake.z)).toBeGreaterThan(L.lake.radius + L.chapel.radius);
      expect(distToPath(L.path, L.chapel.x, L.chapel.z)).toBeGreaterThan(15);
      // No tree or rock blocks the path or a brazier.
      for (const p of buildProps(t)) {
        if (p.radius > 0 && (p.kind === "tree" || p.kind === "pine" || p.kind === "rock")) {
          expect(distToPath(L.path, p.x, p.z)).toBeGreaterThan(2.5);
          for (const b of L.braziers) expect(Math.hypot(p.x - b.x, p.z - b.z)).toBeGreaterThan(2);
        }
      }
    });
  }

  it("lets the player walk the path to the gate on several random worlds", () => {
    for (const seed of [3, 42, 9001]) {
      const g = new Game({ terrain: terrainFor(seed) });
      removeEnemies(g);
      for (const pt of g.layout.path) expect(walkTo(g, pt.x, pt.z, 60, 1.5)).toBe(true);
    }
  });

  it("opens a rift after the boss that leads to a new, harder world with the same character", () => {
    const g = new Game({ terrain: terrainFor(5) });
    removeEnemies(g, [g.boss]);
    g.player.aether = 1234;
    g.player.attributes.vitality = 14;
    g.giveItem("hollow-bone", 4);
    g.boss.vitals.hp = 0;
    g.bossBrain.wake(g.boss, { player: g.player, events: g.events, tokens: g.tokens, rng: g.rng });
    run(g, 0.2);
    expect(g.bossDefeated).toBe(true);
    const rift = g.interactables.find((i) => i.kind === "rift");
    expect(rift).toBeDefined();
    walkTo(g, rift!.x, rift!.z, 60, 1);
    let done = 0;
    g.events.on("levelComplete", () => done++);
    g.update(1 / 60, frame({ press: ["interact"] }));
    expect(done).toBe(1);
    expect(g.advanceRequested).toBe(true);

    const save = g.nextLevelSave(99);
    const next = Game.fromSave(save, terrainFor(99, 2));
    expect(next.level).toBe(2);
    expect(next.layout.seed).toBe(99);
    expect(next.player.aether).toBe(g.player.aether);
    expect(next.player.attributes.vitality).toBe(14);
    expect(next.player.inventory.count("hollow-bone")).toBe(g.player.inventory.count("hollow-bone"));
    expect(next.player.vitals.hp).toBe(next.player.vitals.maxHp);
    expect(next.bossDefeated).toBe(false);
    expect(next.thralls[0].def.maxHp).toBeGreaterThan(g.thralls[0].def.maxHp);
    expect(next.thralls.length).toBeGreaterThan(g.thralls.length);
    // Each depth has its own boss.
    expect(next.boss.kind).toBe("blood-empress");
    expect(next.boss.kind).not.toBe(g.boss.kind);
    // The player stands at the new start, not where they were in the old world.
    expect(Math.hypot(next.player.position.x - next.start.x, next.player.position.z - next.start.z)).toBeLessThan(0.01);
    // The journal carries over.
    expect(next.quests.journal.length).toBe(g.quests.journal.length);
  });

  it("saves remember which world you're in", () => {
    const g = new Game({ terrain: terrainFor(42) });
    const store = new MemoryStore();
    new SaveSystem(store).save(g.toSaveData());
    const r = new SaveSystem(store).load();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.world.seed).toBe(42);
    const back = Game.fromSave(r.data, terrainFor(42));
    expect(back.layout.arena).toEqual(g.layout.arena);
  });

  it("upgrades a version 1 save by keeping the character and starting a new world", () => {
    const g = new Game({ terrain: terrainFor(42) });
    g.player.aether = 555;
    const d = g.toSaveData() as unknown as Record<string, unknown>;
    const old = JSON.parse(JSON.stringify(d));
    old.version = 1;
    delete old.world.seed;
    delete old.world.level;
    delete old.world.braziersLit;
    delete old.player.maxFlasks;
    const body = JSON.stringify(old);
    const store = new MemoryStore();
    store.set("mythos.slot1", JSON.stringify({ sum: checksum(body), body }));
    const r = new SaveSystem(store).load();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.version).toBe(2);
    const back = Game.fromSave(r.data);
    expect(back.player.aether).toBe(555);
    expect(back.player.maxFlasks).toBe(3);
    expect(Math.hypot(back.player.position.x - back.start.x, back.player.position.z - back.start.z)).toBeLessThan(0.01);
  });
});

describe("bosses by depth", () => {
  it("puts a different boss in each of the first three depths, each with its own attacks", async () => {
    const { bossForLevel } = await import("../src/ai/bosses");
    const kinds = [1, 2, 3].map((l) => bossForLevel(l).kind);
    expect(new Set(kinds).size).toBe(3);
    const moves = [1, 2, 3].map((l) => bossForLevel(l).rules.map((r) => r.move.id).join());
    expect(new Set(moves).size).toBe(3);
    expect(bossForLevel(4).kind).toBe(bossForLevel(1).kind);
  });

  it("the Eternal Wraith vanishes and reappears behind the player, and calls shades in phase two", () => {
    const g = new Game({ terrain: terrainFor(7, 3) });
    expect(g.boss.kind).toBe("eternal-wraith");
    removeEnemies(g, [g.boss]);
    const A = g.layout.arena;
    g.player.respawnAt(A.x + (A.gate.x - A.x) * 0.4, 0, A.z + (A.gate.z - A.z) * 0.4, 0);
    g.update(1 / 60, frame());
    expect(g.bossBrain.awake).toBe(true);
    let blinks = 0;
    let appearedBehind = false;
    g.events.on("bossBlink", (e) => {
      if (e.phase === "appear") {
        blinks++;
        const p = g.player;
        const toBoss = Math.atan2(g.boss.position.x - p.position.x, g.boss.position.z - p.position.z);
        appearedBehind ||= Math.abs(Math.atan2(Math.sin(toBoss - p.yaw), Math.cos(toBoss - p.yaw))) > Math.PI / 2;
      }
    });
    // Keep the player far away so it blinks.
    run(g, 30, () => {
      g.player.vitals.hp = g.player.vitals.maxHp;
      const p = g.player.position;
      const away = Math.atan2(p.x - g.boss.position.x, p.z - g.boss.position.z);
      g.cameraYaw = away;
      return frame({ move: [0, 1] });
    });
    expect(blinks).toBeGreaterThan(0);
    expect(appearedBehind).toBe(true);
    g.boss.vitals.hp = g.boss.vitals.maxHp * 0.45;
    // The phase change waits until any attack in progress finishes.
    run(g, 4, () => {
      g.player.vitals.hp = g.player.vitals.maxHp;
      return frame();
    });
    expect(g.summons.length).toBe(2);
    g.boss.vitals.hp = 0;
    run(g, 0.2, () => frame());
    expect(g.summons.every((s) => !s.alive)).toBe(true);
  });

  it("the Blood Empress strings fast combos together", () => {
    const g = new Game({ terrain: terrainFor(7, 2) });
    expect(g.boss.kind).toBe("blood-empress");
    removeEnemies(g, [g.boss]);
    const A = g.layout.arena;
    g.player.respawnAt(A.x + (A.gate.x - A.x) * 0.4, 0, A.z + (A.gate.z - A.z) * 0.4, 0);
    const seen: string[] = [];
    g.events.on("telegraph", (e) => {
      if (e.actor === g.boss && g.boss.attack.move) seen.push(g.boss.attack.move.id);
    });
    run(g, 40, () => {
      g.player.vitals.hp = g.player.vitals.maxHp;
      return frame();
    });
    expect(seen).toContain("flurry2");
    expect(seen.some((m) => m === "dash" || m === "spin")).toBe(true);
  });
});
