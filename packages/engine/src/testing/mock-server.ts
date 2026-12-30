import { AbortError } from '../core/errors';
import type { FetchPage, FetchPageArgs, FetchPageResult, Scope } from '../core/types';
import { HttpError, MockNetworkError } from './errors';

export interface MockItem {
  id: string;
  /** Change marker: a server sequence number, bumped on every change (contract rule 2). */
  marker: number;
  [field: string]: unknown;
}

export type Fault =
  | { kind: 'status'; status: number; retryAfter?: number }
  | { kind: 'network' }
  | { kind: 'timeout' }
  | { kind: 'delay'; ms: number }
  /** Never answers; only an abort ends it. */
  | { kind: 'hang' };

export interface RequestLogEntry {
  n: number;
  strategy: FetchPageArgs['strategy'];
  cursor: string | null;
  limit: number;
  scope: Scope;
  startedAt: number;
  endedAt?: number;
  outcome?: 'ok' | 'error' | 'aborted';
  returned?: number;
}

export interface MockServerOptions {
  /** Starting items without markers; markers are assigned in order. */
  items?: Array<Omit<MockItem, 'marker'> & { marker?: number }>;
  /** Only items this returns true for are served (scope filter). */
  visible?: (item: MockItem, scope: Scope) => boolean;
  /** Base latency per request in ms. Default 0. */
  latencyMs?: number;
}

interface Pos {
  m: number;
  id: string;
}
const encode = (p: Pos): string => JSON.stringify([p.m, p.id]);
function decode(c: string | null): Pos | null {
  if (c === null) return null;
  const v = JSON.parse(c) as [number, string];
  return { m: v[0], id: v[1] };
}
const cmp = (a: Pos, b: Pos): number => a.m - b.m || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const pos = (i: MockItem): Pos => ({ m: i.marker, id: i.id });

/**
 * In-memory paged backend that meets contract rule 1: lists sort by
 * (marker, id) and page by "after this marker and id". Backfill walks newest
 * to oldest and seeds delta on its first page; delta walks oldest to newest.
 */
export class MockServer {
  private readonly items = new Map<string, MockItem>();
  private seq = 0;
  private readonly faults: Fault[] = [];
  private inFlight = 0;
  readonly log: RequestLogEntry[] = [];
  maxConcurrent = 0;
  private readonly visible: (item: MockItem, scope: Scope) => boolean;
  latencyMs: number;

  constructor(opts: MockServerOptions = {}) {
    this.visible = opts.visible ?? (() => true);
    this.latencyMs = opts.latencyMs ?? 0;
    for (const it of opts.items ?? []) this.put(it);
  }

  /** Adds or replaces an item and moves its marker. */
  put(item: Omit<MockItem, 'marker'> & { marker?: number }): MockItem {
    const marker = item.marker ?? ++this.seq;
    this.seq = Math.max(this.seq, marker);
    const full = { ...item, marker } as MockItem;
    this.items.set(full.id, full);
    return full;
  }

  /** Changes fields of an item and moves its marker. */
  edit(id: string, patch: Record<string, unknown>): MockItem {
    const cur = this.items.get(id);
    if (!cur) throw new Error(`No item ${id}`);
    return this.put({ ...cur, ...patch, id, marker: ++this.seq });
  }

  /** Gives every listed item the same new marker (shared-timestamp case). */
  touchSameMarker(ids: string[]): number {
    const m = ++this.seq;
    for (const id of ids) {
      const cur = this.items.get(id);
      if (cur) this.items.set(id, { ...cur, marker: m });
    }
    return m;
  }

  /** Removes an item from the feed entirely (no tombstone until 0.3). */
  hide(id: string): void {
    this.items.delete(id);
  }

  get(id: string): MockItem | undefined {
    return this.items.get(id);
  }

  /** Items visible in a scope, sorted oldest first. */
  snapshot(scope: Scope = {}): MockItem[] {
    return [...this.items.values()].filter((i) => this.visible(i, scope)).sort((a, b) => cmp(pos(a), pos(b)));
  }

  /** Queues faults; each request consumes the next one. */
  inject(...faults: Fault[]): this {
    this.faults.push(...faults);
    return this;
  }

  get pendingFaults(): number {
    return this.faults.length;
  }

  get currentRequests(): number {
    return this.inFlight;
  }

  /** A `fetchPage` to plug into `defineCollection`. */
  fetchPage: FetchPage<MockItem> = async (args) => {
    const entry: RequestLogEntry = {
      n: this.log.length + 1,
      strategy: args.strategy,
      cursor: args.cursor,
      limit: args.limit,
      scope: args.scope,
      startedAt: Date.now(),
    };
    this.log.push(entry);
    this.inFlight++;
    this.maxConcurrent = Math.max(this.maxConcurrent, this.inFlight);
    try {
      const fault = this.faults.shift();
      if (this.latencyMs > 0) await this.wait(this.latencyMs, args.signal);
      if (fault) await this.applyFault(fault, args.signal);
      if (args.signal.aborted) throw new AbortError();
      const page = this.page(args);
      entry.outcome = 'ok';
      entry.returned = page.items.length;
      return page;
    } catch (err) {
      entry.outcome = args.signal.aborted ? 'aborted' : 'error';
      throw err;
    } finally {
      entry.endedAt = Date.now();
      this.inFlight--;
    }
  };

  private page(args: FetchPageArgs): FetchPageResult<MockItem> {
    const all = this.snapshot(args.scope);
    const after = decode(args.cursor);
    if (args.strategy === 'delta') {
      const rest = after ? all.filter((i) => cmp(pos(i), after) > 0) : all;
      const items = rest.slice(0, args.limit).map((i) => ({ ...i }));
      const last = items[items.length - 1];
      return {
        items,
        nextCursor: last ? encode(pos(last)) : args.cursor,
        hasMore: rest.length > items.length,
        total: all.length,
      };
    }
    const desc = [...all].reverse();
    const rest = after ? desc.filter((i) => cmp(pos(i), after) < 0) : desc;
    const items = rest.slice(0, args.limit).map((i) => ({ ...i }));
    const last = items[items.length - 1];
    const result: FetchPageResult<MockItem> = {
      items,
      nextCursor: last ? encode(pos(last)) : null,
      hasMore: rest.length > items.length,
      total: all.length,
    };
    if (args.cursor === null) {
      // Decision 2: the newest position seen, so delta starts here.
      const newest = desc[0];
      result.deltaSeed = newest ? encode(pos(newest)) : encode({ m: this.seq, id: '' });
    }
    return result;
  }

  private wait(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      if (signal.aborted) return reject(new AbortError());
      const t = setTimeout(() => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(t);
        reject(new AbortError());
      };
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  private async applyFault(f: Fault, signal: AbortSignal): Promise<void> {
    switch (f.kind) {
      case 'status':
        throw new HttpError(f.status, f.retryAfter);
      case 'network':
        throw new MockNetworkError();
      case 'timeout': {
        const e = new Error('Request timed out');
        e.name = 'TimeoutError';
        throw e;
      }
      case 'delay':
        await this.wait(f.ms, signal);
        return;
      case 'hang':
        await new Promise<never>((_, reject) => {
          if (signal.aborted) reject(new AbortError());
          signal.addEventListener('abort', () => reject(new AbortError()), { once: true });
        });
    }
  }
}

/** Builds a cursor for a (marker, id) position, matching the mock server's format. */
export function mockCursor(marker: number, id: string): string {
  return encode({ m: marker, id });
}
export function decodeMockCursor(cursor: string): { marker: number; id: string } {
  const p = decode(cursor)!;
  return { marker: p.m, id: p.id };
}
