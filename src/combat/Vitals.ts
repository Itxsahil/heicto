import { clamp } from "../core/math";

/** Health and stamina with souls-style stamina rules. */
export class Vitals {
  hp: number;
  stamina: number;
  /** Seconds before stamina starts coming back after it was spent. */
  regenDelay = 0;

  constructor(
    public maxHp: number,
    public maxStamina: number,
  ) {
    this.hp = maxHp;
    this.stamina = maxStamina;
  }

  get alive(): boolean {
    return this.hp > 0;
  }

  /**
   * An action can start while any stamina is left, like most soulslikes.
   * The bar then drops to zero at worst, never below.
   */
  canSpend(): boolean {
    return this.stamina > 0;
  }

  spend(cost: number, delay = 0.65): boolean {
    if (!this.canSpend()) return false;
    this.stamina = Math.max(0, this.stamina - cost);
    this.regenDelay = Math.max(this.regenDelay, delay);
    return true;
  }

  /** Drain without the "any stamina left" rule (blocking hits, sprinting). */
  drain(amount: number, delay = 0.65): void {
    this.stamina = Math.max(0, this.stamina - amount);
    this.regenDelay = Math.max(this.regenDelay, delay);
  }

  damage(amount: number): number {
    const before = this.hp;
    this.hp = clamp(this.hp - amount, 0, this.maxHp);
    return before - this.hp;
  }

  heal(amount: number): void {
    this.hp = clamp(this.hp + amount, 0, this.maxHp);
  }

  tick(dt: number, regenPerSecond: number): void {
    if (this.regenDelay > 0) {
      this.regenDelay = Math.max(0, this.regenDelay - dt);
      return;
    }
    this.stamina = clamp(this.stamina + regenPerSecond * dt, 0, this.maxStamina);
  }

  restoreAll(): void {
    this.hp = this.maxHp;
    this.stamina = this.maxStamina;
    this.regenDelay = 0;
  }
}
