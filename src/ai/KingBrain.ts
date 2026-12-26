import type { Vector3 } from "three";
import { KING_MOVES, type AttackMove } from "../combat/moves";
import type { Brain, Enemy, EnemyContext } from "../entities/Enemy";

export type KingState = "dormant" | "intro" | "fight" | "attack" | "guard" | "roar" | "stagger" | "dead";

export const KING_TUNING = {
  introTime: 2.6,
  roarTime: 2.0,
  phase2At: 0.5,
  phase2WindupScale: 0.8,
  guardTime: 1.6,
  roarPushRadius: 6,
};

/**
 * The Forgotten King. Two phases:
 * 1. Heavy, readable sweeps, overheads and a long thrust; sometimes raises his guard.
 * 2. Below half health he roars (can't be hurt while roaring), winds up faster,
 *    chains sweep into overhead, and adds a ground stomp that hits all around him.
 */
export class KingBrain implements Brain {
  state: KingState = "dormant";
  private time = 0;
  private cooldown = 0;
  private lastMoves: string[] = [];
  private chainNext: AttackMove | null = null;
  private strafeDir = 1;

  reset(): void {
    this.state = "dormant";
    this.time = 0;
    this.cooldown = 0;
    this.lastMoves = [];
    this.chainNext = null;
  }

  /** Called by the game when the player walks through the fog gate. */
  wake(self: Enemy, ctx: EnemyContext): void {
    if (this.state !== "dormant") return;
    this.go("intro");
    ctx.events.emit("bossEncounterStarted", { boss: self });
  }

  get awake(): boolean {
    return this.state !== "dormant" && this.state !== "dead";
  }

  private go(s: KingState): void {
    this.state = s;
    this.time = 0;
  }

  update(self: Enemy, dt: number, ctx: EnemyContext): void {
    this.time += dt;
    if (this.cooldown > 0) this.cooldown -= dt;
    const player = ctx.player;

    if (this.state === "dormant") return;

    if (self.staggerTime > 0) {
      if (this.state !== "stagger") {
        this.chainNext = null;
        this.go("stagger");
      }
      return;
    }

    // Phase change once, at half health.
    if (self.phase === 1 && self.vitals.hp <= self.vitals.maxHp * KING_TUNING.phase2At && this.state !== "attack") {
      self.phase = 2;
      self.invulnTime = KING_TUNING.roarTime;
      self.guardTime = 0;
      this.go("roar");
      ctx.events.emit("bossPhaseChanged", { boss: self, phase: 2 });
      // The roar shoves the player away.
      const d = self.distanceTo(player);
      if (d < KING_TUNING.roarPushRadius && player.alive) {
        const dx = (player.position.x - self.position.x) / (d || 1);
        const dz = (player.position.z - self.position.z) / (d || 1);
        player.push.x += dx * 9;
        player.push.z += dz * 9;
      }
      return;
    }

    switch (this.state) {
      case "intro":
        self.faceToward(player.position, 1.5 * dt);
        if (this.time >= KING_TUNING.introTime) this.go("fight");
        break;
      case "roar":
        if (this.time >= KING_TUNING.roarTime) this.go("fight");
        break;
      case "stagger":
        this.go("fight");
        this.cooldown = 0.3;
        break;
      case "guard":
        self.faceToward(player.position, 2.5 * dt);
        self.walkToward(player.position, self.def.walkSpeed * 0.5, 3);
        self.gait = 1;
        if (this.time >= KING_TUNING.guardTime) {
          self.guardTime = 0;
          this.go("fight");
          this.cooldown = 0;
        }
        break;
      case "fight":
        this.updateFight(self, dt, ctx);
        break;
      case "attack":
        this.updateAttack(self, dt, ctx);
        break;
      case "dead":
        break;
    }
  }

