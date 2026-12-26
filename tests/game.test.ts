import { describe, expect, it } from "vitest";
import { emptyFrame, type Action } from "../src/input/actions";
import { MemoryStore, SaveSystem } from "../src/save/SaveSystem";
import { WORLD } from "../src/world/layout";
import { distToPath } from "../src/world/Terrain";
import { DT, enterArena, frame, makeGame, removeEnemies, run, walkTo } from "./helpers";

describe("world", () => {
  it("has finite terrain, a flat sanctuary and a sunken courtyard", () => {
    const g = makeGame();
    const { sanctuary: SANCTUARY, arena: ARENA } = g.layout;
    for (let x = -180; x <= 180; x += 17) {
      for (let z = -180; z <= 180; z += 17) expect(Number.isFinite(g.terrain.heightAt(x, z))).toBe(true);
    }
    const s = g.terrain.heightAt(SANCTUARY.x, SANCTUARY.z);
    expect(Math.abs(g.terrain.heightAt(SANCTUARY.x + 4, SANCTUARY.z) - s)).toBeLessThan(0.3);
    expect(g.terrain.heightAt(ARENA.x, ARENA.z)).toBeCloseTo(ARENA.floorHeight, 0);
    expect(g.terrain.heightAt(ARENA.x + 10, ARENA.z - 5)).toBeCloseTo(ARENA.floorHeight, 0);
    expect(g.terrain.heightAt(ARENA.x - 8, ARENA.z + 9)).toBeCloseTo(ARENA.floorHeight, 0);
  });

  it("keeps the path clear of trees and rocks", () => {
    const g = makeGame();
    expect(g.colliders.count()).toBeGreaterThan(200);
    for (const p of g.props) {
      if (p.radius > 0 && (p.kind === "tree" || p.kind === "pine" || p.kind === "rock")) {
        expect(distToPath(g.layout.path, p.x, p.z)).toBeGreaterThan(2.5);
      }
    }
  });

  it("lets the player walk the whole path to the courtyard gate", () => {
    const g = makeGame();
    removeEnemies(g);
    const ARENA = g.layout.arena;
    for (const pt of g.layout.path) expect(walkTo(g, pt.x, pt.z, 40, 1.2)).toBe(true);
    expect(Math.hypot(g.player.position.x - ARENA.gate.x, g.player.position.z - ARENA.gate.z)).toBeLessThan(4);
  });
});

describe("sanctuary", () => {
  it("kindling it advances the quest, sets the respawn point and autosaves", () => {
    const g = makeGame();
    const SANCTUARY = g.layout.sanctuary;
    const saves: string[] = [];
    g.onAutosave = (r) => saves.push(r);
    expect(walkTo(g, SANCTUARY.x, SANCTUARY.z, 20, 2)).toBe(true);
    expect(g.nearbyInteractable()?.kind).toBe("sanctuary");
    g.update(DT, frame({ press: ["interact"] }));
    expect(g.kindled.has(SANCTUARY.id)).toBe(true);
    expect(g.lastSanctuary).toBe(SANCTUARY.id);
    expect(g.quests.isDone("crownless-throne", "kindle")).toBe(true);
    expect(saves).toContain("rest");
  });

  it("resting brings slain thralls back", () => {
    const g = makeGame();
    const t = g.thralls[0];
    t.vitals.hp = 0;
    run(g, 5);
    expect(t.active).toBe(false);
    g.rest(g.layout.sanctuary.id);
    expect(t.active).toBe(true);
    expect(t.alive).toBe(true);
  });
});

