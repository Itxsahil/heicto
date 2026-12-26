import { Vector3 } from "three";
import { LONGSWORD_MOVES, type AttackMove } from "../combat/moves";
import type { EventBus } from "../core/events";
import { angleDiff, clamp, stepAngle, yawOf } from "../core/math";
import type { Action, InputFrame } from "../input/actions";
import { Inventory } from "../items/Inventory";
import { itemDef } from "../items/items";
import { Actor } from "./Actor";
import type { Enemy } from "./Enemy";
import {
  STARTING_ATTRIBUTES,
  damageScaleFor,
  levelOf,
  maxHpFor,
  maxStaminaFor,
  type Attributes,
} from "./Progression";

export type PlayerState = "move" | "attack" | "dodge" | "parry" | "stagger" | "drink" | "dead";

export const PLAYER_TUNING = {
  walkSpeed: 4.3,
  sprintSpeed: 7.0,
  blockSpeed: 2.1,
  drinkSpeed: 1.2,
  turnRate: 12,
  sprintDrain: 17,
  staminaRegen: 48,
  dodgeCost: 20,
  dodgeTime: 0.6,
  dodgeSpeed: 9.5,
  iFrameStart: 0.03,
  iFrameEnd: 0.4,
  backstepTime: 0.38,
  parryCost: 12,
  parryTime: 0.55,
  parryWindow: [0.03, 0.24] as [number, number],
  drinkTime: 1.1,
  drinkHealAt: 0.6,
  flaskHealFraction: 0.5,
  bufferTime: 0.3,
  lockRange: 24,
  lockBreakRange: 30,
  maxFlasks: 3,
};

const BUFFERED: Action[] = ["dodge", "light", "heavy", "parry", "useItem"];

export interface PlayerContext {
  cameraYaw: number;
  events: EventBus;
  enemies: readonly Enemy[];
}

export class Player extends Actor {
  readonly faction = "player" as const;
  readonly name = "Ashen Wanderer";

  state: PlayerState = "move";
  stateTime = 0;
  attributes: Attributes = { ...STARTING_ATTRIBUTES };
  aether = 0;
  flasks = PLAYER_TUNING.maxFlasks;
  maxFlasks = PLAYER_TUNING.maxFlasks;
  readonly inventory = new Inventory();

  /** Desired velocity from the controller this tick (m/s on XZ). The game applies it with collisions. */
  readonly moveVelocity = new Vector3();
  lockTarget: Enemy | null = null;
  blocking = false;
  sprinting = false;
  /** 0 idle, 1 walking, 2 sprinting. Used by the animator. */
  gait = 0;

  private buffered: { action: Action; time: number } | null = null;
  private dodgeDir = new Vector3();
  private dodgeIsBackstep = false;
  private healedThisDrink = false;
  private strideDistance = 0;

  constructor() {
    super(260, 90, 14);
    this.radius = 0.42;
    this.height = 1.8;
    this.inventory.add("pilgrim-longsword");
    this.inventory.add("ember-flask");
    this.inventory.equip("pilgrim-longsword");
    this.recalcStats(true);
  }

  get level(): number {
    return levelOf(this.attributes);
  }

  override get invulnerable(): boolean {
    if (this.state !== "dodge") return false;
    const end = this.dodgeIsBackstep ? PLAYER_TUNING.backstepTime * 0.7 : PLAYER_TUNING.iFrameEnd;
    return this.stateTime >= PLAYER_TUNING.iFrameStart && this.stateTime <= end;
  }

  override get staggerDuration(): number {
    return 0.42;
  }

  get parryActive(): boolean {
    const [a, b] = PLAYER_TUNING.parryWindow;
    return this.state === "parry" && this.stateTime >= a && this.stateTime <= b;
  }

  override defendAgainst(): "parry" | "block" | "none" {
    if (this.parryActive) return "parry";
    if (this.blocking && this.state === "move") return "block";
    return "none";
  }

  /** Damage before the move multiplier: weapon attack scaled by Strength. */
  get baseDamage(): number {
    return this.inventory.equippedStat("attack") * damageScaleFor(this.attributes);
  }

