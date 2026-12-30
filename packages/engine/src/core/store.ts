import type { Key, Row } from './types';

/** Name of the engine's own table in the app's database (decision 1). */
export const META_TABLE = '_sync_meta';

/**
 * A write transaction. Methods may be sync or async; callers always await them.
 * Everything done through one `WriteTx` commits together or not at all.
 */
export interface WriteTx {
  /** Insert or replace rows, matched on `keyColumn` (default `id`). */
  upsert(table: string, rows: Row[], keyColumn?: string): void | Promise<void>;
  delete(table: string, ids: Key[], keyColumn?: string): void | Promise<void>;
  getMeta(key: string): string | null | Promise<string | null>;
  /** `null` deletes the key. */
  setMeta(key: string, value: string | null): void | Promise<void>;
  /** Deletes every meta key that starts with `prefix`. */
  deleteMetaPrefix(prefix: string): void | Promise<void>;
  /** The raw driver transaction, for an app's own `save()` that needs more than upsert/delete. */
  readonly driver: unknown;
}

/**
 * The local store. It owns every write the engine makes, cursors included,
 * so a page and its cursor always commit together (FR-4).
 */
export interface Store {
  /** Creates the engine's `_sync_meta` table. Safe to call more than once. */
  migrate(): Promise<void>;
  /** Runs `fn` in one write transaction; rolls back if it throws. One at a time (FR-2). */
  transaction<T>(fn: (tx: WriteTx) => T | Promise<T>): Promise<T>;
  /** Reads a meta value outside a transaction. Never waits on the writer. */
  getMeta(key: string): Promise<string | null>;
}

/** Key-value storage for small, non-transactional bits (install id, last scope). Never cursors. */
export interface KV {
  get(key: string): string | null | Promise<string | null>;
  set(key: string, value: string): void | Promise<void>;
  delete(key: string): void | Promise<void>;
}
