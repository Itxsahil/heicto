import { KING_MOVES, type AttackMove } from "../combat/moves";
import type { EnemyDef } from "../entities/Enemy";

/**
 * The bosses, one per depth, cycling as you go deeper. All original designs.
 * Each one is data: stats, moves, when to use each move, special behaviours and how its arena looks.
 */

const deg = (d: number) => (d * Math.PI) / 180;

export interface MoveRule {
  move: AttackMove;
  minDist: number;
  maxDist: number;
  weight: number;
  /** Only from this phase on. */
  phase?: number;
  /** Extra weight when the player is behind the boss (punishes hugging its back). */
  behindWeight?: number;
}

export interface BossSpec {
  kind: "forgotten-king" | "blood-empress" | "eternal-wraith";
  def: EnemyDef;
  rig: string;
  title: string;
  /** Quest line for facing this boss. */
  objective: string;
  /** Intro banner subtitle. */
  epithet: string;
  /** Toast when the second phase begins. */
  phase2Line: string;
  rules: MoveRule[];
  /** Chains: after `from`, roll into `to` with this chance (in phase 2 unless `anyPhase`). */
  chains: { from: string; to: AttackMove; chance: number; anyPhase?: boolean }[];
  /** Chance per decision to raise a guard instead of attacking (when close). */
  guardChance: number;
  /** Distance the boss paces at when not attacking. */
  strafeRadius: number;
  phase2WindupScale: number;
  /** Vanish and reappear behind the player, then strike. */
  blink?: { move: AttackMove; cooldown: number; minDist: number };
  /** Leap back out of reach, then thrust forward. */
  backstep?: { chance: number; follow: AttackMove };
  /** On entering phase 2, call minions. */
  summon?: { count: number };
  arena: {
    /** Fog and sky tint for the whole depth. */
    fog: number;
    sunElevation: number;
    turbidity: number;
    /** Accent for banners, particles and the fog gate. */
    accent: number;
    banner: number;
    particles: "embers" | "petals" | "wisps";
  };
}

export const EMPRESS_MOVES: Record<string, AttackMove> = {
  flurry1: { id: "flurry1", stamina: 0, windup: 0.5, active: 0.1, recovery: 0.32, damage: 0.6, poiseDamage: 18, shape: "arc", range: 2.9, arc: deg(75), lunge: 3.5, tracking: 4.5 },
  flurry2: { id: "flurry2", stamina: 0, windup: 0.32, active: 0.1, recovery: 0.32, damage: 0.6, poiseDamage: 18, shape: "arc", range: 2.9, arc: deg(75), lunge: 3.5, tracking: 4 },
  flurry3: { id: "flurry3", stamina: 0, windup: 0.42, active: 0.12, recovery: 0.9, damage: 0.9, poiseDamage: 30, shape: "arc", range: 3.1, arc: deg(45), lunge: 4.5, tracking: 3 },
  dash: { id: "dash", stamina: 0, windup: 0.6, active: 0.28, recovery: 1.0, damage: 1.1, poiseDamage: 40, shape: "arc", range: 2.7, arc: deg(40), lunge: 13, tracking: 3.2 },
  spin: { id: "spin", stamina: 0, windup: 0.75, active: 0.25, recovery: 0.9, damage: 0.95, poiseDamage: 35, shape: "circle", range: 3.3, arc: 0, lunge: 0, tracking: 0 },
  nova: { id: "nova", stamina: 0, windup: 1.25, active: 0.15, recovery: 1.2, damage: 1.4, poiseDamage: 60, shape: "circle", range: 6.0, arc: 0, lunge: 0, tracking: 0, unblockable: true, heavy: true },
};

export const WRAITH_MOVES: Record<string, AttackMove> = {
  reap: { id: "reap", stamina: 0, windup: 1.0, active: 0.22, recovery: 1.0, damage: 1.1, poiseDamage: 40, shape: "arc", range: 4.3, arc: deg(200), lunge: 1.5, tracking: 2 },
  rise: { id: "rise", stamina: 0, windup: 1.15, active: 0.16, recovery: 1.1, damage: 1.5, poiseDamage: 60, shape: "arc", range: 3.9, arc: deg(50), lunge: 2.5, tracking: 1.8, heavy: true },
  blinkStrike: { id: "blinkStrike", stamina: 0, windup: 0.7, active: 0.2, recovery: 1.1, damage: 1.2, poiseDamage: 45, shape: "arc", range: 3.6, arc: deg(120), lunge: 2, tracking: 3 },
  soulburst: { id: "soulburst", stamina: 0, windup: 1.35, active: 0.15, recovery: 1.3, damage: 1.3, poiseDamage: 60, shape: "circle", range: 4.8, arc: 0, lunge: 0, tracking: 0, unblockable: true, heavy: true },
};

