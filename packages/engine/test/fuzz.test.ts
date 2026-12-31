import { describe, expect, it } from 'vitest';
import { createSyncEngine, cursorStore, type Store } from '../src';
import { memoryStore, type MemoryStore } from '../src/store-memory';
import { cursorNotAhead, decodeMockCursor, diffMirror, isClean, MockServer, seededRandom } from '../src/testing';
import { makeItems, mirrorCollection } from './helpers';

const SEEDS = Number(process.env.FUZZ_SEEDS ?? 500);

/** Crashes the Nth write: either before the app's writes run, or after them but before commit. */
function crashingStore(inner: MemoryStore, crashAt: number, mode: 'before' | 'beforeCommit'): Store & { crashed: boolean } {
  let n = 0;
  const s = {
    crashed: false,
    migrate: () => inner.migrate(),
    getMeta: (k: string) => inner.getMeta(k),
    transaction<T>(fn: Parameters<Store['transaction']>[0]): Promise<T> {
      n++;
      if (s.crashed) return Promise.reject(new Error('process is dead'));
      if (n !== crashAt) return inner.transaction(fn) as Promise<T>;
      s.crashed = true;
      return inner.transaction(async (tx) => {
        if (mode === 'beforeCommit') await fn(tx);
        throw new Error('crash');
      });
    },
  };
  return s;
}

describe(`restart fuzz (${SEEDS} seeds)`, () => {
  it('abort at a random write, restart on the same store, run to idle: local copy equals server', async () => {
    const failures: string[] = [];
    let crashes = 0;
    let rowsChecked = 0;
    let restartedMidBackfill = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const rnd = seededRandom(seed);
      const n = 20 + Math.floor(rnd() * 280);
      const pageSize = 5 + Math.floor(rnd() * 60);
      const server = new MockServer({ items: makeItems(n) });
      // Some items share markers, to stress tie-breaking.
      if (rnd() < 0.5) server.touchSameMarker(makeItems(n).filter(() => rnd() < 0.3).map((i) => i.id));
      const inner = memoryStore();
      const pages = Math.ceil(n / pageSize) + 1;
      const crashAt = 1 + Math.floor(rnd() * pages);
      const store = crashingStore(inner, crashAt, rnd() < 0.5 ? 'before' : 'beforeCommit');
      const col = mirrorCollection(server, { pageSize, accept: (i) => i.hidden !== true });

      const e1 = createSyncEngine({ store, collections: [col], backoff: { baseMs: 1, maxMs: 2 }, maxAttempts: 1 });
      await e1.start();
      await e1.idle();
      await e1.stop();
      if (store.crashed) crashes++;

      // Invariant right after the "kill": the backfill cursor is never ahead of saved data.
      const scopeHash = col.scopeHash({});
      const bf = await cursorStore.read(inner, { collection: 'items', strategy: 'backfill', scopeHash });
      if (bf && !bf.done) restartedMidBackfill++;
      if (bf?.cursor) {
        const c = decodeMockCursor(bf.cursor);
        const ids = new Set(inner.rows('items').map((r) => r.id as string));
        const missing = cursorNotAhead(ids, server.snapshot(), (item) => {
          const m = item.marker as number;
          const id = item.id as string;
          return m < c.marker || (m === c.marker && id < c.id);
        });
        if (missing.length) failures.push(`seed ${seed}: cursor ahead of data, missing ${missing.length}`);
      }

      // The server moves on while the app is dead.
      for (let k = 0; k < 5; k++) {
        const id = `i${String(Math.floor(rnd() * n)).padStart(5, '0')}`;
        const roll = rnd();
        if (roll < 0.4) server.edit(id, { title: `edit ${seed}-${k}` });
        else if (roll < 0.6) server.edit(id, { hidden: true });
        else if (roll < 0.8) server.put({ id: `new-${seed}-${k}`, title: 'new' });
      }
      if (rnd() < 0.3) server.inject({ kind: 'status', status: 503 });

      const e2 = createSyncEngine({ store: inner, collections: [col], backoff: { baseMs: 1, maxMs: 2 } });
      await e2.start();
      await e2.idle();
      await e2.sync(); // catch edits newer than the delta seed
      await e2.stop();

      const visible = server.snapshot().filter((i) => i.hidden !== true);
      rowsChecked += visible.length;
      const diff = diffMirror(inner.rows('items'), visible);
      // Items hidden via accept are removed only if delta saw them; the mock serves them, so all should be.
      if (!isClean(diff)) failures.push(`seed ${seed}: ${JSON.stringify({ ...diff, n, pageSize, crashAt })}`);
    }
    expect(failures).toEqual([]);
    // The fuzz must actually exercise crashes mid-backfill, not just clean runs.
    expect(crashes).toBe(SEEDS);
    expect(restartedMidBackfill).toBeGreaterThan(SEEDS / 3);
    expect(rowsChecked).toBeGreaterThan(SEEDS * 20);
    console.log(`fuzz: ${crashes} crashes, ${restartedMidBackfill} mid-backfill, ${rowsChecked} rows compared`);
  });
});
