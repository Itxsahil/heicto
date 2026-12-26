import { describe, expect, it } from "vitest";
import { ThrallBrain } from "../src/ai/ThrallBrain";
import { applyHit, inReach } from "../src/combat/CombatSystem";
import { KING_MOVES, LONGSWORD_MOVES, THRALL_MOVES } from "../src/combat/moves";
import { Vitals } from "../src/combat/Vitals";
import { EventBus } from "../src/core/events";
import { ENEMY_DEFS, Enemy } from "../src/entities/Enemy";
import { Player } from "../src/entities/Player";
import { emptyFrame } from "../src/input/actions";

function duel() {
  const player = new Player();
  player.position.set(0, 0, 0);
  player.yaw = 0; // facing +Z
  const thrall = new Enemy(ENEMY_DEFS["hollow-thrall"], new ThrallBrain(), 0, 0, 2, Math.PI);
  return { player, thrall, events: new EventBus() };
}

describe("Vitals", () => {
  it("lets an action start on any stamina, but never goes below zero", () => {
    const v = new Vitals(100, 50);
    expect(v.spend(40)).toBe(true);
    expect(v.spend(40)).toBe(true);
    expect(v.stamina).toBe(0);
    expect(v.spend(5)).toBe(false);
  });

  it("waits before regenerating stamina", () => {
    const v = new Vitals(100, 50);
    v.spend(30, 0.5);
    v.tick(0.4, 100);
    expect(v.stamina).toBe(20);
    v.tick(0.2, 100); // finishes the delay
    v.tick(0.1, 100);
    expect(v.stamina).toBeCloseTo(30);
  });
});

describe("hit detection", () => {
  it("an arc swing hits in front, not behind", () => {
    const { player, thrall } = duel();
    expect(inReach(player, thrall, LONGSWORD_MOVES.light1)).toBe(true);
    thrall.position.set(0, 0, -2);
    expect(inReach(player, thrall, LONGSWORD_MOVES.light1)).toBe(false);
  });

  it("a circle attack hits all around", () => {
    const { player, thrall } = duel();
    const king = new Enemy(ENEMY_DEFS["forgotten-king"], new ThrallBrain(), 0, 0, 0);
    player.position.set(-3, 0, 0);
    expect(inReach(king, player, KING_MOVES.stomp)).toBe(true);
    player.position.set(-7, 0, 0);
    expect(inReach(king, player, KING_MOVES.stomp)).toBe(false);
    expect(thrall).toBeDefined();
  });

  it("respects range", () => {
    const { player, thrall } = duel();
    thrall.position.set(0, 0, 4);
    expect(inReach(player, thrall, LONGSWORD_MOVES.light1)).toBe(false);
  });
});

describe("hit resolution", () => {
  it("dodge i-frames make attacks miss", () => {
    const { player, thrall, events } = duel();
    player.update(1 / 60, { ...emptyFrame(), pressed: new Set(["dodge"]), moveY: 1 }, { cameraYaw: 0, events, enemies: [] });
    player.update(0.1, emptyFrame(), { cameraYaw: 0, events, enemies: [] });
    expect(player.state).toBe("dodge");
    expect(player.invulnerable).toBe(true);
    const hp = player.vitals.hp;
    expect(applyHit(thrall, player, THRALL_MOVES[0], 50, events)).toBe("evaded");
    expect(player.vitals.hp).toBe(hp);
  });

  it("a parry staggers the attacker and sets up a critical riposte", () => {
    const { player, thrall, events } = duel();
    const parried: unknown[] = [];
    events.on("parried", (e) => parried.push(e));
    player.update(1 / 60, { ...emptyFrame(), pressed: new Set(["parry"]) }, { cameraYaw: 0, events, enemies: [] });
    player.update(0.08, emptyFrame(), { cameraYaw: 0, events, enemies: [] });
    expect(player.parryActive).toBe(true);
    expect(applyHit(thrall, player, THRALL_MOVES[0], 50, events)).toBe("parried");
    expect(parried).toHaveLength(1);
    expect(thrall.staggered).toBe(true);
    expect(thrall.riposteable).toBe(true);
    expect(player.vitals.hp).toBe(player.vitals.maxHp);

    const normal = 58 * LONGSWORD_MOVES.light1.damage;
    const before = thrall.vitals.hp;
    expect(applyHit(player, thrall, LONGSWORD_MOVES.light1, 58, events)).toBe("critical");
    expect(before - thrall.vitals.hp).toBeCloseTo(Math.min(before, normal * 2.6));
  });

  it("parrying does nothing against an attack from behind", () => {
    const { player, thrall, events } = duel();
    thrall.position.set(0, 0, -2);
    thrall.yaw = 0;
    player.update(1 / 60, { ...emptyFrame(), pressed: new Set(["parry"]) }, { cameraYaw: 0, events, enemies: [] });
    player.update(0.08, emptyFrame(), { cameraYaw: 0, events, enemies: [] });
    expect(applyHit(thrall, player, THRALL_MOVES[0], 50, events)).toBe("hit");
  });

  it("blocking takes chip damage and costs stamina, and can break", () => {
    const { player, thrall, events } = duel();
    const ctx = { cameraYaw: 0, events, enemies: [] };
    player.update(1 / 60, { ...emptyFrame(), held: new Set(["block"]) }, ctx);
    expect(player.blocking).toBe(true);
    expect(applyHit(thrall, player, THRALL_MOVES[0], 50, events)).toBe("blocked");
    expect(player.vitals.hp).toBeGreaterThan(player.vitals.maxHp - 20);
    expect(player.vitals.stamina).toBeLessThan(player.vitals.maxStamina);
    player.vitals.stamina = 5;
    expect(applyHit(thrall, player, THRALL_MOVES[1], 50, events)).toBe("guardBroken");
    expect(player.staggered).toBe(true);
  });

  it("the King's stomp can't be blocked", () => {
    const { player, events } = duel();
    const king = new Enemy(ENEMY_DEFS["forgotten-king"], new ThrallBrain(), 0, 0, 3, Math.PI);
    player.update(1 / 60, { ...emptyFrame(), held: new Set(["block"]) }, { cameraYaw: 0, events, enemies: [] });
    expect(applyHit(king, player, KING_MOVES.stomp, 60, events)).toBe("hit");
  });

  it("poise damage staggers enemies", () => {
    const { player, thrall, events } = duel();
    applyHit(player, thrall, LONGSWORD_MOVES.heavy, 58, events);
    expect(thrall.staggered).toBe(true);
  });

  it("the King's raised guard blocks most frontal damage", () => {
    const { player, events } = duel();
    const king = new Enemy(ENEMY_DEFS["forgotten-king"], new ThrallBrain(), 0, 0, 2.5, Math.PI);
    const hp = king.vitals.hp;
    king.guardTime = 1;
    applyHit(player, king, LONGSWORD_MOVES.light1, 58, events);
    expect(hp - king.vitals.hp).toBeCloseTo(58 * 0.15);
  });
});