  get staminaRegenRate(): number {
    let rate = PLAYER_TUNING.staminaRegen * (1 + this.inventory.equippedStat("staminaRegen"));
    if (this.blocking) rate *= 0.35;
    return rate;
  }

  /** Apply attributes and gear to max health and stamina. `refill` tops both up. */
  recalcStats(refill = false): void {
    const hpRatio = this.vitals.hp / this.vitals.maxHp;
    this.vitals.maxHp = maxHpFor(this.attributes) + this.inventory.equippedStat("maxHp");
    this.vitals.maxStamina = maxStaminaFor(this.attributes);
    if (refill) this.vitals.restoreAll();
    else {
      this.vitals.hp = clamp(Math.round(this.vitals.maxHp * hpRatio), this.vitals.hp > 0 ? 1 : 0, this.vitals.maxHp);
      this.vitals.stamina = Math.min(this.vitals.stamina, this.vitals.maxStamina);
    }
  }

  private setState(s: PlayerState): void {
    this.state = s;
    this.stateTime = 0;
  }

  /** Bring the player back at a point, fully restored. */
  respawnAt(x: number, y: number, z: number, yaw: number): void {
    this.position.set(x, y, z);
    this.yaw = yaw;
    this.push.set(0, 0, 0);
    this.vitals.restoreAll();
    this.poise = this.maxPoise;
    this.staggerTime = 0;
    this.riposteable = false;
    this.deadTime = -1;
    this.attack.cancel();
    this.lockTarget = null;
    this.blocking = false;
    this.buffered = null;
    this.setState("move");
  }

  refillFlasks(): void {
    this.flasks = this.maxFlasks;
  }

  update(dt: number, input: InputFrame, ctx: PlayerContext): void {
    this.tickCommon(dt);
    this.stateTime += dt;
    this.moveVelocity.set(0, 0, 0);

    if (!this.alive) {
      if (this.state !== "dead") {
        this.setState("dead");
        this.attack.cancel();
        this.lockTarget = null;
      }
      return;
    }

    // Remember combat buttons briefly so a press just before an action ends still counts.
    for (const a of BUFFERED) if (input.pressed.has(a)) this.buffered = { action: a, time: 0 };
    if (this.buffered) {
      this.buffered.time += dt;
      if (this.buffered.time > PLAYER_TUNING.bufferTime) this.buffered = null;
    }

    if (input.pressed.has("lockOn")) this.toggleLock(ctx);
    this.validateLock();

    // Camera-relative stick direction on the ground.
    const mag = Math.min(1, Math.hypot(input.moveX, input.moveY));
    const stickYaw = ctx.cameraYaw - Math.atan2(input.moveX, input.moveY);
    const moving = mag > 0.15;

    if (this.staggerTime > 0 && this.state !== "stagger") {
      this.attack.cancel();
      this.blocking = false;
      this.setState("stagger");
    }

    switch (this.state) {
      case "stagger":
        if (this.staggerTime <= 0) this.setState("move");
        break;
      case "dodge":
        this.updateDodge();
        break;
      case "parry":
        if (this.stateTime >= PLAYER_TUNING.parryTime) this.setState("move");
        break;
      case "drink":
        this.updateDrink(ctx, moving ? stickYaw : null, mag);
        break;
      case "attack":
        this.updateAttack(dt, ctx, moving ? stickYaw : null);
        break;
      case "move":
        this.updateMove(dt, input, ctx, moving, stickYaw, mag);
        break;
      case "dead":
        break;
    }

    this.vitals.tick(dt, this.sprinting ? 0 : this.staminaRegenRate);
    this.trackFootsteps(dt, ctx);
  }

  private consume(action: Action): boolean {
    if (this.buffered?.action === action) {
      this.buffered = null;
      return true;
    }
    return false;
  }

