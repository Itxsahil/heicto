import type { Vector3 } from "three";
import type { AttackMove } from "../combat/moves";
import type { Brain, Enemy, EnemyContext } from "../entities/Enemy";
import type { BossSpec } from "./bosses";

export type BossState = "dormant" | "intro" | "fight" | "attack" | "guard" | "roar" | "stagger" | "blink" | "backstep" | "dead";

export const BOSS_TUNING = {
  introTime: 2.6,
  roarTime: 2.0,
  phase2At: 0.5,
  guardTime: 1.6,
  roarPushRadius: 6,
  blinkTime: 0.55,
  backstepTime: 0.4,
};

/**
 * One brain for every boss, driven by its BossSpec. Every boss has two phases: below half health it
 * roars (can't be hurt while roaring), winds up faster and unlocks its phase-two moves. Specs add
 * their own habits: the King raises his guard, the Empress leaps back and dashes in, the Wraith
 * vanishes and strikes from behind and calls shades to fight beside it.
 */
export class BossBrain implements Brain {
  state: BossState = "dormant";
  private time = 0;
  private cooldown = 0;
  private blinkCooldown = 4;
  private lastMoves: string[] = [];
  private chainNext: AttackMove | null = null;
  private strafeDir = 1;
  private queued: AttackMove | null = null;

  constructor(readonly spec: BossSpec) {}