export const BOSSES: Record<BossSpec["kind"], BossSpec> = {
  "forgotten-king": {
    kind: "forgotten-king",
    def: {
      kind: "forgotten-king",
      name: "The Forgotten King",
      maxHp: 2200,
      maxPoise: 180,
      staggerDuration: 1.4,
      damage: 62,
      walkSpeed: 2.3,
      runSpeed: 3.2,
      // Only his body blocks you, not his sword.
      radius: 0.72,
      height: 3.4,
      aggroRange: 0,
      aether: 2500,
      drops: [{ id: "crown-shard", count: 1, chance: 1 }],
      boss: true,
    },
    rig: "forgotten-king",
    title: "The Forgotten King",
    epithet: "Keeper of a vow nobody remembers",
    phase2Line: "The King's fury burns brighter.",
    objective: "Face what waits in the Sunken Courtyard",
    rules: [
      { move: KING_MOVES.thrust, minDist: 6, maxDist: 12, weight: 3 },
      { move: KING_MOVES.sweep, minDist: 0, maxDist: 4.6, weight: 3 },
      { move: KING_MOVES.overhead, minDist: 0, maxDist: 4.6, weight: 2 },
      { move: KING_MOVES.stomp, minDist: 0, maxDist: 3.8, weight: 2.5, phase: 2, behindWeight: 8 },
    ],
    chains: [{ from: "sweep", to: KING_MOVES.overhead, chance: 0.5 }],
    guardChance: 0.12,
    strafeRadius: 3.4,
    phase2WindupScale: 0.8,
    arena: { fog: 0x8c8fa0, sunElevation: 8, turbidity: 8, accent: 0xffb070, banner: 0x5a1414, particles: "embers" },
  },
  "blood-empress": {
    kind: "blood-empress",
    def: {
      kind: "blood-empress",
      name: "The Blood Empress",
      maxHp: 1800,
      maxPoise: 110,
      staggerDuration: 1.1,
      damage: 54,
      walkSpeed: 3.0,
      runSpeed: 5.2,
      radius: 0.5,
      height: 2.1,
      aggroRange: 0,
      aether: 3200,
      drops: [{ id: "crown-shard", count: 1, chance: 1 }],
      boss: true,
    },
    rig: "blood-empress",
    title: "The Blood Empress",
    epithet: "She duelled the gods and kept their crowns",
    phase2Line: "The Empress lets her blood run. She is faster now.",
    objective: "Defeat the Blood Empress in the courtyard",
    rules: [
      { move: EMPRESS_MOVES.dash, minDist: 5, maxDist: 13, weight: 3 },
      { move: EMPRESS_MOVES.flurry1, minDist: 0, maxDist: 3.6, weight: 4 },
      { move: EMPRESS_MOVES.spin, minDist: 0, maxDist: 2.8, weight: 2, behindWeight: 5 },
      { move: EMPRESS_MOVES.nova, minDist: 0, maxDist: 5, weight: 1.6, phase: 2 },
    ],
    chains: [
      { from: "flurry1", to: EMPRESS_MOVES.flurry2, chance: 0.85, anyPhase: true },
      { from: "flurry2", to: EMPRESS_MOVES.flurry3, chance: 0.7, anyPhase: true },
      { from: "dash", to: EMPRESS_MOVES.spin, chance: 0.5 },
    ],
    guardChance: 0,
    strafeRadius: 3.6,
    phase2WindupScale: 0.85,
    backstep: { chance: 0.22, follow: EMPRESS_MOVES.dash },
    arena: { fog: 0x9a7a7a, sunElevation: 3, turbidity: 12, accent: 0xff4a4a, banner: 0x7a0e14, particles: "petals" },
  },
  "eternal-wraith": {
    kind: "eternal-wraith",
    def: {
      kind: "eternal-wraith",
      name: "The Eternal Wraith",
      maxHp: 2100,
      maxPoise: 150,
      staggerDuration: 1.2,
      damage: 58,
      walkSpeed: 2.2,
      runSpeed: 3.0,
      radius: 0.62,
      height: 3.1,
      aggroRange: 0,
      aether: 3800,
      drops: [{ id: "crown-shard", count: 1, chance: 1 }],
      boss: true,
    },
    rig: "eternal-wraith",
    title: "The Eternal Wraith",
    epithet: "What was left when the last priest stopped praying",
    phase2Line: "The Wraith tears loose from the dark. Watch where it reappears.",
    objective: "Banish the Eternal Wraith from the courtyard",
    rules: [
      { move: WRAITH_MOVES.reap, minDist: 0, maxDist: 4.8, weight: 3 },
      { move: WRAITH_MOVES.rise, minDist: 0, maxDist: 4.4, weight: 2 },
      { move: WRAITH_MOVES.soulburst, minDist: 0, maxDist: 4, weight: 2, phase: 2, behindWeight: 6 },
    ],
    chains: [{ from: "reap", to: WRAITH_MOVES.rise, chance: 0.45 }],
    guardChance: 0,
    strafeRadius: 4,
    phase2WindupScale: 0.85,
    blink: { move: WRAITH_MOVES.blinkStrike, cooldown: 7, minDist: 6 },
    summon: { count: 2 },
    arena: { fog: 0x6c7a94, sunElevation: -4, turbidity: 3, accent: 0x7ad8ff, banner: 0x1a2a40, particles: "wisps" },
  },
};

export const BOSS_ORDER: BossSpec["kind"][] = ["forgotten-king", "blood-empress", "eternal-wraith"];

/** The boss that guards a given depth. */
export function bossForLevel(level: number): BossSpec {
  return BOSSES[BOSS_ORDER[(level - 1) % BOSS_ORDER.length]];
}
