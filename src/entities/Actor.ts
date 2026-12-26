import { Vector3 } from "three";
import { AttackRunner } from "../combat/AttackRunner";
import type { AttackMove } from "../combat/moves";
import { Vitals } from "../combat/Vitals";
import { angleDiff, yawOf } from "../core/math";

export type Faction = "player" | "enemy";

/** Anything that fights: the player, thralls, the boss. */
export abstract class Actor {
  readonly position = new Vector3();
  /** Facing on the XZ plane. Yaw 0 faces +Z. */
  yaw = 0;
  /** Knockback and other pushes, in m/s on XZ. Decays every tick. */
  readonly push = new Vector3();
  readonly attack = new AttackRunner();
  abstract readonly faction: Faction;
  abstract readonly name: string;

  vitals: Vitals;
  radius = 0.45;
  height = 1.8;

  poise: number;
  maxPoise: number;
  poiseRegenDelay = 0;
  staggerTime = 0;
  /** Set when this actor's attack was parried: the next hit on it is a critical. */
  riposteable = false;
  /** Seconds since death, for animation. Negative while alive. */
  deadTime = -1;

  constructor(maxHp: number, maxStamina: number, maxPoise: number) {
    this.vitals = new Vitals(maxHp, maxStamina);
    this.poise = maxPoise;
    this.maxPoise = maxPoise;
  }

  get alive(): boolean {
    return this.vitals.alive;
  }

  /** True while hits pass through (dodge i-frames, boss roar). */
  get invulnerable(): boolean {
    return false;
  }

  get staggered(): boolean {
    return this.staggerTime > 0;
  }

  /** Damage multiplier for a hit from `attacker` (guard stances, armour). */
  damageTakenScale(_attacker: Actor, _move: AttackMove): number {
    return 1;
  }

  /** How this actor meets an incoming hit. The player overrides this for block and parry. */
  defendAgainst(_attacker: Actor, _move: AttackMove): "parry" | "block" | "none" {
    return "none";
  }

  /** How long a broken poise staggers this actor, in seconds. */
  get staggerDuration(): number {
    return 0.8;
  }

  /** Angle between this actor's facing and the direction to `p`. */
  facingError(p: Vector3): number {
    return Math.abs(angleDiff(this.yaw, yawOf(p.x - this.position.x, p.z - this.position.z)));
  }

  distanceTo(other: Actor): number {
    const dx = other.position.x - this.position.x;
    const dz = other.position.z - this.position.z;
    return Math.sqrt(dx * dx + dz * dz);
  }

  stagger(seconds: number): void {
    if (!this.alive) return;
    this.staggerTime = Math.max(this.staggerTime, seconds);
    this.attack.cancel();
  }

  /** Shared per-tick bookkeeping: poise recovery, stagger timer, push decay. */
  tickCommon(dt: number): void {
    if (this.staggerTime > 0) {
      this.staggerTime = Math.max(0, this.staggerTime - dt);
      if (this.staggerTime === 0) this.riposteable = false;
    }
    if (this.poiseRegenDelay > 0) this.poiseRegenDelay -= dt;
    else this.poise = Math.min(this.maxPoise, this.poise + this.maxPoise * 0.6 * dt);
    const decay = Math.exp(-6 * dt);
    this.push.multiplyScalar(decay);
    if (!this.alive) this.deadTime = this.deadTime < 0 ? 0 : this.deadTime + dt;
  }
}