  private updateFight(self: Enemy, dt: number, ctx: EnemyContext): void {
    const player = ctx.player;
    if (!player.alive) return;
    const d = self.distanceTo(player);
    self.faceToward(player.position, 2.6 * dt);

    if (this.cooldown <= 0) {
      const move = this.pickMove(self, player.position, d, ctx.rng);
      if (move) {
        this.startAttack(self, move, ctx);
        return;
      }
    }

    // Close the distance with heavy steps, or pace around at sword's length.
    const speed = self.phase === 2 ? self.def.runSpeed : self.def.walkSpeed;
    if (d > 3.6) {
      self.walkToward(player.position, speed);
      self.gait = self.phase === 2 ? 2 : 1;
    } else {
      if (ctx.rng() < dt * 0.5) this.strafeDir *= -1;
      self.circle(player.position, 3.4, self.def.walkSpeed * 0.6, this.strafeDir);
      self.gait = 1;
    }
  }

  private pickMove(self: Enemy, playerPos: Vector3, dist: number, rng: () => number): AttackMove | null {
    const options: { move: AttackMove; weight: number }[] = [];
    if (dist > 6 && dist < 12) options.push({ move: KING_MOVES.thrust, weight: 3 });
    if (dist <= 4.6) {
      options.push({ move: KING_MOVES.sweep, weight: 3 });
      options.push({ move: KING_MOVES.overhead, weight: 2 });
    }
    if (dist <= 3.8 && self.phase === 2) {
      // He punishes players who hug his back.
      const behind = self.facingError(playerPos) > Math.PI * 0.55;
      options.push({ move: KING_MOVES.stomp, weight: behind ? 8 : 2.5 });
    }
    if (dist <= 3.6 && rng() < (self.phase === 2 ? 0.1 : 0.12)) {
      // Raise the guard instead of attacking.
      self.guardTime = KING_TUNING.guardTime;
      this.go("guard");
      return null;
    }
    // Don't use the same move three times in a row.
    const filtered = options.filter((o) => !(this.lastMoves.length >= 2 && this.lastMoves.every((m) => m === o.move.id)));
    const pool = filtered.length ? filtered : options;
    if (!pool.length) return null;
    const total = pool.reduce((s, o) => s + o.weight, 0);
    let r = rng() * total;
    for (const o of pool) {
      r -= o.weight;
      if (r <= 0) return o.move;
    }
    return pool[pool.length - 1].move;
  }

  private startAttack(self: Enemy, move: AttackMove, ctx: EnemyContext): void {
    self.attack.start(move, self.phase === 2 ? KING_TUNING.phase2WindupScale : 1);
    this.lastMoves.push(move.id);
    if (this.lastMoves.length > 2) this.lastMoves.shift();
    ctx.events.emit("telegraph", { actor: self, kind: move.shape === "circle" ? "area" : move.heavy ? "heavy" : "light" });
    // Phase 2: a sweep can roll straight into an overhead.
    this.chainNext = self.phase === 2 && move.id === "sweep" && ctx.rng() < 0.5 ? KING_MOVES.overhead : null;
    this.go("attack");
  }

  private updateAttack(self: Enemy, dt: number, ctx: EnemyContext): void {
    const runner = self.attack;
    const move = runner.move;
    if (!move) {
      this.endAttack(ctx);
      return;
    }
    const started = runner.update(dt);
    if (started === "active") ctx.events.emit("swing", { actor: self, heavy: !!move.heavy });
    const phase = runner.phase;
    const player = ctx.player;
    if (phase === "windup") {
      self.faceToward(player.position, move.tracking * dt);
      if (move.id === "thrust" && runner.phaseProgress > 0.85) this.lunge(self, move.lunge, player);
    } else if (phase === "active" && move.lunge > 0) {
      this.lunge(self, move.lunge, player);
    }
    if (phase === "recovery" && this.chainNext && runner.phaseProgress > 0.25) {
      const next = this.chainNext;
      this.chainNext = null;
      this.startAttack(self, next, ctx);
      return;
    }
    if (!runner.running) this.endAttack(ctx);
  }

  private lunge(self: Enemy, speed: number, player: { position: { x: number; z: number } }): void {
    const d = Math.hypot(player.position.x - self.position.x, player.position.z - self.position.z);
    if (d < self.radius + 1.0) return;
    self.moveVelocity.set(Math.sin(self.yaw) * speed, 0, Math.cos(self.yaw) * speed);
  }

  private endAttack(ctx: EnemyContext): void {
    this.cooldown = 0.5 + ctx.rng() * 0.9;
    this.go("fight");
  }

  markDead(): void {
    this.go("dead");
  }
}
