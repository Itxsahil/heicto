import { type AnyCollection } from './collection';
import { cursorStore } from './cursors';
import type { AppStateSource, Logger, NetworkStatus } from './environment';
import { ConfigError, defaultClassifyError } from './errors';
import { createJobQueue, type JobEvent } from './queue';
import type { Store } from './store';
import { jobKey, strategyJob, type StrategyRuntime } from './strategies';
import type { ClassifyError, Context, Key, Status, StrategyName } from './types';
import type { BackoffOptions } from '../util/backoff';
import { Emitter } from '../util/emitter';

export interface EngineEvents {
  /** Fires once per committed page, never inside the transaction (FR-30). */
  change: { collection: string; saved: Key[]; removed: Key[]; source: StrategyName };
  /** Per-collection and overall status (FR-31). `collection` is absent for the overall status. */
  status: { collection?: string; status: Status; error?: unknown };
  /** FR-16. */
  progress: Progress & { collection: string };
  /** Job lifecycle hooks for metrics. */
  job: JobEvent;
}

export interface Progress {
  /** Items saved or removed since the engine started. */
  synced: number;
  /** Estimate from the server, when it sends one. */
  total?: number;
  lastSuccessAt?: number;
  lastError?: unknown;
  /** Backfill reached the oldest page (for collections with backfill). */
  backfillDone?: boolean;
}

export interface SyncEngineOptions {
  store: Store;
  collections: AnyCollection[];
  network?: NetworkStatus;
  appState?: AppStateSource;
  logger?: Logger;
  classifyError?: ClassifyError;
  /** FR-7. Default 2. */
  networkConcurrency?: number;
  /** FR-7. Default 0. */
  pageThrottleMs?: number;
  backoff?: BackoffOptions;
  /** Give up a page after this many attempts. Default: keep retrying. */
  maxAttempts?: number;
}

export interface SyncEngine {
  /** Migrates the store, subscribes to triggers and queues the first pulls. Resolves once they are queued. */
  start(ctx?: Context): Promise<void>;
  /** Cancels all jobs and waits for running ones to stop. `clear` drops cursors and calls each collection's `clear`. */
  stop(opts?: { clear?: boolean }): Promise<void>;
  /** Merges `patch` into the context. Collections whose scope changed are cancelled and reset (FR-11). */
  setScope(patch: Context): Promise<void>;
  /** Pull-to-refresh: queues delta (and unfinished backfill) and resolves when those jobs settle (FR-29). */
  sync(collection?: string): Promise<void>;
  on<K extends keyof EngineEvents>(name: K, handler: (e: EngineEvents[K]) => void): () => void;
  getStatus(collection?: string): Status;
  getProgress(collection: string): Progress;
  /** Resolves when no job is queued, running or waiting to retry. For tests and splash screens. */
  idle(): Promise<void>;
  readonly running: boolean;
}

