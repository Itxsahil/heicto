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
    removeEnemies(g, [g.king]);
    g.player.aether = 1234;
    g.player.attributes.vitality = 14;
    g.giveItem("hollow-bone", 4);
    g.king.vitals.hp = 0;
    g.kingBrain.wake(g.king, { player: g.player, events: g.events, tokens: g.tokens, rng: g.rng });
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
    expect(next.king.name).toContain("Second Depth");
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
