/** Character attributes and levelling. Phase 1 has three attributes; the rest arrive in Phase 2. */

export type Attribute = "vitality" | "endurance" | "strength";

export const ATTRIBUTES: { id: Attribute; name: string; effect: string }[] = [
  { id: "vitality", name: "Vitality", effect: "Raises maximum health." },
  { id: "endurance", name: "Endurance", effect: "Raises maximum stamina." },
  { id: "strength", name: "Strength", effect: "Raises weapon damage." },
];

export interface Attributes {
  vitality: number;
  endurance: number;
  strength: number;
}

export const STARTING_ATTRIBUTES: Attributes = { vitality: 10, endurance: 10, strength: 10 };

export function levelOf(a: Attributes): number {
  return 1 + (a.vitality - 10) + (a.endurance - 10) + (a.strength - 10);
}

/** Aether needed to go from `level` to `level + 1`. */
export function levelUpCost(level: number): number {
  return Math.round(120 * Math.pow(1.13, level - 1));
}

export function maxHpFor(a: Attributes): number {
  // Big early gains, smaller later ones, so every level matters but stacking one stat tapers off.
  return Math.round(260 + (a.vitality - 10) * 22 - Math.max(0, a.vitality - 25) * 10);
}

export function maxStaminaFor(a: Attributes): number {
  return Math.round(90 + (a.endurance - 10) * 4);
}

export function damageScaleFor(a: Attributes): number {
  return 1 + (a.strength - 10) * 0.045;
}
