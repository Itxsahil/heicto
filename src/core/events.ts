import type { Vector3 } from "three";
import type { Actor } from "../entities/Actor";
import type { Enemy } from "../entities/Enemy";

/** Every gameplay event and its payload. Audio, UI, quests and saves listen to these. */
export interface GameEvents {
  swing: { actor: Actor; heavy: boolean };
  telegraph: { actor: Actor; kind: "light" | "heavy" | "area" };
  hit: { attacker: Actor; target: Actor; damage: number; critical: boolean; position: Vector3 };
  blocked: { attacker: Actor; target: Actor; guardBroken: boolean };
  parried: { attacker: Actor; parrier: Actor };
  evaded: { attacker: Actor; target: Actor };
  staggered: { actor: Actor };
  footstep: { actor: Actor; running: boolean };
  dodge: { actor: Actor };
  enemyAlert: { enemy: Enemy };
  enemyKilled: { enemy: Enemy; kind: string };
  playerDied: { position: Vector3; aetherLost: number };
  playerRespawned: Record<string, never>;
  bossEncounterStarted: { boss: Enemy };
  bossPhaseChanged: { boss: Enemy; phase: number };
  bossDefeated: { boss: Enemy; kind: string };
  bossReset: { boss: Enemy };
  bossSummon: { boss: Enemy; count: number };
  bossBlink: { boss: Enemy; phase: "vanish" | "appear" };
  rested: { sanctuaryId: string; firstTime: boolean };
  itemGained: { itemId: string; count: number };
  aetherGained: { amount: number };
  remnantRecovered: { amount: number };
  flaskUsed: Record<string, never>;
  loreRead: { id: string };
  lootFound: { id: string };
  brazierLit: { id: string };
  lifeMoteDropped: { x: number; y: number; z: number };
  lifeMoteCollected: { amount: number };
  healed: { amount: number; source: "flask" | "mote" | "rally" | "brazier" | "spring" | "streak" | "shard" };
  streak: { count: number };
  levelComplete: { level: number };
  playerHurt: { damage: number };
  questUpdated: { questId: string; objectiveId: string };
  questCompleted: { questId: string };
  levelUp: { level: number; attribute: string };
  toast: { text: string };
  saved: { reason: string };
}

type Handler<T> = (payload: T) => void;

export class EventBus {
  private handlers = new Map<keyof GameEvents, Set<Handler<never>>>();

  on<K extends keyof GameEvents>(type: K, handler: Handler<GameEvents[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(handler as Handler<never>);
    return () => set?.delete(handler as Handler<never>);
  }

  emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void {
    const set = this.handlers.get(type);
    if (!set) return;
    for (const h of [...set]) {
      try {
        (h as Handler<GameEvents[K]>)(payload);
      } catch (err) {
        // One broken listener (say, audio) must never stop the game loop.
        console.error(`[events] handler for "${String(type)}" failed`, err);
      }
    }
  }

  clear(): void {
    this.handlers.clear();
  }
}
