/** A primary key value as stored locally. */
export type Key = string | number;

/** A row the app writes to its local store. */
export type Row = Record<string, unknown>;

/** Opaque position in a server feed. The engine stores it and hands it back. */
export type Cursor = string;

/** The slice of data a user may hold, such as user + tenant + site. */
export type Scope = Record<string, string | number | boolean | null>;

/** App context passed to `start()` and merged by `setScope()`. */
export type Context = Record<string, unknown>;

/** Pull strategies available in 0.1. Tombstones and query arrive in 0.3. */
export type StrategyName = 'backfill' | 'delta';

/** Queue lanes, highest priority first (FR-1). 0.1 only fills `delta` and `backfill`. */
export type Lane = 'query' | 'push' | 'delta' | 'tombstones' | 'backfill';
export const LANES: readonly Lane[] = ['query', 'push', 'delta', 'tombstones', 'backfill'];

export type Status = 'idle' | 'syncing' | 'offline' | 'error';

export interface FetchPageArgs {
  strategy: StrategyName;
  cursor: Cursor | null;
  /** Page size; defaults to 100. */
  limit: number;
  scope: Scope;
  signal: AbortSignal;
}

export interface FetchPageResult<T> {
  items: T[];
  /** Cursor for the next request. `null` keeps the current one (delta) or ends the walk (backfill). */
  nextCursor: Cursor | null;
  hasMore: boolean;
  /**
   * First backfill page only: the newest position the server saw, used as the
   * delta strategy's starting cursor so edits made during backfill are not missed.
   */
  deltaSeed?: Cursor;
  /** Optional estimate of the collection's size, shown in progress. */
  total?: number;
}

export type FetchPage<T> = (args: FetchPageArgs) => Promise<FetchPageResult<T>>;

/** How the queue treats a failed job: retry with backoff, fail it, or pause until online. */
export type ErrorClass = 'retry' | 'fail' | 'offline';
export type ClassifyError = (err: unknown) => ErrorClass;
