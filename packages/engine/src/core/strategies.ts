import type { AnyCollection } from './collection';
import { cursorStore, type CursorKey, type CursorState } from './cursors';
import { ContractError } from './errors';
import { writePage, type PageResult } from './pipeline';
import type { JobContext, JobSpec } from './queue';
import type { Store } from './store';
import type { Context, FetchPageResult, Lane, Scope, StrategyName } from './types';

/** What a strategy job needs from the engine. */
export interface StrategyRuntime {
  store: Store;
  /** Current context, read fresh for every page. */
  ctx(): Context;
  /** Changes whenever this collection's scope changes or the engine stops. */
  generation(collection: string): number;
  onPage(info: {
    collection: AnyCollection;
    strategy: StrategyName;
    result: PageResult;
    page: FetchPageResult<unknown>;
  }): void;
}

export function jobKey(collection: string, strategy: StrategyName, scopeHash: string): string {
  return `${collection}|${strategy}|${scopeHash}`;
}

const LANE: Record<StrategyName, Lane> = { delta: 'delta', backfill: 'backfill' };

function checkPage(name: string, page: unknown): FetchPageResult<unknown> {
  const p = page as Partial<FetchPageResult<unknown>> | null;
  if (!p || typeof p !== 'object' || !Array.isArray(p.items) || typeof p.hasMore !== 'boolean') {
    throw new ContractError(`${name}: fetchPage must resolve to { items: [], nextCursor, hasMore: boolean }`);
  }
  if (p.nextCursor !== null && p.nextCursor !== undefined && typeof p.nextCursor !== 'string') {
    throw new ContractError(`${name}: nextCursor must be a string or null`);
  }
  if (p.deltaSeed !== undefined && typeof p.deltaSeed !== 'string') {
    throw new ContractError(`${name}: deltaSeed must be a string when given`);
  }
  return { ...p, nextCursor: p.nextCursor ?? null } as FetchPageResult<unknown>;
}

/**
 * One page per run. Backfill pages until `hasMore` is false, then marks itself done.
 * Delta pages from its cursor, which the first backfill page seeds.
 */
export function strategyJob(
  rt: StrategyRuntime,
  collection: AnyCollection,
  strategy: StrategyName,
  scope: Scope,
  scopeHash: string,
): JobSpec {
  const key: CursorKey = { collection: collection.name, strategy, scopeHash };
  const deltaKey: CursorKey = { collection: collection.name, strategy: 'delta', scopeHash };
  const generation = rt.generation(collection.name);
  const label = `${collection.name}/${strategy}`;

  return {
    lane: LANE[strategy],
    key: jobKey(collection.name, strategy, scopeHash),
    async run(job: JobContext) {
      const isCurrent = () => !job.signal.aborted && rt.generation(collection.name) === generation;
      const state: CursorState | null = await cursorStore.read(rt.store, key);

      if (strategy === 'backfill' && state?.done) return 'done';
      if (strategy === 'delta' && state === null && collection.has('backfill')) {
        // The first backfill page seeds delta (decision 2). Until then a delta
        // from null would be a full oldest-first pull racing the backfill.
        const backfill = await cursorStore.read(rt.store, { ...key, strategy: 'backfill' });
        if (backfill === null) return 'done';
      }

      const cursor = state?.cursor ?? null;
      const ctx = rt.ctx();
      const page = checkPage(
        label,
        await job.network(() =>
          collection.fetchPage({ strategy, cursor, limit: collection.pageSize, scope, signal: job.signal }),
        ),
      );

      let next: CursorState;
      if (strategy === 'backfill') {
        if (page.hasMore && (page.nextCursor === null || page.nextCursor === cursor)) {
          throw new ContractError(`${label}: hasMore is true but nextCursor did not advance`);
        }
        next = page.hasMore ? { cursor: page.nextCursor } : { cursor: page.nextCursor ?? cursor, done: true };
      } else {
        if (page.hasMore && (page.nextCursor === null || page.nextCursor === cursor)) {
          throw new ContractError(`${label}: hasMore is true but nextCursor did not advance`);
        }
        next = { cursor: page.nextCursor ?? cursor };
      }

      const seed =
        strategy === 'backfill' && state === null && page.deltaSeed !== undefined && collection.has('delta')
          ? { key: deltaKey, cursor: page.deltaSeed }
          : undefined;

      const result = await job.write(() =>
        writePage(rt.store, {
          collection,
          ctx,
          items: page.items,
          cursorKey: key,
          expected: state,
          next,
          ...(seed ? { seed } : {}),
          isCurrent,
        }),
      );
      if (!result.applied) return 'more'; // cursor moved under us: refetch from the new position
      rt.onPage({ collection, strategy, result, page });
      return page.hasMore ? 'more' : 'done';
    },
  };
}
