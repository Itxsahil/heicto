import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSyncEngine, type EngineEvents, type NetworkStatus } from '../src';
import { memoryStore } from '../src/store-memory';
import { diffMirror, HttpError, isClean, MockServer } from '../src/testing';
import { makeItems, mirrorCollection, serverWith } from './helpers';

function fakeNetwork(initial = true) {
  let online = initial;
  const subs = new Set<(v: boolean) => void>();
  const net: NetworkStatus & { set(v: boolean): void } = {
    isOnline: () => online,
    subscribe: (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    set(v) {
      online = v;
      subs.forEach((cb) => cb(v));
    },
  };
  return net;
}

function collect<K extends keyof EngineEvents>(engine: ReturnType<typeof createSyncEngine>, name: K) {
  const out: EngineEvents[K][] = [];
  engine.on(name, (e) => out.push(e));
  return out;
}

describe('scenarios (memory store + mock server)', () => {
  it('fresh start, 1,000 items, page size 100', async () => {
    const server = serverWith(1000);
    const store = memoryStore();
    const engine = createSyncEngine({ store, collections: [mirrorCollection(server)] });
    const changes = collect(engine, 'change');
    await engine.start();
    await engine.idle();
    expect(isClean(diffMirror(store.rows('items'), server.snapshot()))).toBe(true);
    const backfillPages = server.log.filter((r) => r.strategy === 'backfill');
    expect(backfillPages).toHaveLength(10);
    expect(changes.filter((c) => c.source === 'backfill')).toHaveLength(10);
    expect(changes.every((c) => c.saved.length === 100)).toBe(true);
    expect(engine.getProgress('items')).toMatchObject({ synced: 1000, total: 1000, backfillDone: true });
    expect(engine.getStatus()).toBe('idle');
    expect(engine.getStatus('items')).toBe('idle');
    // A second start pass finds backfill done and only runs a delta.
    await engine.stop();
    const before = server.log.length;
    await engine.start();
    await engine.idle();
    expect(server.log.slice(before).map((r) => r.strategy)).toEqual(['delta']);
  });

  it('edits during backfill: the delta seeded from backfill picks them up', async () => {
    const server = serverWith(450);
    const store = memoryStore();
    let pages = 0;
    const engine = createSyncEngine({
      store,
      collections: [
        mirrorCollection(server, {
          fetchPage: async (args) => {
            const page = await server.fetchPage(args);
            if (args.strategy === 'backfill' && ++pages === 2) {
              // Edits land after the first page: one on a page already saved, one new item.
              server.edit('i00449', { title: 'edited' });
              server.put({ id: 'new1', title: 'new' });
            }
            return page;
          },
        }),
      ],
    });
    await engine.start();
    await engine.idle();
    expect(store.row('items', 'i00449')?.title).toBe('edited');
    expect(store.row('items', 'new1')).toBeDefined();
    expect(isClean(diffMirror(store.rows('items'), server.snapshot()))).toBe(true);
  });

  it('300 items share one marker: no skipped or repeated item across pages', async () => {
    const server = serverWith(500);
    server.touchSameMarker(makeItems(300).map((i) => i.id).slice(100, 400));
    const store = memoryStore();
    const seen = new Map<string, number>();
    const engine = createSyncEngine({
      store,
      collections: [mirrorCollection(server, { pageSize: 70 })],
    });
    engine.on('change', (c) => c.saved.forEach((id) => seen.set(String(id), (seen.get(String(id)) ?? 0) + 1)));
    await engine.start();
    await engine.idle();
    expect(seen.size).toBe(500);
    expect([...seen.values()].every((n) => n === 1)).toBe(true);
    // Delta over the same shared marker, oldest first.
    server.touchSameMarker(makeItems(500).map((i) => i.id).slice(0, 300));
    seen.clear();
    await engine.sync('items');
    expect(seen.size).toBe(300);
    expect([...seen.values()].every((n) => n === 1)).toBe(true);
    expect(isClean(diffMirror(store.rows('items'), server.snapshot()))).toBe(true);
  });

  it('an item that stops passing accept is removed locally (FR-10)', async () => {
    const server = serverWith(10);
    const store = memoryStore();
    const engine = createSyncEngine({
      store,
      collections: [mirrorCollection(server, { accept: (i) => i.hidden !== true })],
    });
    const changes = collect(engine, 'change');
    await engine.start();
    await engine.idle();
    expect(store.rows('items')).toHaveLength(10);
    server.edit('i00003', { hidden: true });
    await engine.sync();
    expect(store.row('items', 'i00003')).toBeUndefined();
    expect(store.rows('items')).toHaveLength(9);
    expect(changes.at(-1)).toMatchObject({ saved: [], removed: ['i00003'], source: 'delta' });
  });

  it('setScope mid-sync: in-flight fetch aborted, only that collection resets, others continue', async () => {
    const a = new MockServer({
      items: makeItems(300, 'a').map((i, n) => ({ ...i, site: n % 2 ? 's1' : 's2' })),
      visible: (item, scope) => item.site === scope.site,
      latencyMs: 5,
    });
    const b = serverWith(300, 'b');
    b.latencyMs = 5;
    const store = memoryStore();
    const engine = createSyncEngine({
      store,
      collections: [
        mirrorCollection(a, { name: 'a', pageSize: 20, scope: (ctx) => ({ site: ctx.site as string }) }),
        mirrorCollection(b, { name: 'b', pageSize: 20 }),
      ],
    });
    await engine.start({ site: 's1' });
    await new Promise((r) => setTimeout(r, 30));
    const bBefore = b.log.length;
    await engine.setScope({ site: 's2' });
    await engine.idle();
    expect(a.log.every((r) => r.endedAt !== undefined)).toBe(true);
    expect(a.log.some((r) => r.scope.site === 's2')).toBe(true);
    // Collection a now mirrors site s2 only (clear() dropped s1 rows).
    expect(isClean(diffMirror(store.rows('a'), a.snapshot({ site: 's2' })))).toBe(true);
    // Collection b was never reset: no backfill restarted from the top.
    const bRestarts = b.log.slice(bBefore).filter((r) => r.strategy === 'backfill' && r.cursor === null);
    expect(bRestarts).toHaveLength(0);
    expect(isClean(diffMirror(store.rows('b'), b.snapshot()))).toBe(true);
    // Same scope again is a no-op.
    const n = a.log.length;
    await engine.setScope({ site: 's2', unrelated: 1 });
    await engine.idle();
    expect(a.log.length).toBe(n);
  });

  it('setScope aborts a hanging fetch', async () => {
    const server = serverWith(5);
    server.inject({ kind: 'hang' });
    const store = memoryStore();
    const engine = createSyncEngine({
      store,
      collections: [mirrorCollection(server, { scope: (ctx) => ({ u: ctx.u as string }) })],
    });
    await engine.start({ u: '1' });
    await new Promise((r) => setTimeout(r, 5));
    await engine.setScope({ u: '2' });
    await engine.idle();
    expect(server.log[0]?.outcome).toBe('aborted');
    expect(store.rows('items')).toHaveLength(5);
  });

  it('stop() during a fetch settles fast and writes nothing after', async () => {
    const server = serverWith(50);
    server.inject({ kind: 'hang' });
    const store = memoryStore();
    const engine = createSyncEngine({ store, collections: [mirrorCollection(server)] });
    await engine.start();
    await new Promise((r) => setTimeout(r, 5));
    const commits = store.commits;
    const t0 = Date.now();
    await engine.stop();
    expect(Date.now() - t0).toBeLessThan(100);
    await new Promise((r) => setTimeout(r, 20));
    expect(store.commits).toBe(commits);
    expect(store.rows('items')).toHaveLength(0);
    expect(engine.running).toBe(false);
    await engine.sync(); // no-op when stopped
  });

  it('stop() while a page is being written rolls it back', async () => {
    const server = serverWith(10);
    const store = memoryStore();
    let release!: () => void;
    const engine = createSyncEngine({
      store,
      collections: [
        mirrorCollection(server, {
          save: async (tx, rows) => {
            await new Promise<void>((r) => (release = r));
            await tx.upsert('items', rows);
          },
        }),
      ],
    });
    await engine.start();
    await new Promise((r) => setTimeout(r, 5));
    const stopping = engine.stop();
    release();
    await stopping;
    expect(store.rows('items')).toHaveLength(0);
    expect(store.meta()).toEqual({});
  });

  it('stop({ clear: true }) drops cursors and local data', async () => {
    const server = serverWith(20);
    const store = memoryStore();
    const engine = createSyncEngine({ store, collections: [mirrorCollection(server)] });
    await engine.start();
    await engine.idle();
    expect(Object.keys(store.meta()).length).toBeGreaterThan(0);
    await engine.stop({ clear: true });
    expect(store.meta()).toEqual({});
    expect(store.rows('items')).toHaveLength(0);
  });

  it('offline mid-backfill, then online: pauses, resumes from the saved cursor with no repeat', async () => {
    const server = serverWith(500);
    const store = memoryStore();
    const net = fakeNetwork(true);
    const engine = createSyncEngine({ store, network: net, collections: [mirrorCollection(server)] });
    const statuses = collect(engine, 'status');
    let pages = 0;
    engine.on('change', () => {
      if (++pages === 2) {
        net.set(false);
        server.inject({ kind: 'network' }, { kind: 'network' });
      }
    });
    await engine.start();
    await engine.idle();
    expect(engine.getStatus()).toBe('offline');
    expect(statuses.some((s) => s.status === 'offline' && s.collection === undefined)).toBe(true);
    const cursorsWhileOffline = server.log.filter((r) => r.outcome === 'ok').map((r) => r.cursor);
    net.set(true);
    await engine.idle();
    const okCursors = server.log.filter((r) => r.outcome === 'ok' && r.strategy === 'backfill').map((r) => r.cursor);
    expect(new Set(okCursors).size).toBe(okCursors.length); // no page fetched twice
    expect(okCursors.length).toBe(5);
    expect(cursorsWhileOffline.length).toBeGreaterThanOrEqual(2);
    expect(isClean(diffMirror(store.rows('items'), server.snapshot()))).toBe(true);
    expect(engine.getStatus()).toBe('idle');
  });

  it('starting offline waits for the network', async () => {
    const server = serverWith(5);
    const net = fakeNetwork(false);
    const store = memoryStore();
    const engine = createSyncEngine({ store, network: net, collections: [mirrorCollection(server)] });
    await engine.start();
    await engine.idle();
    expect(server.log).toHaveLength(0);
    expect(engine.getStatus('items')).toBe('offline');
    net.set(true);
    await engine.idle();
    expect(store.rows('items')).toHaveLength(5);
  });

  it('sync() called 5 times quickly: one job runs, at most one rerun queued', async () => {
    const server = serverWith(5);
    const store = memoryStore();
    const engine = createSyncEngine({ store, collections: [mirrorCollection(server, { strategies: ['delta'] })] });
    await engine.start();
    await engine.idle();
    const before = server.log.length;
    server.latencyMs = 5;
    await Promise.all([engine.sync(), engine.sync('items'), engine.sync(), engine.sync(), engine.sync()]);
    expect(server.log.length - before).toBeLessThanOrEqual(2);
    expect(server.maxConcurrent).toBe(1);
    await expect(engine.sync('nope')).rejects.toThrow(/unknown collection/);
  });

  it('two collections, network cap 2: never more than 2 fetches and 1 write at once', async () => {
    const s1 = serverWith(300, 'a');
    const s2 = serverWith(300, 'b');
    const s3 = serverWith(300, 'c');
    for (const s of [s1, s2, s3]) s.latencyMs = 2;
    let fetching = 0;
    let fetchPeak = 0;
    let writing = 0;
    let writePeak = 0;
    const wrap = (s: MockServer, name: string) =>
      mirrorCollection(s, {
        name,
        pageSize: 25,
        fetchPage: async (args) => {
          fetching++;
          fetchPeak = Math.max(fetchPeak, fetching);
          try {
            return await s.fetchPage(args);
          } finally {
            fetching--;
          }
        },
        save: async (tx, rows) => {
          writing++;
          writePeak = Math.max(writePeak, writing);
          await new Promise((r) => setTimeout(r, 1));
          await tx.upsert(name, rows);
          writing--;
        },
      });
    const store = memoryStore();
    const engine = createSyncEngine({ store, collections: [wrap(s1, 'a'), wrap(s2, 'b'), wrap(s3, 'c')] });
    await engine.start();
    await engine.idle();
    expect(fetchPeak).toBe(2);
    expect(writePeak).toBe(1);
    for (const [s, n] of [[s1, 'a'], [s2, 'b'], [s3, 'c']] as const) {
      expect(isClean(diffMirror(store.rows(n), s.snapshot()))).toBe(true);
    }
  });

  describe('retries through the engine (fake timers)', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('500, 500, 200 retries; 401 fails, sets error status, then recovers', async () => {
      const server = serverWith(3);
      server.inject({ kind: 'status', status: 500 }, { kind: 'status', status: 500 });
      const store = memoryStore();
      const engine = createSyncEngine({
        store,
        backoff: { random: () => 1 },
        collections: [mirrorCollection(server, { strategies: ['delta'] })],
      });
      const jobs = collect(engine, 'job');
      await engine.start();
      await vi.advanceTimersByTimeAsync(3000);
      await engine.idle();
      expect(jobs.filter((j) => j.phase === 'retry').map((j) => j.delayMs)).toEqual([1000, 2000]);
      expect(store.rows('items')).toHaveLength(3);

      server.inject({ kind: 'status', status: 401 });
      const statuses = collect(engine, 'status');
      const progress = collect(engine, 'progress');
      await engine.sync();
      await vi.advanceTimersByTimeAsync(0);
      expect(engine.getStatus('items')).toBe('error');
      expect(engine.getStatus()).toBe('error');
      expect(statuses.some((s) => s.status === 'error' && s.error instanceof HttpError)).toBe(true);
      expect(progress.at(-1)?.lastError).toBeInstanceOf(HttpError);
      expect(server.log.filter((r) => r.outcome === 'error')).toHaveLength(3);
      await engine.sync();
      await vi.advanceTimersByTimeAsync(0);
      expect(engine.getStatus('items')).toBe('idle');
      expect(engine.getProgress('items').lastError).toBeUndefined();
    });
  });

  it('rejects bad engine config and unknown collections', () => {
    const server = serverWith(1);
    expect(() => createSyncEngine({ store: undefined as never, collections: [] })).toThrow(/store/);
    expect(() => createSyncEngine({ store: memoryStore(), collections: [] })).toThrow(/at least one/);
    expect(() =>
      createSyncEngine({ store: memoryStore(), collections: [mirrorCollection(server), mirrorCollection(server)] }),
    ).toThrow(/duplicate/);
    const engine = createSyncEngine({ store: memoryStore(), collections: [mirrorCollection(server)] });
    expect(() => engine.getStatus('x')).toThrow(/unknown/);
    expect(() => engine.getProgress('x')).toThrow(/unknown/);
    expect(engine.getProgress('items')).toEqual({ synced: 0 });
  });

  it('contract errors fail the job: hasMore without a new cursor, bad page shape', async () => {
    const store = memoryStore();
    const bad = (name: string, page: unknown, strategies: Array<'backfill' | 'delta'> = ['backfill']) =>
      mirrorCollection(new MockServer(), { name, strategies, fetchPage: async () => page as never });
    const logs: string[] = [];
    const engine = createSyncEngine({
      store,
      logger: { warn: (m, d) => logs.push(`${m} ${String(d?.error)}`), info: () => {} },
      collections: [
        bad('a', { items: [], nextCursor: null, hasMore: true }),
        bad('b', { items: 'nope', hasMore: false }),
        bad('c', { items: [], nextCursor: 5, hasMore: false }),
        bad('d', { items: [], nextCursor: 'x', hasMore: false, deltaSeed: 1 }),
        bad('e', { items: [], nextCursor: null, hasMore: true }, ['delta']),
        bad('f', null),
      ],
    });
    await engine.start();
    await engine.idle();
    for (const n of ['a', 'b', 'c', 'd', 'e', 'f']) expect(engine.getStatus(n)).toBe('error');
    expect(logs.every((l) => l.includes('ContractError'))).toBe(true);
    expect(logs).toHaveLength(6);
  });

  it('a throwing event handler does not break sync', async () => {
    const server = serverWith(5);
    const store = memoryStore();
    const errors: string[] = [];
    const engine = createSyncEngine({
      store,
      logger: { error: (m) => errors.push(m) },
      collections: [mirrorCollection(server)],
    });
    engine.on('change', () => {
      throw new Error('ui bug');
    });
    await engine.start();
    await engine.start(); // second start is a no-op
    await engine.idle();
    expect(store.rows('items')).toHaveLength(5);
    expect(errors.length).toBeGreaterThan(0);
  });

  it('delta-only collection pulls from null; backfill without a seed falls back to delta from null', async () => {
    const server = serverWith(30);
    const store = memoryStore();
    const noSeed = mirrorCollection(server, {
      name: 'noseed',
      pageSize: 10,
      fetchPage: async (args) => {
        const p = await server.fetchPage(args);
        delete p.deltaSeed;
        return p;
      },
    });
    const engine = createSyncEngine({ store, collections: [noSeed] });
    await engine.start();
    await engine.idle();
    expect(store.rows('noseed')).toHaveLength(30);
    expect(server.log.some((r) => r.strategy === 'delta' && r.cursor === null)).toBe(true);
  });
});
