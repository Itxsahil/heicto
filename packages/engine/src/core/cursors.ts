import { ConfigError } from './errors';
import type { WriteTx, Store } from './store';
import type { Cursor, StrategyName } from './types';

export interface CursorKey {
  collection: string;
  strategy: StrategyName;
  scopeHash: string;
}

export interface CursorState {
  cursor: Cursor | null;
  /** Backfill only: the walk reached the oldest page. */
  done?: boolean;
}

const PREFIX = 'cursor:';

export function cursorMetaKey(key: CursorKey): string {
  return `${PREFIX}${key.collection}:${key.strategy}:${key.scopeHash}`;
}

function parse(raw: string | null): CursorState | null {
  if (raw === null) return null;
  try {
    const v = JSON.parse(raw) as { c?: unknown; d?: unknown };
    return {
      cursor: typeof v.c === 'string' ? v.c : null,
      ...(v.d === true ? { done: true } : {}),
    };
  } catch {
    // A corrupt cursor is treated as missing: re-pulling is safe, skipping is not.
    return null;
  }
}

function serialise(state: CursorState): string {
  return JSON.stringify(state.done ? { c: state.cursor, d: true } : { c: state.cursor });
}

/** Reads and writes cursors through the store's meta table, keyed by collection, strategy and scope. */
export const cursorStore = {
  async get(tx: WriteTx, key: CursorKey): Promise<CursorState | null> {
    return parse(await tx.getMeta(cursorMetaKey(key)));
  },
  /** Reads without a transaction (never waits on the writer). */
  async read(store: Store, key: CursorKey): Promise<CursorState | null> {
    return parse(await store.getMeta(cursorMetaKey(key)));
  },
  async set(tx: WriteTx, key: CursorKey, state: CursorState): Promise<void> {
    await tx.setMeta(cursorMetaKey(key), serialise(state));
  },
  /** Removes every cursor of one collection, in every scope and strategy. */
  async clear(tx: WriteTx, collection: string): Promise<void> {
    if (collection.includes(':')) throw new ConfigError(`Invalid collection name "${collection}"`);
    await tx.deleteMetaPrefix(`${PREFIX}${collection}:`);
  },
};
