import { describe, expect, it } from 'vitest';
import { cursorStore, defineCollection, writePage, type CursorKey, type Store, type WriteTx } from '../src';
import { memoryStore } from '../src/store-memory';

type Item = { id: string; v: number; visible?: boolean };
const key: CursorKey = { collection: 'items', strategy: 'backfill', scopeHash: 'h' };
const deltaKey: CursorKey = { ...key, strategy: 'delta' };

function collection(hooks: { afterSave?: () => void; afterRemove?: () => void } = {}) {
  return defineCollection<Item>({
    name: 'items',
    key: 'id',
    strategies: ['backfill', 'delta'],
    fetchPage: async () => ({ items: [], nextCursor: null, hasMore: false }),
    accept: (i) => i.visible !== false,
    transform: (i) => ({ id: i.id, v: i.v * 10 }),
    save: async (tx, rows) => {
      await tx.upsert('items', rows);
      hooks.afterSave?.();
    },
    remove: async (tx, ids) => {
      await tx.delete('items', ids);
      hooks.afterRemove?.();
    },
  });
}

/** Wraps a store so a chosen step inside the transaction throws. */
function faulty(store: Store, at: 'beforeCursor' | 'afterCursor'): Store {
  return {
    ...store,
    transaction: (fn) =>
      store.transaction((tx) => {
        const wrapped: WriteTx = {
          ...tx,
          driver: tx.driver,
          upsert: (...a) => tx.upsert(...a),
          delete: (...a) => tx.delete(...a),
          getMeta: (k) => tx.getMeta(k),
          deleteMetaPrefix: (p) => tx.deleteMetaPrefix(p),
          setMeta: async (k, v) => {
            if (at === 'beforeCursor') throw new Error('fault before cursor');
            await tx.setMeta(k, v);
            throw new Error('fault after cursor');
          },
        };
        return fn(wrapped);
      }),
  };
}

async function seeded() {
  const store = memoryStore();
  await store.transaction(async (tx) => {
    await tx.upsert('items', [{ id: 'old', v: 1 }, { id: 'gone', v: 2 }]);
    await cursorStore.set(tx, key, { cursor: 'c0' });
  });
  return store;
}

const page: Item[] = [
  { id: 'a', v: 1 },
  { id: 'b', v: 2 },
  { id: 'a', v: 3 }, // later duplicate wins
  { id: 'gone', v: 9, visible: false },
];

describe('writePage', () => {
  it('saves accepted items, removes rejected ones, moves the cursor, seeds delta', async () => {
    const store = await seeded();
    const r = await writePage(store, {
      collection: collection(),
      ctx: {},
      items: page,
      cursorKey: key,
      expected: { cursor: 'c0' },
      next: { cursor: 'c1' },
      seed: { key: deltaKey, cursor: 'seed' },
      isCurrent: () => true,
    });
    expect(r).toEqual({ saved: ['a', 'b'], removed: ['gone'], applied: true });
    expect(store.rows('items').sort((x, y) => String(x.id).localeCompare(String(y.id)))).toEqual([
      { id: 'a', v: 30 },
      { id: 'b', v: 20 },
      { id: 'old', v: 1 },
    ]);
    expect(await cursorStore.read(store, key)).toEqual({ cursor: 'c1' });
    expect(await cursorStore.read(store, deltaKey)).toEqual({ cursor: 'seed' });
  });

  it('does not overwrite an existing delta cursor with a seed', async () => {
    const store = await seeded();
    await store.transaction((tx) => cursorStore.set(tx, deltaKey, { cursor: 'newer' }));
    await writePage(store, {
      collection: collection(),
      ctx: {},
      items: [],
      cursorKey: key,
      expected: { cursor: 'c0' },
      next: { cursor: 'c1' },
      seed: { key: deltaKey, cursor: 'seed' },
      isCurrent: () => true,
    });
    expect(await cursorStore.read(store, deltaKey)).toEqual({ cursor: 'newer' });
  });

  it('writes nothing when the cursor moved since the fetch', async () => {
    const store = await seeded();
    const r = await writePage(store, {
      collection: collection(),
      ctx: {},
      items: page,
      cursorKey: key,
      expected: { cursor: 'stale' },
      next: { cursor: 'c1' },
      isCurrent: () => true,
    });
    expect(r.applied).toBe(false);
    expect(store.rows('items')).toHaveLength(2);
  });

  const steps = ['afterSave', 'afterRemove', 'beforeCursor', 'afterCursor', 'notCurrentAtStart', 'notCurrentAtEnd'] as const;
  it.each(steps)('step fault %s leaves data and cursor exactly as before', async (step) => {
    const base = await seeded();
    const before = { rows: base.rows('items'), meta: base.meta(), commits: base.commits };
    const boom = () => {
      throw new Error(`fault ${step}`);
    };
    let checks = 0;
    const store = step === 'beforeCursor' || step === 'afterCursor' ? faulty(base, step) : base;
    const p = writePage(store, {
      collection: collection({
        ...(step === 'afterSave' ? { afterSave: boom } : {}),
        ...(step === 'afterRemove' ? { afterRemove: boom } : {}),
      }),
      ctx: {},
      items: page,
      cursorKey: key,
      expected: { cursor: 'c0' },
      next: { cursor: 'c1' },
      seed: { key: deltaKey, cursor: 'seed' },
      isCurrent: () => {
        checks++;
        if (step === 'notCurrentAtStart') return false;
        if (step === 'notCurrentAtEnd') return checks < 2;
        return true;
      },
    });
    await expect(p).rejects.toThrow();
    expect(base.rows('items')).toEqual(before.rows);
    expect(base.meta()).toEqual(before.meta);
    expect(base.commits).toBe(before.commits);
  });
});