export function createSyncEngine(options: SyncEngineOptions): SyncEngine {
  const { store, logger } = options;
  if (!store) throw new ConfigError('createSyncEngine: store is required');
  const collections = new Map<string, AnyCollection>();
  for (const c of options.collections ?? []) {
    if (collections.has(c.name)) throw new ConfigError(`createSyncEngine: duplicate collection "${c.name}"`);
    collections.set(c.name, c);
  }
  if (collections.size === 0) throw new ConfigError('createSyncEngine: at least one collection is required');

  const emitter = new Emitter<EngineEvents>((err) => logger?.error?.('event handler threw', { error: String(err) }));
  const userClassify = options.classifyError ?? defaultClassifyError;
  let online = true;
  let running = false;
  let ctx: Context = {};
  const generations = new Map<string, number>();
  const progress = new Map<string, Progress>();
  const errors = new Map<string, unknown>();
  const lastStatus = new Map<string | undefined, Status>();
  let unsubscribers: Array<() => void> = [];

  const queue = createJobQueue({
    networkConcurrency: options.networkConcurrency ?? 2,
    pageThrottleMs: options.pageThrottleMs ?? 0,
    ...(options.backoff ? { backoff: options.backoff } : {}),
    ...(options.maxAttempts !== undefined ? { maxAttempts: options.maxAttempts } : {}),
    // A retryable error while we know we're offline pauses instead of burning retries.
    classifyError: (err) => {
      const c = userClassify(err);
      return c === 'retry' && !online ? 'offline' : c;
    },
    onOffline: () => setOnline(false),
    onEvent: (e) => {
      const name = e.key.split('|')[0]!;
      if (e.phase === 'fail') {
        errors.set(name, e.error);
        const p = getProgress(name);
        progress.set(name, { ...p, lastError: e.error });
        emitter.emit('progress', { collection: name, ...progress.get(name)! });
        logger?.warn?.('sync job failed', { key: e.key, attempt: e.attempt, error: errorText(e.error) });
      } else if (e.phase === 'retry') {
        logger?.info?.('sync job retrying', { key: e.key, attempt: e.attempt, delayMs: e.delayMs });
      }
      emitter.emit('job', e);
      queueMicrotask(refreshStatus);
    },
  });

  function errorText(err: unknown): string {
    return err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  }

  const gen = (name: string) => generations.get(name) ?? 0;

  function getProgress(name: string): Progress {
    return progress.get(name) ?? { synced: 0 };
  }

  const runtime: StrategyRuntime = {
    store,
    ctx: () => ctx,
    generation: gen,
    onPage({ collection, strategy, result, page }) {
      const name = collection.name;
      errors.delete(name);
      const prev = getProgress(name);
      const next: Progress = {
        ...prev,
        synced: prev.synced + result.saved.length + result.removed.length,
        lastSuccessAt: Date.now(),
      };
      delete next.lastError;
      if (page.total !== undefined) next.total = page.total;
      if (strategy === 'backfill' && !page.hasMore) next.backfillDone = true;
      progress.set(name, next);
      if (result.saved.length || result.removed.length) {
        emitter.emit('change', { collection: name, saved: result.saved, removed: result.removed, source: strategy });
      }
      emitter.emit('progress', { collection: name, ...next });
      // Catch edits made while backfill walked older pages.
      if (strategy === 'backfill' && !page.hasMore && collection.has('delta')) enqueue(collection, ['delta']);
    },
  };

  function enqueue(collection: AnyCollection, strategies: readonly StrategyName[] = collection.strategies): string[] {
    if (!running) return [];
    const scope = collection.scopeFor(ctx);
    const hash = collection.scopeHash(ctx);
    const keys: string[] = [];
    for (const s of strategies) {
      if (!collection.has(s)) continue;
      queue.enqueue(strategyJob(runtime, collection, s, scope, hash));
      keys.push(jobKey(collection.name, s, hash));
    }
    queueMicrotask(refreshStatus);
    return keys;
  }

  function computeStatus(name?: string): Status {
    if (!online) return 'offline';
    const keys = queue.keys();
    if (name !== undefined) {
      if (keys.some((k) => k.startsWith(`${name}|`))) return 'syncing';
      return errors.has(name) ? 'error' : 'idle';
    }
    if (keys.length) return 'syncing';
    return errors.size ? 'error' : 'idle';
  }

  function refreshStatus() {
    for (const name of [...collections.keys(), undefined]) {
      const s = computeStatus(name);
      if (lastStatus.get(name) !== s) {
        lastStatus.set(name, s);
        const payload: EngineEvents['status'] = { status: s };
        if (name !== undefined) payload.collection = name;
        if (s === 'error') payload.error = name !== undefined ? errors.get(name) : [...errors.values()][0];
        emitter.emit('status', payload);
      }
    }
  }

  function setOnline(value: boolean) {
    if (online === value) {
      if (!value) queue.pause();
      return;
    }
    online = value;
    if (value) {
      queue.resume();
      // FR-28: network return queues one delta per collection.
      for (const c of collections.values()) enqueue(c, ['delta']);
      logger?.info?.('network back, resuming sync');
    } else {
      queue.pause();
      logger?.info?.('offline, sync paused');
    }
    refreshStatus();
  }

  const engine: SyncEngine = {
    get running() {
      return running;
    },

    async start(startCtx = {}) {
      if (running) return;
      await store.migrate();
      ctx = { ...startCtx };
      running = true;
      progress.clear();
      errors.clear();
      if (options.network) {
        unsubscribers.push(options.network.subscribe((v) => setOnline(v)));
        online = await options.network.isOnline();
        if (online) queue.resume();
        else queue.pause();
      } else {
        online = true;
        queue.resume();
      }
      if (options.appState) {
        unsubscribers.push(
          options.appState.subscribe((state) => {
            // FR-28: app foreground queues one delta per collection.
            if (state === 'active' && running) for (const c of collections.values()) enqueue(c, ['delta']);
          }),
        );
      }
      for (const c of collections.values()) enqueue(c);
      refreshStatus();
    },

    async stop({ clear = false } = {}) {
      const wasRunning = running;
      running = false;
      unsubscribers.forEach((u) => u());
      unsubscribers = [];
      for (const name of collections.keys()) generations.set(name, gen(name) + 1);
      queue.cancel();
      await queue.drain();
      if (clear) {
        await store.migrate();
        await store.transaction(async (tx) => {
          for (const c of collections.values()) {
            await cursorStore.clear(tx, c.name);
            if (c.clear) await c.clear(tx, ctx);
          }
        });
        progress.clear();
        errors.clear();
      }
      if (wasRunning) refreshStatus();
    },

    async setScope(patch) {
      const before = new Map([...collections.values()].map((c) => [c.name, c.scopeHash(ctx)]));
      const nextCtx = { ...ctx, ...patch };
      const changed = [...collections.values()].filter((c) => c.scopeHash(nextCtx) !== before.get(c.name));
      ctx = nextCtx;
      if (changed.length === 0) return;
      const stale: string[] = [];
      for (const c of changed) {
        generations.set(c.name, gen(c.name) + 1);
        const prefix = `${c.name}|`;
        stale.push(...queue.keys().filter((k) => k.startsWith(prefix)));
        queue.cancel((k) => k.startsWith(prefix));
        progress.delete(c.name);
        errors.delete(c.name);
      }
      if (running) {
        // Wait only for this collection's cancelled jobs; other collections keep going.
        await Promise.all(stale.map((k) => queue.settled(k)));
        await store.transaction(async (tx) => {
          for (const c of changed) {
            await cursorStore.clear(tx, c.name);
            if (c.clear) await c.clear(tx, ctx);
          }
        });
        for (const c of changed) enqueue(c);
      }
      refreshStatus();
    },

    async sync(name) {
      const targets = name === undefined ? [...collections.values()] : [collections.get(name)];
      if (targets[0] === undefined) throw new ConfigError(`sync: unknown collection "${name}"`);
      const keys = targets.flatMap((c) => enqueue(c!));
      await Promise.all(keys.map((k) => queue.settled(k)));
    },

    on(name, handler) {
      return emitter.on(name, handler);
    },

    getStatus(name) {
      if (name !== undefined && !collections.has(name)) throw new ConfigError(`getStatus: unknown collection "${name}"`);
      return computeStatus(name);
    },

    getProgress(name) {
      if (!collections.has(name)) throw new ConfigError(`getProgress: unknown collection "${name}"`);
      return { ...getProgress(name) };
    },

    idle() {
      return queue.idle();
    },
  };
  return engine;
}
