import { ConfigError } from './errors';
import type { WriteTx } from './store';
import type { Context, FetchPage, Key, Row, Scope, StrategyName } from './types';
import { canonicalJson, hashString } from '../util/hash';

export interface CollectionConfig<TItem, TRow = Row> {
  /** Unique name: letters, digits, `_`, `-`, `.`. */
  name: string;
  /** Field holding the item's id, or a function that returns it. */
  key: (keyof TItem & string) | ((item: TItem) => Key);
  /** The slice this collection syncs for the current context. Defaults to one shared scope. */
  scope?: (ctx: Context) => Scope;
  /** Pull strategies, in 0.1 `backfill` and/or `delta`. */
  strategies: readonly StrategyName[];
  fetchPage: FetchPage<TItem>;
  /** Access rule. Items that fail it are removed locally (FR-10). Default: accept all. */
  accept?: (item: TItem, ctx: Context) => boolean;
  /** Turns an API item into a local row. Default: the item itself. */
  transform?: (item: TItem, ctx: Context) => TRow;
  /** Writes accepted rows inside the engine's transaction. */
  save: (tx: WriteTx, rows: TRow[], ctx: Context) => void | Promise<void>;
  /** Deletes rows by id inside the engine's transaction. */
  remove: (tx: WriteTx, ids: Key[], ctx: Context) => void | Promise<void>;
  /** Drops all local data for this collection (on `stop({ clear: true })` and scope change). Optional. */
  clear?: (tx: WriteTx, ctx: Context) => void | Promise<void>;
  /** Items per page. Default 100. */
  pageSize?: number;
}

export interface Collection<TItem = unknown, TRow = Row> extends Readonly<CollectionConfig<TItem, TRow>> {
  readonly pageSize: number;
  getKey(item: TItem): Key;
  scopeFor(ctx: Context): Scope;
  scopeHash(ctx: Context): string;
  has(strategy: StrategyName): boolean;
}

/** Any collection, whatever its item type. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyCollection = Collection<any, any>;

const NAME = /^[A-Za-z0-9_.-]+$/;
const STRATEGIES: readonly StrategyName[] = ['backfill', 'delta'];

/** Stable hash of a scope: the same scope always gives the same hash, whatever its key order. */
export function hashScope(scope: Scope): string {
  return hashString(canonicalJson(scope));
}

export function defineCollection<TItem, TRow = Row>(config: CollectionConfig<TItem, TRow>): Collection<TItem, TRow> {
  const where = `defineCollection(${JSON.stringify(config?.name ?? '?')})`;
  const fail = (msg: string): never => {
    throw new ConfigError(`${where}: ${msg}`);
  };
  if (!config || typeof config !== 'object') throw new ConfigError('defineCollection: config object is required');
  if (typeof config.name !== 'string' || !NAME.test(config.name)) {
    fail('name must be a non-empty string of letters, digits, "_", "-" or "."');
  }
  if (typeof config.key !== 'string' && typeof config.key !== 'function') fail('key must be a field name or a function');
  if (typeof config.key === 'string' && config.key.length === 0) fail('key must not be empty');
  if (!Array.isArray(config.strategies) || config.strategies.length === 0) {
    fail('strategies must list at least one of "backfill", "delta"');
  }
  for (const s of config.strategies) {
    if (!STRATEGIES.includes(s)) fail(`unknown strategy "${String(s)}" (0.1 supports "backfill" and "delta")`);
  }
  if (new Set(config.strategies).size !== config.strategies.length) fail('strategies must not repeat');
  for (const fn of ['fetchPage', 'save', 'remove'] as const) {
    if (typeof config[fn] !== 'function') fail(`${fn} must be a function`);
  }
  for (const fn of ['scope', 'accept', 'transform', 'clear'] as const) {
    if (config[fn] !== undefined && typeof config[fn] !== 'function') fail(`${fn} must be a function when given`);
  }
  const pageSize = config.pageSize ?? 100;
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 10_000) fail('pageSize must be an integer from 1 to 10000');

  const keyOf = config.key;
  const getKey =
    typeof keyOf === 'function'
      ? keyOf
      : (item: TItem): Key => (item as Record<string, unknown>)[keyOf] as Key;

  const collection: Collection<TItem, TRow> = {
    ...config,
    strategies: [...config.strategies],
    pageSize,
    getKey(item) {
      const k = getKey(item);
      if (typeof k !== 'string' && typeof k !== 'number') {
        throw new ConfigError(`${where}: item has no usable key`);
      }
      return k;
    },
    scopeFor(ctx) {
      return config.scope ? config.scope(ctx) : {};
    },
    scopeHash(ctx) {
      return hashScope(collection.scopeFor(ctx));
    },
    has(strategy) {
      return collection.strategies.includes(strategy);
    },
  };
  return Object.freeze(collection);
}