  private updateMove(dt: number, input: InputFrame, ctx: PlayerContext, moving: boolean, stickYaw: number, mag: number): void {
    this.blocking = input.held.has("block") && this.vitals.stamina > 0;
    const wantsSprint = input.held.has("sprint") && moving && !this.blocking;

    // Actions, in priority order.
    if (this.consume("dodge") && this.vitals.spend(PLAYER_TUNING.dodgeCost)) {
      this.startDodge(moving ? stickYaw : null);
      return;
    }
    if (this.consume("parry") && this.vitals.spend(PLAYER_TUNING.parryCost)) {
      this.blocking = false;
      this.faceLockTarget();
      this.setState("parry");
      return;
    }
    if (this.consume("light") && this.startAttack(LONGSWORD_MOVES.light1, ctx)) return;
    if (this.consume("heavy") && this.startAttack(LONGSWORD_MOVES.heavy, ctx)) return;
    if (this.consume("useItem")) {
      if (this.flasks > 0) {
        this.blocking = false;
        this.healedThisDrink = false;
        this.setState("drink");
        return;
      }
      ctx.events.emit("toast", { text: "The Ember Flask is empty. Rest at a sanctuary to refill it." });
    }

    this.sprinting = wantsSprint && this.vitals.stamina > 0;
    if (this.sprinting) this.vitals.drain(PLAYER_TUNING.sprintDrain * dt, 0.5);

    const speed = this.blocking ? PLAYER_TUNING.blockSpeed : this.sprinting ? PLAYER_TUNING.sprintSpeed : PLAYER_TUNING.walkSpeed;
    if (moving) {
      this.moveVelocity.set(Math.sin(stickYaw) * speed * mag, 0, Math.cos(stickYaw) * speed * mag);
    }
    this.gait = moving ? (this.sprinting ? 2 : 1) : 0;

    // Facing: locked-on strafing faces the target; otherwise face where you walk.
    if (this.lockTarget && !this.sprinting) this.turnToward(this.yawToTarget(), PLAYER_TUNING.turnRate * dt);
    else if (moving) this.turnToward(stickYaw, PLAYER_TUNING.turnRate * dt);
  }

  private startAttack(move: AttackMove, ctx: PlayerContext): boolean {
    if (!this.vitals.spend(move.stamina)) return false;
    this.blocking = false;
    this.sprinting = false;
    this.attack.start(move);
    this.faceLockTarget();
    this.setState("attack");
    ctx.events.emit("telegraph", { actor: this, kind: move.heavy ? "heavy" : "light" });
    return true;
  }

  private updateAttack(dt: number, ctx: PlayerContext, stickYaw: number | null): void {
    const runner = this.attack;
    const move = runner.move;
    if (!move) {
      this.setState("move");
      return;
    }
    const phaseStarted = runner.update(dt);
    if (phaseStarted === "active") ctx.events.emit("swing", { actor: this, heavy: !!move.heavy });

    const phase = runner.phase;
    if (phase === "windup") {
      const target = this.lockTarget ? this.yawToTarget() : stickYaw;
      if (target !== null) this.turnToward(target, move.tracking * dt);
    }
    if (phase === "windup" && runner.phaseProgress > 0.6) this.lunge(move.lunge * 0.6);
    if (phase === "active") this.lunge(move.lunge);

    if (phase === "recovery") {
      // Chain the combo, or cancel recovery into a dodge.
      if (move.comboNext && this.buffered?.action === "light" && runner.phaseProgress > 0.15) {
        this.consume("light");
        const next = LONGSWORD_MOVES[move.comboNext];
        if (this.startAttack(next, ctx)) return;
      }
      if (this.buffered?.action === "heavy" && runner.phaseProgress > 0.3) {
        this.consume("heavy");
        if (this.startAttack(LONGSWORD_MOVES.heavy, ctx)) return;
      }
      if (this.buffered?.action === "dodge" && runner.phaseProgress > 0.45) {
        this.consume("dodge");
        if (this.vitals.spend(PLAYER_TUNING.dodgeCost)) {
          this.attack.cancel();
          this.startDodge(stickYaw);
          return;
        }
      }
    }
    if (!runner.running) this.setState("move");
  }

