import { Vector3 } from "three";
import { BOSSES } from "../ai/bosses";
import { KING_MOVES, THRALL_MOVES, type AttackMove } from "../combat/moves";
import type { EventBus } from "../core/events";
import { angleDiff, yawOf } from "../core/math";
import { Actor } from "./Actor";
import type { Player } from "./Player";

export type EnemyKind = "hollow-thrall" | "wraith-shade" | "forgotten-king" | "blood-empress" | "eternal-wraith";

export interface EnemyDef {
  kind: EnemyKind;
  name: string;
  maxHp: number;
  maxPoise: number;
  staggerDuration: number;
  /** Base damage before the move multiplier. */
  damage: number;
  walkSpeed: number;
  runSpeed: number;
  radius: number;
  height: number;
  aggroRange: number;
  aether: number;
  /** Item drops: id, count and chance 0..1. */
  drops: { id: string; count: number; chance: number }[];
  boss: boolean;
}

export const ENEMY_DEFS: Record<EnemyKind, EnemyDef> = {
  "hollow-thrall": {
    kind: "hollow-thrall",
    name: "Hollow Thrall",
    maxHp: 170,
    maxPoise: 34,
    staggerDuration: 0.75,
    damage: 48,
    walkSpeed: 1.3,
    runSpeed: 3.5,
    radius: 0.45,
    height: 1.75,
    aggroRange: 14,
    aether: 85,
    drops: [{ id: "hollow-bone", count: 1, chance: 0.6 }],
    boss: false,
  },
  "wraith-shade": {
    kind: "wraith-shade",
    name: "Shade",
    maxHp: 90,
    maxPoise: 20,
    staggerDuration: 0.8,
    damage: 34,
    walkSpeed: 1.8,
    runSpeed: 4.0,
    radius: 0.4,
    height: 1.7,
    aggroRange: 40,
    aether: 40,
    drops: [],
    boss: false,
  },
  "forgotten-king": BOSSES["forgotten-king"].def,
  "blood-empress": BOSSES["blood-empress"].def,
  "eternal-wraith": BOSSES["eternal-wraith"].def,
};

/** Limits how many regular enemies may swing at the player at once, so group fights stay fair. */
export class AttackTokens {
  private holders = new Set<Enemy>();
  constructor(readonly max = 2) {}

  take(e: Enemy): boolean {
    if (this.holders.has(e)) return true;
    if (this.holders.size >= this.max) return false;
    this.holders.add(e);
    return true;
  }

  release(e: Enemy): void {
    this.holders.delete(e);
  }

  clear(): void {
    this.holders.clear();
  }

  get count(): number {
    return this.holders.size;
  }
}

export interface EnemyContext {
  player: Player;
  events: EventBus;
  tokens: AttackTokens;
  rng: () => number;
}

export interface Brain {
  /** Current AI state, for the animator and for tests. */
  readonly state: string;
  update(self: Enemy, dt: number, ctx: EnemyContext): void;
  reset(self: Enemy): void;
}

export class Enemy extends Actor {
  readonly faction = "enemy" as const;
  readonly name: string;
  readonly home = new Vector3();
  homeYaw = 0;
  /** False while despawned (dead and gone, or a boss already beaten). */
  active = true;
  readonly moveVelocity = new Vector3();
  /** 0 standing, 1 walking, 2 running. For the animator. */
  gait = 0;
  phase = 1;
  /** Frontal hits are mostly blocked while this is above zero (the King's guard). */
  guardTime = 0;
  /** Hits pass through while above zero (the King's phase-change roar). */
  invulnTime = 0;
  rewarded = false;

  constructor(
    readonly def: EnemyDef,
    public brain: Brain,
    homeX: number,
    homeY: number,
    homeZ: number,
    homeYaw = 0,
  ) {
    super(def.maxHp, 100, def.maxPoise);
    this.name = def.name;
    this.radius = def.radius;
    this.height = def.height;
    this.home.set(homeX, homeY, homeZ);
    this.homeYaw = homeYaw;
    this.position.copy(this.home);
    this.yaw = homeYaw;
  }

  get kind(): EnemyKind {
    return this.def.kind;
  }

  override get invulnerable(): boolean {
    return this.invulnTime > 0;
  }

  override get staggerDuration(): number {
    return this.def.staggerDuration;
  }

  override damageTakenScale(attacker: Actor, _move: AttackMove): number {
    if (this.guardTime > 0 && this.facingError(attacker.position) < Math.PI / 2.4) return 0.15;
    return 1;
  }

  /** Back home, full health, ready to fight again. */
  reset(): void {
    this.position.copy(this.home);
    this.yaw = this.homeYaw;
    this.vitals.restoreAll();
    this.poise = this.maxPoise;
    this.staggerTime = 0;
    this.riposteable = false;
    this.guardTime = 0;
    this.invulnTime = 0;
    this.phase = 1;
    this.deadTime = -1;
    this.rewarded = false;
    this.attack.cancel();
    this.push.set(0, 0, 0);
    this.moveVelocity.set(0, 0, 0);
    this.active = true;
    this.brain.reset(this);
  }

  update(dt: number, ctx: EnemyContext): void {
    this.tickCommon(dt);
    if (this.guardTime > 0) this.guardTime = Math.max(0, this.guardTime - dt);
    if (this.invulnTime > 0) this.invulnTime = Math.max(0, this.invulnTime - dt);
    this.moveVelocity.set(0, 0, 0);
    this.gait = 0;
    if (!this.alive) {
      this.attack.cancel();
      ctx.tokens.release(this);
      return;
    }
    this.brain.update(this, dt, ctx);
  }

  // Small movement helpers shared by brains.

  yawTo(p: Vector3): number {
    return yawOf(p.x - this.position.x, p.z - this.position.z);
  }

  faceToward(p: Vector3, maxStep: number): void {
    const target = this.yawTo(p);
    const d = angleDiff(this.yaw, target);
    this.yaw += Math.abs(d) <= maxStep ? d : Math.sign(d) * maxStep;
  }

  walkToward(p: Vector3, speed: number, stopAt = 0): number {
    const dx = p.x - this.position.x;
    const dz = p.z - this.position.z;
    const d = Math.hypot(dx, dz);
    if (d > stopAt && d > 0.001) {
      this.moveVelocity.set((dx / d) * speed, 0, (dz / d) * speed);
    }
    return d;
  }

  /** Strafe around `p` at roughly `radius`, `dir` = +1 or -1. */
  circle(p: Vector3, radius: number, speed: number, dir: number): void {
    const dx = this.position.x - p.x;
    const dz = this.position.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    // Tangent plus a correction toward the wanted radius.
    const tx = (-dz / d) * dir;
    const tz = (dx / d) * dir;
    const pull = (radius - d) * 0.8;
    const vx = tx + (dx / d) * pull;
    const vz = tz + (dz / d) * pull;
    const len = Math.hypot(vx, vz) || 1;
    this.moveVelocity.set((vx / len) * speed, 0, (vz / len) * speed);
  }
}

export const BOSS_MOVES = KING_MOVES;
export const THRALL_MOVESET = THRALL_MOVES;
