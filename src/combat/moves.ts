/**
 * Attack data. Every attack has a wind-up (the readable tell), an active window
 * (when it can hit) and a recovery (when the attacker is open to punishment).
 */
export interface AttackMove {
  id: string;
  /** Stamina the attacker spends (players only; enemies ignore it). */
  stamina: number;
  windup: number;
  active: number;
  recovery: number;
  /** Multiplier on the attacker's base damage. */
  damage: number;
  /** How much this hit wears down the target's poise. */
  poiseDamage: number;
  /** "arc": a swing in front of the attacker. "circle": everything around it. */
  shape: "arc" | "circle";
  range: number;
  /** Full width of an arc swing, in radians. */
  arc: number;
  /** Forward speed during the end of wind-up and the active window, in m/s. */
  lunge: number;
  /** How fast the attacker can still turn during wind-up, in rad/s (tracking). */
  tracking: number;
  heavy?: boolean;
  /** Can't be blocked or parried, only dodged. */
  unblockable?: boolean;
  /** Next move in a combo chain, if the button is pressed during recovery. */
  comboNext?: string;
}

const deg = (d: number) => (d * Math.PI) / 180;

/** The player's longsword (the one weapon of the Phase 1 slice). */
export const LONGSWORD_MOVES: Record<string, AttackMove> = {
  light1: { id: "light1", stamina: 14, windup: 0.16, active: 0.12, recovery: 0.32, damage: 1.0, poiseDamage: 18, shape: "arc", range: 2.6, arc: deg(110), lunge: 2.2, tracking: 8, comboNext: "light2" },
  light2: { id: "light2", stamina: 14, windup: 0.14, active: 0.12, recovery: 0.32, damage: 1.05, poiseDamage: 18, shape: "arc", range: 2.6, arc: deg(110), lunge: 2.2, tracking: 8, comboNext: "light3" },
  light3: { id: "light3", stamina: 18, windup: 0.22, active: 0.14, recovery: 0.48, damage: 1.25, poiseDamage: 26, shape: "arc", range: 2.8, arc: deg(70), lunge: 3.2, tracking: 6 },
  heavy: { id: "heavy", stamina: 30, windup: 0.48, active: 0.14, recovery: 0.55, damage: 1.75, poiseDamage: 55, shape: "arc", range: 2.9, arc: deg(60), lunge: 2.6, tracking: 5, heavy: true },
};

/** Hollow Thrall: shambling undead with a rusted blade. */
export const THRALL_MOVES: AttackMove[] = [
  { id: "slash", stamina: 0, windup: 0.75, active: 0.14, recovery: 0.8, damage: 1.0, poiseDamage: 20, shape: "arc", range: 2.3, arc: deg(100), lunge: 2.0, tracking: 3.2 },
  { id: "overhead", stamina: 0, windup: 1.1, active: 0.14, recovery: 1.0, damage: 1.5, poiseDamage: 35, shape: "arc", range: 2.5, arc: deg(50), lunge: 2.6, tracking: 2.4, heavy: true },
];

/** The Forgotten King, the slice's boss. Phase 2 unlocks the stomp and faster wind-ups. */
export const KING_MOVES: Record<string, AttackMove> = {
  sweep: { id: "sweep", stamina: 0, windup: 0.95, active: 0.2, recovery: 0.9, damage: 1.0, poiseDamage: 35, shape: "arc", range: 4.4, arc: deg(160), lunge: 1.5, tracking: 2.2 },
  overhead: { id: "overhead", stamina: 0, windup: 1.25, active: 0.16, recovery: 1.15, damage: 1.6, poiseDamage: 60, shape: "arc", range: 4.0, arc: deg(45), lunge: 2.5, tracking: 1.8, heavy: true },
  thrust: { id: "thrust", stamina: 0, windup: 0.85, active: 0.25, recovery: 1.0, damage: 1.15, poiseDamage: 40, shape: "arc", range: 3.4, arc: deg(35), lunge: 9.0, tracking: 2.8 },
  stomp: { id: "stomp", stamina: 0, windup: 1.35, active: 0.12, recovery: 1.2, damage: 1.2, poiseDamage: 70, shape: "circle", range: 5.0, arc: 0, lunge: 0, tracking: 0, unblockable: true, heavy: true },
};