  reset(): void {
    this.state = "dormant";
    this.time = 0;
    this.cooldown = 0;
    this.blinkCooldown = 4;
    this.lastMoves = [];
    this.chainNext = null;
    this.queued = null;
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

  private go(s: BossState): void {
    this.state = s;
    this.time = 0;
  }

  update(self: Enemy, dt: number, ctx: EnemyContext): void {
    this.time += dt;
    if (this.cooldown > 0) this.cooldown -= dt;
    if (this.blinkCooldown > 0) this.blinkCooldown -= dt;
    const player = ctx.player;

    if (this.state === "dormant") return;

    if (self.staggerTime > 0) {
      if (this.state !== "stagger") {
        this.chainNext = null;
        this.queued = null;
        this.go("stagger");
      }
      return;
    }

    // Phase change once, at half health.
    if (self.phase === 1 && self.vitals.hp <= self.vitals.maxHp * BOSS_TUNING.phase2At && this.state !== "attack") {
      self.phase = 2;
      self.invulnTime = BOSS_TUNING.roarTime;
      self.guardTime = 0;
      this.go("roar");
      ctx.events.emit("bossPhaseChanged", { boss: self, phase: 2 });
      if (this.spec.summon) ctx.events.emit("bossSummon", { boss: self, count: this.spec.summon.count });
      // The roar shoves the player away.
      const d = self.distanceTo(player);
      if (d < BOSS_TUNING.roarPushRadius && player.alive) {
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
        if (this.time >= BOSS_TUNING.introTime) this.go("fight");
        break;
      case "roar":
        if (this.time >= BOSS_TUNING.roarTime) this.go("fight");
        break;
      case "stagger":
        this.go("fight");
        this.cooldown = 0.3;
        break;
      case "guard":
        self.faceToward(player.position, 2.5 * dt);
        self.walkToward(player.position, self.def.walkSpeed * 0.5, 3);
        self.gait = 1;
        if (this.time >= BOSS_TUNING.guardTime) {
          self.guardTime = 0;
          this.go("fight");
          this.cooldown = 0;
        }
        break;
      case "blink":
        this.updateBlink(self, ctx);
        break;
      case "backstep":
        this.updateBackstep(self, ctx);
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
      const sp = this.spec;
      if (sp.blink && this.blinkCooldown <= 0 && d >= sp.blink.minDist) {
        this.blinkCooldown = sp.blink.cooldown * (self.phase === 2 ? 0.6 : 1);
        self.invulnTime = BOSS_TUNING.blinkTime;
        ctx.events.emit("bossBlink", { boss: self, phase: "vanish" });
        this.go("blink");
        return;
      }
      if (sp.backstep && d < 3 && ctx.rng() < sp.backstep.chance) {
        this.queued = sp.backstep.follow;
        self.invulnTime = 0.2;
        this.go("backstep");
        return;
      }
      const move = this.pickMove(self, player.position, d, ctx.rng);
      if (move) {
        this.startAttack(self, move, ctx);
        return;
      }
    }

    // Close the distance, or pace around at weapon's length.
    const speed = self.phase === 2 ? self.def.runSpeed : self.def.walkSpeed;
    const pace = this.spec.strafeRadius;
    if (d > pace + 0.2) {
      self.walkToward(player.position, speed);
      self.gait = self.phase === 2 ? 2 : 1;
    } else {
      if (ctx.rng() < dt * 0.5) this.strafeDir *= -1;
      self.circle(player.position, pace, self.def.walkSpeed * 0.6, this.strafeDir);
      self.gait = 1;
    }
  }

  /** Vanish, then reappear behind the player and strike. */
  private updateBlink(self: Enemy, ctx: EnemyContext): void {
    if (this.time < BOSS_TUNING.blinkTime) return;
    const p = ctx.player;
    const back = 2.8;
    self.position.x = p.position.x - Math.sin(p.yaw) * back;
    self.position.z = p.position.z - Math.cos(p.yaw) * back;
    self.yaw = Math.atan2(p.position.x - self.position.x, p.position.z - self.position.z);
    ctx.events.emit("bossBlink", { boss: self, phase: "appear" });
    if (this.spec.blink) this.startAttack(self, this.spec.blink.move, ctx);
    else this.go("fight");
  }

  /** Leap back out of reach, then come straight back in. */
  private updateBackstep(self: Enemy, ctx: EnemyContext): void {
    const p = ctx.player;
    const d = self.distanceTo(p) || 1;
    const speed = 8 * (1 - this.time / BOSS_TUNING.backstepTime);
    self.moveVelocity.set(((self.position.x - p.position.x) / d) * speed, 0, ((self.position.z - p.position.z) / d) * speed);
    self.faceToward(p.position, 10);
    if (this.time >= BOSS_TUNING.backstepTime) {
      const next = this.queued;
      this.queued = null;
      if (next) this.startAttack(self, next, ctx);
      else this.go("fight");
    }
  }

  private pickMove(self: Enemy, playerPos: Vector3, dist: number, rng: () => number): AttackMove | null {
    const sp = this.spec;
    if (dist <= 3.6 && sp.guardChance > 0 && rng() < sp.guardChance * (self.phase === 2 ? 0.8 : 1)) {
      self.guardTime = BOSS_TUNING.guardTime;
      this.go("guard");
      return null;
    }
    const behind = self.facingError(playerPos) > Math.PI * 0.55;
    const options = sp.rules
      .filter((r) => dist >= r.minDist && dist <= r.maxDist && (r.phase ?? 1) <= self.phase)
      .map((r) => ({ move: r.move, weight: behind && r.behindWeight ? r.behindWeight : r.weight }));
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
    self.attack.start(move, self.phase === 2 ? this.spec.phase2WindupScale : 1);
    this.lastMoves.push(move.id);
    if (this.lastMoves.length > 2) this.lastMoves.shift();
    ctx.events.emit("telegraph", { actor: self, kind: move.shape === "circle" ? "area" : move.heavy ? "heavy" : "light" });
    const chain = this.spec.chains.find((c) => c.from === move.id && (c.anyPhase || self.phase === 2));
    this.chainNext = chain && ctx.rng() < chain.chance ? chain.to : null;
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
      // Long lunges (thrusts, dashes) start moving at the very end of the wind-up.
      if (move.lunge > 6 && runner.phaseProgress > 0.85) this.lunge(self, move.lunge, player);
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
    if (d < self.radius + 0.9) return;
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