  private lunge(speed: number): void {
    // Don't slide through a locked target.
    if (this.lockTarget && this.distanceTo(this.lockTarget) < this.radius + this.lockTarget.radius + 0.15) return;
    this.moveVelocity.set(Math.sin(this.yaw) * speed, 0, Math.cos(this.yaw) * speed);
  }

  private startDodge(dirYaw: number | null): void {
    this.blocking = false;
    this.sprinting = false;
    this.dodgeIsBackstep = dirYaw === null;
    const yaw = dirYaw ?? this.yaw + Math.PI;
    this.dodgeDir.set(Math.sin(yaw), 0, Math.cos(yaw));
    if (!this.dodgeIsBackstep && !this.lockTarget) this.yaw = yaw;
    this.setState("dodge");
  }

  private updateDodge(): void {
    const total = this.dodgeIsBackstep ? PLAYER_TUNING.backstepTime : PLAYER_TUNING.dodgeTime;
    const t = this.stateTime / total;
    if (t >= 1) {
      this.setState("move");
      return;
    }
    const speed = PLAYER_TUNING.dodgeSpeed * (this.dodgeIsBackstep ? 0.75 : 1) * Math.pow(1 - t, 0.7);
    this.moveVelocity.copy(this.dodgeDir).multiplyScalar(speed);
  }

  private updateDrink(ctx: PlayerContext, stickYaw: number | null, mag: number): void {
    if (stickYaw !== null) {
      this.moveVelocity.set(Math.sin(stickYaw) * PLAYER_TUNING.drinkSpeed * mag, 0, Math.cos(stickYaw) * PLAYER_TUNING.drinkSpeed * mag);
    }
    if (!this.healedThisDrink && this.stateTime >= PLAYER_TUNING.drinkHealAt) {
      this.healedThisDrink = true;
      this.flasks--;
      this.vitals.heal(this.vitals.maxHp * PLAYER_TUNING.flaskHealFraction);
      ctx.events.emit("flaskUsed", {});
    }
    if (this.stateTime >= PLAYER_TUNING.drinkTime) this.setState("move");
  }

  private toggleLock(ctx: PlayerContext): void {
    if (this.lockTarget) {
      this.lockTarget = null;
      return;
    }
    let best: Enemy | null = null;
    let bestScore = Infinity;
    for (const e of ctx.enemies) {
      if (!e.alive || !e.active) continue;
      const d = this.distanceTo(e);
      if (d > PLAYER_TUNING.lockRange) continue;
      const off = Math.abs(angleDiff(ctx.cameraYaw, yawOf(e.position.x - this.position.x, e.position.z - this.position.z)));
      const score = d + off * 10;
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    this.lockTarget = best;
  }

  private validateLock(): void {
    const t = this.lockTarget;
    if (t && (!t.alive || !t.active || this.distanceTo(t) > PLAYER_TUNING.lockBreakRange)) this.lockTarget = null;
  }

  yawToTarget(): number {
    const t = this.lockTarget;
    if (!t) return this.yaw;
    return yawOf(t.position.x - this.position.x, t.position.z - this.position.z);
  }

  private faceLockTarget(): void {
    if (this.lockTarget) this.yaw = this.yawToTarget();
  }

  private turnToward(target: number, maxStep: number): void {
    this.yaw = stepAngle(this.yaw, target, maxStep);
  }

  private trackFootsteps(dt: number, ctx: PlayerContext): void {
    if (this.state !== "move" || this.gait === 0) {
      this.strideDistance = 0;
      return;
    }
    this.strideDistance += this.moveVelocity.length() * dt;
    const stride = this.sprinting ? 2.2 : 1.6;
    if (this.strideDistance >= stride) {
      this.strideDistance -= stride;
      ctx.events.emit("footstep", { actor: this, running: this.sprinting });
    }
  }

  /** Text shown on the character screen for a gear stat. */
  describeEquipped(): string[] {
    return Object.values(this.inventory.equipped)
      .filter((id): id is string => !!id)
      .map((id) => itemDef(id).name);
  }
}
