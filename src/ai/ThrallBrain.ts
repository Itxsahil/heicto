import { THRALL_MOVES } from "../combat/moves";
import type { Brain, Enemy, EnemyContext } from "../entities/Enemy";

export type ThrallState = "idle" | "patrol" | "alert" | "chase" | "circle" | "attack" | "stagger" | "return" | "dead";

const LEASH = 30;
const ALERT_TIME = 0.6;

/** A shambling undead swordsman: wanders its camp, notices you, closes in, circles and swings. */
export class ThrallBrain implements Brain {
  state: ThrallState = "idle";
  private time = 0;
  private cooldown = 0;
  private circleDir = 1;
  private circleTime = 0;
  private wanderX = 0;
  private wanderZ = 0;

  reset(self: Enemy): void {
    this.state = "idle";
    this.time = 0;
    this.cooldown = 0;
    this.wanderX = self.home.x;
    this.wanderZ = self.home.z;
  }

  private go(s: ThrallState): void {
    this.state = s;
    this.time = 0;
  }

  update(self: Enemy, dt: number, ctx: EnemyContext): void {
    const player = ctx.player;
    this.time += dt;
    if (this.cooldown > 0) this.cooldown -= dt;

    if (self.staggerTime > 0) {
      if (this.state !== "stagger") {
        ctx.tokens.release(self);
        this.go("stagger");
      }
      return;
    }
    if (this.state === "stagger") this.go("chase");

    const distPlayer = self.distanceTo(player);
    const distHome = Math.hypot(self.position.x - self.home.x, self.position.z - self.home.z);
    const engaged = this.state === "chase" || this.state === "circle" || this.state === "attack" || this.state === "alert";

    // Give up and go home if dragged too far or the player died.
    if (engaged && (distHome > LEASH || !player.alive)) {
      self.attack.cancel();
      ctx.tokens.release(self);
      this.go("return");
    }

    switch (this.state) {
      case "idle":
      case "patrol": {
        if (this.state === "idle" && this.time > 2 + ctx.rng() * 3) {
          const a = ctx.rng() * Math.PI * 2;
          const r = 2 + ctx.rng() * 4;
          this.wanderX = self.home.x + Math.cos(a) * r;
          this.wanderZ = self.home.z + Math.sin(a) * r;
          this.go("patrol");
        } else if (this.state === "patrol") {
          const dx = this.wanderX - self.position.x;
          const dz = this.wanderZ - self.position.z;
          const d = Math.hypot(dx, dz);
          if (d < 0.4 || this.time > 8) this.go("idle");
          else {
            self.moveVelocity.set((dx / d) * self.def.walkSpeed, 0, (dz / d) * self.def.walkSpeed);
            self.yaw = Math.atan2(dx, dz);
            self.gait = 1;
          }
        }
        if (player.alive && this.notices(self, distPlayer, ctx)) {
          this.go("alert");
          ctx.events.emit("enemyAlert", { enemy: self });
        }
        break;
      }
      case "alert":
        self.faceToward(player.position, 6 * dt);
        if (this.time >= ALERT_TIME) this.go("chase");
        break;
      case "chase": {
        self.faceToward(player.position, 5 * dt);
        const reach = THRALL_MOVES[0].range + player.radius;
        if (distPlayer <= reach + 0.2) {
          if (this.cooldown <= 0 && ctx.tokens.take(self)) this.startAttack(self, ctx);
          else this.startCircle(ctx);
        } else {
          self.walkToward(player.position, self.def.runSpeed);
          self.gait = 2;
        }
        break;
      }
      case "circle":
        self.faceToward(player.position, 6 * dt);
        self.circle(player.position, 3.0, self.def.walkSpeed * 1.2, this.circleDir);
        self.gait = 1;
        if (this.time > this.circleTime) {
          if (this.cooldown <= 0 && distPlayer < 4.2 && ctx.tokens.take(self)) this.startAttack(self, ctx);
          else this.go("chase");
        }
        break;
      case "attack":
        this.updateAttack(self, dt, ctx);
        break;
      case "return": {
        const d = self.walkToward(self.home, self.def.runSpeed * 0.8);
        self.gait = 2;
        self.yaw = Math.atan2(self.moveVelocity.x, self.moveVelocity.z) || self.yaw;
        if (d < 0.6) {
          self.vitals.restoreAll();
          self.yaw = self.homeYaw;
          this.go("idle");
        }
        break;
      }
      case "stagger":
      case "dead":
        break;
    }
  }

  private notices(self: Enemy, dist: number, ctx: EnemyContext): boolean {
    if (dist > self.def.aggroRange) return false;
    if (dist < 6) return true;
    // Farther away, it only sees what's in front of it.
    return self.facingError(ctx.player.position) < Math.PI * 0.6;
  }

  private startCircle(ctx: EnemyContext): void {
    this.circleDir = ctx.rng() < 0.5 ? -1 : 1;
    this.circleTime = 1 + ctx.rng() * 1.6;
    this.go("circle");
  }

  private startAttack(self: Enemy, ctx: EnemyContext): void {
    const move = ctx.rng() < 0.65 ? THRALL_MOVES[0] : THRALL_MOVES[1];
    self.attack.start(move);
    ctx.events.emit("telegraph", { actor: self, kind: move.heavy ? "heavy" : "light" });
    this.go("attack");
  }

  private updateAttack(self: Enemy, dt: number, ctx: EnemyContext): void {
    const runner = self.attack;
    const move = runner.move;
    if (!move) {
      this.finishAttack(self, ctx);
      return;
    }
    const started = runner.update(dt);
    if (started === "active") ctx.events.emit("swing", { actor: self, heavy: !!move.heavy });
    const phase = runner.phase;
    if (phase === "windup") {
      self.faceToward(ctx.player.position, move.tracking * dt);
      if (runner.phaseProgress > 0.7 && self.distanceTo(ctx.player) > 1.2) self.moveVelocity.set(Math.sin(self.yaw) * move.lunge, 0, Math.cos(self.yaw) * move.lunge);
    } else if (phase === "active" && self.distanceTo(ctx.player) > 1.2) {
      self.moveVelocity.set(Math.sin(self.yaw) * move.lunge, 0, Math.cos(self.yaw) * move.lunge);
    }
    if (!runner.running) this.finishAttack(self, ctx);
  }

  private finishAttack(self: Enemy, ctx: EnemyContext): void {
    ctx.tokens.release(self);
    this.cooldown = 1.1 + ctx.rng() * 1.4;
    this.startCircle(ctx);
  }
}