describe("fighting a Hollow Thrall", () => {
  it("can be killed with a locked-on combo, and pays aether", () => {
    const g = makeGame();
    const t = g.thralls[0];
    removeEnemies(g, [t]);
    g.player.respawnAt(t.position.x, t.position.y, t.position.z - 4, 0);
    let killed = 0;
    g.events.on("enemyKilled", () => killed++);
    let locked = false;
    let tick = 0;
    run(g, 30, () => {
      tick++;
      const actions: Action[] = [];
      if (!locked) {
        actions.push("lockOn");
        locked = true;
      }
      if (tick % 20 === 0) actions.push("light");
      return frame({ press: actions });
    });
    expect(killed).toBe(1);
    expect(t.alive).toBe(false);
    expect(g.player.aether).toBeGreaterThanOrEqual(85);
    expect(g.player.alive).toBe(true);
  });

  it("notices the player, closes in and attacks", () => {
    const g = makeGame();
    const t = g.thralls[0];
    removeEnemies(g, [t]);
    g.player.respawnAt(t.position.x + 5, t.position.y, t.position.z, 0);
    let swings = 0;
    g.events.on("swing", (e) => {
      if (e.actor === t) swings++;
    });
    run(g, 12);
    expect(swings).toBeGreaterThan(0);
    expect(g.player.vitals.hp).toBeLessThan(g.player.vitals.maxHp);
  });

  it("gives up and walks home when led too far away", () => {
    const g = makeGame();
    const t = g.thralls[0];
    removeEnemies(g, [t]);
    g.player.respawnAt(t.position.x + 5, t.position.y, t.position.z, 0);
    run(g, 1.5);
    // Teleport the player far off: the thrall chases, then leashes.
    g.player.respawnAt(t.home.x + 60, g.terrain.heightAt(t.home.x + 60, t.home.z), t.home.z, 0);
    run(g, 30);
    // Home again (it may be wandering its camp), healed and no longer hunting.
    expect(Math.hypot(t.position.x - t.home.x, t.position.z - t.home.z)).toBeLessThan(7);
    expect(["idle", "patrol"]).toContain(t.brain.state);
    expect(t.vitals.hp).toBe(t.vitals.maxHp);
  });
});

describe("death", () => {
  it("drops aether as a remnant, respawns, and the remnant can be recovered", () => {
    const g = makeGame();
    removeEnemies(g);
    const away = g.layout.path[2];
    walkTo(g, away.x, away.z, 40, 1);
    g.player.aether = 500;
    const deathSpot = g.player.position.clone();
    g.player.vitals.damage(9999);
    run(g, 4);
    expect(g.player.alive).toBe(true);
    expect(g.player.aether).toBe(0);
    expect(g.remnant?.amount).toBe(500);
    expect(walkTo(g, deathSpot.x, deathSpot.z, 20, 1)).toBe(true);
    run(g, 0.1);
    expect(g.remnant).toBeNull();
    expect(g.player.aether).toBe(500);
  });

  it("dying again before recovering loses the old remnant", () => {
    const g = makeGame();
    removeEnemies(g);
    const away = g.layout.path[2];
    walkTo(g, away.x, away.z, 40, 1);
    g.player.aether = 300;
    g.player.vitals.damage(9999);
    run(g, 4);
    g.player.vitals.damage(9999);
    run(g, 4);
    expect(g.remnant).toBeNull();
    expect(g.player.aether).toBe(0);
  });
});

