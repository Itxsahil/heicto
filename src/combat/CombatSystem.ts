import { Vector3 } from "three";
import type { EventBus } from "../core/events";
import { angleDiff, yawOf } from "../core/math";
import type { Actor } from "../entities/Actor";
import type { AttackMove } from "./moves";

/** Tunables for how hits resolve. Kept in one place so balancing is easy. */
export const COMBAT = {
  /** Damage multiplier on a riposte after a parry. */
  criticalMultiplier: 2.6,
  /** Fraction of damage that gets through a block. */
  blockChip: 0.15,
  /** Stamina drained from a blocker per point of the attack's poise damage. */
  blockStaminaPerPoise: 1.1,
  /** How long a parried attacker stays open, in seconds. */
  parryStagger: 1.6,
  guardBreakStagger: 1.1,
  /** Max angle (radians) between the defender's facing and the attacker for a block or parry to count. */
  guardAngle: (75 * Math.PI) / 180,
  verticalReach: 2.6,
};

/** True if `move`, swung by `attacker`, reaches `target` right now. */
export function inReach(attacker: Actor, target: Actor, move: AttackMove): boolean {
  const dx = target.position.x - attacker.position.x;
  const dz = target.position.z - attacker.position.z;
  const dy = Math.abs(target.position.y - attacker.position.y);
  if (dy > COMBAT.verticalReach) return false;
  const centerDist = Math.sqrt(dx * dx + dz * dz);
  const edgeDist = centerDist - target.radius;
  if (edgeDist > move.range) return false;
  if (move.shape === "circle") return true;
  if (centerDist < 0.05) return true;
  const off = Math.abs(angleDiff(attacker.yaw, yawOf(dx, dz)));
  // A wide target is easier to clip with the edge of a swing.
  const allowance = Math.atan2(target.radius, centerDist);
  return off <= move.arc / 2 + allowance;
}

export type HitOutcome = "miss" | "evaded" | "parried" | "blocked" | "guardBroken" | "hit" | "critical";

/**
 * Apply one hit of `move` from `attacker` to `target`.
 * `baseDamage` is the attacker's damage before the move's multiplier.
 */
export function applyHit(attacker: Actor, target: Actor, move: AttackMove, baseDamage: number, events: EventBus): HitOutcome {
  if (!target.alive) return "miss";
  if (target.invulnerable) {
    events.emit("evaded", { attacker, target });
    return "evaded";
  }

  const frontal = Math.abs(angleDiff(target.yaw, yawOf(attacker.position.x - target.position.x, attacker.position.z - target.position.z))) <= COMBAT.guardAngle;
  const defense = !move.unblockable && frontal ? target.defendAgainst(attacker, move) : "none";

  if (defense === "parry") {
    attacker.stagger(COMBAT.parryStagger * parryResistance(attacker));
    attacker.riposteable = true;
    events.emit("parried", { attacker, parrier: target });
    return "parried";
  }

  let damage = baseDamage * move.damage * target.damageTakenScale(attacker, move);
  let outcome: HitOutcome = "hit";

  if (defense === "block") {
    target.vitals.drain(move.poiseDamage * COMBAT.blockStaminaPerPoise, 0.9);
    const broken = target.vitals.stamina <= 0;
    damage *= broken ? 0.5 : COMBAT.blockChip;
    target.vitals.damage(damage);
    if (broken) target.stagger(COMBAT.guardBreakStagger);
    pushBack(attacker, target, broken ? 3.5 : 1.8);
    events.emit("blocked", { attacker, target, guardBroken: broken });
    return broken ? "guardBroken" : "blocked";
  }

  let poiseDamage = move.poiseDamage;
  if (target.riposteable && attacker.faction === "player") {
    damage *= COMBAT.criticalMultiplier;
    poiseDamage *= 2;
    target.riposteable = false;
    outcome = "critical";
  }

  const dealt = target.vitals.damage(damage);
  target.poise -= poiseDamage;
  target.poiseRegenDelay = 1.5;
  if (target.poise <= 0 && target.alive) {
    target.poise = target.maxPoise;
    target.stagger(target.staggerDuration);
    events.emit("staggered", { actor: target });
  }
  pushBack(attacker, target, move.heavy ? 4 : 2);

  const position = new Vector3().copy(target.position);
  position.y += target.height * 0.6;
  events.emit("hit", { attacker, target, damage: dealt, critical: outcome === "critical", position });
  return outcome;
}

/** Bigger foes shrug off parries faster. */
function parryResistance(actor: Actor): number {
  return actor.maxPoise > 100 ? 0.8 : 1;
}

function pushBack(attacker: Actor, target: Actor, speed: number): void {
  const dx = target.position.x - attacker.position.x;
  const dz = target.position.z - attacker.position.z;
  const len = Math.sqrt(dx * dx + dz * dz) || 1;
  const scale = target.maxPoise > 100 ? 0.15 : 1;
  target.push.x += (dx / len) * speed * scale;
  target.push.z += (dz / len) * speed * scale;
}

/** Called every tick for an attacker in its active window. Returns outcomes per target hit this tick. */
export function resolveActiveAttack(attacker: Actor, targets: Iterable<Actor>, baseDamage: number, events: EventBus): HitOutcome[] {
  const runner = attacker.attack;
  const move = runner.move;
  if (!move || runner.phase !== "active") return [];
  const outcomes: HitOutcome[] = [];
  for (const t of targets) {
    if (t === attacker || t.faction === attacker.faction || !t.alive || runner.hitSet.has(t)) continue;
    if (!inReach(attacker, t, move)) continue;
    runner.hitSet.add(t);
    const outcome = applyHit(attacker, t, move, baseDamage, events);
    outcomes.push(outcome);
    if (outcome === "parried") break;
  }
  return outcomes;
}
