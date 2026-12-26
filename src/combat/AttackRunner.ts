import type { Actor } from "../entities/Actor";
import type { AttackMove } from "./moves";

export type AttackPhase = "none" | "windup" | "active" | "recovery";

/** Runs one attack through wind-up, active and recovery, and remembers who it already hit. */
export class AttackRunner {
  move: AttackMove | null = null;
  time = 0;
  /** Wind-up is multiplied by this (the boss gets faster in phase 2). */
  windupScale = 1;
  readonly hitSet = new Set<Actor>();

  start(move: AttackMove, windupScale = 1): void {
    this.move = move;
    this.time = 0;
    this.windupScale = windupScale;
    this.hitSet.clear();
  }

  cancel(): void {
    this.move = null;
    this.time = 0;
    this.hitSet.clear();
  }

  get windupTime(): number {
    return this.move ? this.move.windup * this.windupScale : 0;
  }

  get totalTime(): number {
    const m = this.move;
    return m ? this.windupTime + m.active + m.recovery : 0;
  }

  get phase(): AttackPhase {
    const m = this.move;
    if (!m) return "none";
    const w = this.windupTime;
    if (this.time < w) return "windup";
    if (this.time < w + m.active) return "active";
    if (this.time < w + m.active + m.recovery) return "recovery";
    return "none";
  }

  /** 0..1 progress through the current phase. */
  get phaseProgress(): number {
    const m = this.move;
    if (!m) return 0;
    const w = this.windupTime;
    switch (this.phase) {
      case "windup":
        return w > 0 ? this.time / w : 1;
      case "active":
        return (this.time - w) / m.active;
      case "recovery":
        return (this.time - w - m.active) / m.recovery;
      default:
        return 1;
    }
  }

  /** Advance time. Returns the phase that just started this tick, if any. */
  update(dt: number): AttackPhase | null {
    if (!this.move) return null;
    const before = this.phase;
    this.time += dt;
    const after = this.phase;
    if (after === "none") {
      this.move = null;
      return before === "none" ? null : "none";
    }
    return after !== before ? after : null;
  }

  get running(): boolean {
    return this.move !== null;
  }
}