describe("the Forgotten King", () => {
  function atArena() {
    const g = makeGame();
    removeEnemies(g, [g.boss]);
    return g;
  }

  it("wakes when the player enters the courtyard and holds them inside", () => {
    const g = atArena();
    let started = 0;
    g.events.on("bossEncounterStarted", () => started++);
    enterArena(g);
    const ARENA = g.layout.arena;
    expect(started).toBe(1);
    expect(g.bossFightActive).toBe(true);
    // Try to run back out through the gate.
    for (let i = 0; i < 300; i++) {
      g.cameraYaw = Math.atan2(ARENA.gate.x - ARENA.x, ARENA.gate.z - ARENA.z);
      g.update(DT, frame({ move: [0, 1] }));
    }
    expect(Math.hypot(g.player.position.x - ARENA.x, g.player.position.z - ARENA.z)).toBeLessThanOrEqual(ARENA.radius);
  });

  it("enters phase two at half health with an invulnerable roar, then can be beaten", () => {
    const g = atArena();
    enterArena(g);
    run(g, 3);
    let phase = 0;
    let defeated = 0;
    g.events.on("bossPhaseChanged", (e) => (phase = e.phase));
    g.events.on("bossDefeated", () => defeated++);
    g.boss.vitals.hp = g.boss.vitals.maxHp * 0.49;
    run(g, 0.2);
    expect(phase).toBe(2);
    expect(g.boss.invulnerable).toBe(true);
    g.boss.vitals.hp = 0;
    run(g, 0.5);
    expect(defeated).toBe(1);
    expect(g.bossDefeated).toBe(true);
    expect(g.player.inventory.has("crown-shard")).toBe(true);
    expect(g.bossFightActive).toBe(false);
  });

  it("uses all four of its attacks across a long fight", () => {
    const g = atArena();
    enterArena(g);
    g.boss.vitals.hp = g.boss.vitals.maxHp * 0.45; // straight to phase two
    const seen = new Set<string>();
    g.events.on("telegraph", (e) => {
      if (e.actor === g.boss && g.boss.attack.move) seen.add(g.boss.attack.move.id);
    });
    // Keep the player alive and moving around so every range comes up.
    // Alternate between moving around and standing close, so every range comes up.
    run(g, 120, (t) => {
      g.player.vitals.hp = g.player.vitals.maxHp;
      if (Math.floor(t / 5) % 2 === 1) return frame();
      const a = t * 0.6;
      return frame({ move: [Math.sin(a), Math.cos(a * 0.7)] });
    });
    expect([...seen].sort()).toEqual(["overhead", "stomp", "sweep", "thrust"]);
  });

  it("only his body blocks the player, so you can step right up to him", () => {
    const g = atArena();
    enterArena(g);
    // Freeze him mid-fight, not attacking, and walk straight at him.
    g.boss.active = true;
    const target = g.boss.position.clone();
    for (let i = 0; i < 400; i++) {
      g.boss.attack.cancel();
      g.boss.position.copy(target);
      g.boss.vitals.hp = g.boss.vitals.maxHp;
      const p = g.player.position;
      g.cameraYaw = Math.atan2(target.x - p.x, target.z - p.z);
      g.player.vitals.hp = g.player.vitals.maxHp;
      g.update(DT, frame({ move: [0, 1] }));
      g.boss.position.copy(target);
    }
    const d = Math.hypot(g.player.position.x - target.x, g.player.position.z - target.z);
    expect(d).toBeLessThan(g.player.radius + g.boss.radius + 0.1);
    expect(g.boss.radius).toBeLessThan(0.8);
  });

  it("returns to his throne at full health if the player dies", () => {
    const g = atArena();
    enterArena(g);
    run(g, 3);
    g.boss.vitals.hp = 900;
    g.player.vitals.damage(9999);
    run(g, 4);
    expect(g.boss.vitals.hp).toBe(g.boss.vitals.maxHp);
    expect(g.bossFightActive).toBe(false);
  });
});

describe("saving and loading", () => {
  it("restores progress into a fresh game", () => {
    const a = makeGame();
    const SANCTUARY = a.layout.sanctuary;
    a.rest(SANCTUARY.id);
    a.player.aether = 777;
    a.giveItem("hollow-bone", 3);
    a.player.attributes.strength = 13;
    a.loreRead.add("lore-1-sanctuary");
    const store = new MemoryStore();
    new SaveSystem(store).save(a.toSaveData());

    const b = makeGame();
    const loaded = new SaveSystem(store).load();
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    b.loadSaveData(loaded.data);
    expect(b.player.aether).toBe(777);
    expect(b.player.inventory.count("hollow-bone")).toBe(3);
    expect(b.player.attributes.strength).toBe(13);
    expect(b.lastSanctuary).toBe(SANCTUARY.id);
    expect(b.quests.isDone("crownless-throne", "kindle")).toBe(true);
    expect(b.loreRead.has("lore-1-sanctuary")).toBe(true);
  });

  it("a save made mid-boss-fight puts you back at the start, not inside the arena", () => {
    const g = makeGame();
    removeEnemies(g, [g.boss]);
    enterArena(g);
    expect(g.bossFightActive).toBe(true);
    const d = g.toSaveData();
    expect(d.player.z).toBeCloseTo(g.start.z);
  });
});

describe("robustness", () => {
  it("survives ten minutes of random button mashing without breaking", () => {
    const g = makeGame();
    const all: Action[] = ["light", "heavy", "dodge", "parry", "lockOn", "useItem", "interact", "block", "sprint"];
    let seed = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    run(g, 600, () => {
      const f = emptyFrame();
      f.moveX = rnd() * 2 - 1;
      f.moveY = rnd() * 2 - 1;
      if (rnd() < 0.05) f.pressed.add(all[Math.floor(rnd() * all.length)]);
      if (rnd() < 0.3) f.held.add("block");
      if (rnd() < 0.3) f.held.add("sprint");
      g.cameraYaw += (rnd() - 0.5) * 0.1;
      return f;
    });
    const p = g.player.position;
    expect(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)).toBe(true);
    expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(WORLD.playRadius + 0.01);
    for (const e of g.enemies) expect(Number.isFinite(e.position.x) && Number.isFinite(e.position.z)).toBe(true);
    expect(g.player.vitals.stamina).toBeGreaterThanOrEqual(0);
  });
});
