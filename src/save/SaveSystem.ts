import type { InventoryData } from "../items/Inventory";
import type { Attributes } from "../entities/Progression";
import type { QuestData } from "../quests/QuestManager";

export const SAVE_VERSION = 2;

export interface SaveData {
  version: number;
  savedAt: number;
  playTime: number;
  player: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    hp: number;
    attributes: Attributes;
    aether: number;
    flasks: number;
    maxFlasks: number;
    inventory: InventoryData;
  };
  world: {
    /** The seed and depth the level was generated from. */
    seed: number;
    level: number;
    braziersLit: string[];
    lastSanctuary: string | null;
    kindled: string[];
    bossDefeated: boolean;
    lootTaken: string[];
    loreRead: string[];
    remnant: { x: number; y: number; z: number; amount: number } | null;
    deaths: number;
  };
  quests: QuestData;
}

/** Where saves go. The browser uses localStorage; tests use memory. */
export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export class MemoryStore implements KeyValueStore {
  readonly data = new Map<string, string>();
  get(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  set(key: string, value: string): void {
    this.data.set(key, value);
  }
  remove(key: string): void {
    this.data.delete(key);
  }
}

export class LocalStorageStore implements KeyValueStore {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  set(key: string, value: string): void {
    localStorage.setItem(key, value);
  }
  remove(key: string): void {
    try {
      localStorage.removeItem(key);
    } catch {
      /* storage unavailable */
    }
  }
}

/** FNV-1a hash, used to spot a save that was cut off or edited. */
export function checksum(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

interface Envelope {
  sum: string;
  body: string;
}

export type LoadResult = { ok: true; data: SaveData; fromBackup: boolean } | { ok: false; reason: "empty" | "corrupt" };

/**
 * Saves with a checksum and a backup copy. Every save first moves the last good save to the
 * backup key, so a save cut off half-way (a tab closed mid-write) can still be recovered.
 */
export class SaveSystem {
  constructor(
    private store: KeyValueStore,
    private slot = "mythos.slot1",
  ) {}

  private get primaryKey(): string {
    return this.slot;
  }
  private get backupKey(): string {
    return `${this.slot}.backup`;
  }

  save(data: SaveData): boolean {
    const body = JSON.stringify(data);
    const envelope: Envelope = { sum: checksum(body), body };
    try {
      const current = this.store.get(this.primaryKey);
      if (current && this.decode(current)) this.store.set(this.backupKey, current);
      this.store.set(this.primaryKey, JSON.stringify(envelope));
      return true;
    } catch (err) {
      console.error("[save] failed", err);
      return false;
    }
  }

  load(): LoadResult {
    const primary = this.store.get(this.primaryKey);
    const backup = this.store.get(this.backupKey);
    if (!primary && !backup) return { ok: false, reason: "empty" };
    const fromPrimary = primary ? this.decode(primary) : null;
    if (fromPrimary) return { ok: true, data: fromPrimary, fromBackup: false };
    const fromBackup = backup ? this.decode(backup) : null;
    if (fromBackup) return { ok: true, data: fromBackup, fromBackup: true };
    return { ok: false, reason: "corrupt" };
  }

  hasSave(): boolean {
    return this.load().ok;
  }

  clear(): void {
    this.store.remove(this.primaryKey);
    this.store.remove(this.backupKey);
  }

  private decode(raw: string): SaveData | null {
    try {
      const env = JSON.parse(raw) as Envelope;
      if (typeof env.body !== "string" || checksum(env.body) !== env.sum) return null;
      const data = JSON.parse(env.body) as SaveData;
      if (!isSaveData(data)) return null;
      return migrate(data);
    } catch {
      return null;
    }
  }
}

function isSaveData(d: unknown): d is SaveData {
  const s = d as SaveData;
  return (
    !!s &&
    typeof s.version === "number" &&
    !!s.player &&
    (typeof s.player.x === "number" || s.player.x === null) &&
    !!s.player.attributes &&
    !!s.player.inventory &&
    Array.isArray(s.player.inventory.stacks) &&
    !!s.world &&
    Array.isArray(s.world.kindled) &&
    !!s.quests &&
    Array.isArray(s.quests.quests)
  );
}

/** Upgrade older saves to the current version. */
function migrate(d: SaveData): SaveData | null {
  if (d.version > SAVE_VERSION) return null;
  if (d.version < 2) {
    // Version 1 had one fixed map. Its world can't be rebuilt from a seed, so the player
    // keeps their character and progress and starts at the sanctuary of a new world.
    const w = d.world as Partial<SaveData["world"]>;
    d.world = { ...d.world, seed: 20261226, level: 1, braziersLit: w.braziersLit ?? [], loreRead: [] };
    d.player = { ...d.player, x: Number.NaN, z: Number.NaN, maxFlasks: 3 };
    d.version = 2;
  }
  return d;
}
