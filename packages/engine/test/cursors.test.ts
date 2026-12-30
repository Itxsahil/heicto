import { describe, expect, it } from 'vitest';
import { ConfigError, cursorMetaKey, cursorStore, type CursorKey } from '../src';
import { memoryStore } from '../src/store-memory';

describe('cursor store', () => {
  it('two scopes and two strategies never read each other’s cursors', async () => {
    const s = memoryStore();
    const keys: CursorKey[] = [
      { collection: 'orders', strategy: 'backfill', scopeHash: 'A' },
      { collection: 'orders', strategy: 'delta', scopeHash: 'A' },
      { collection: 'orders', strategy: 'backfill', scopeHash: 'B' },
      { collection: 'orders', strategy: 'delta', scopeHash: 'B' },
    ];
    await s.transaction(async (tx) => {
      for (const [i, k] of keys.entries()) await cursorStore.set(tx, k, { cursor: `c${i}`, ...(i === 0 ? { done: true } : {}) });
    });
    for (const [i, k] of keys.entries()) {
      expect(await cursorStore.read(s, k)).toEqual({ cursor: `c${i}`, ...(i === 0 ? { done: true } : {}) });
    }
    expect(new Set(keys.map(cursorMetaKey)).size).toBe(4);
  });

  it('clear removes one collection only', async () => {
    const s = memoryStore();
    const a: CursorKey = { collection: 'orders', strategy: 'delta', scopeHash: 'A' };
    const b: CursorKey = { collection: 'orders2', strategy: 'delta', scopeHash: 'A' };
    await s.transaction(async (tx) => {
      await cursorStore.set(tx, a, { cursor: '1' });
      await cursorStore.set(tx, b, { cursor: '2' });
    });
    await s.transaction((tx) => cursorStore.clear(tx, 'orders'));
    expect(await cursorStore.read(s, a)).toBeNull();
    expect(await cursorStore.read(s, b)).toEqual({ cursor: '2' });
    await expect(s.transaction((tx) => cursorStore.clear(tx, 'bad:name'))).rejects.toThrow(ConfigError);
  });

  it('treats a corrupt or null cursor safely', async () => {
    const s = memoryStore();
    const k: CursorKey = { collection: 'x', strategy: 'delta', scopeHash: 'h' };
    await s.transaction((tx) => tx.setMeta(cursorMetaKey(k), '{not json'));
    expect(await cursorStore.read(s, k)).toBeNull();
    await s.transaction((tx) => cursorStore.set(tx, k, { cursor: null }));
    expect(await cursorStore.read(s, k)).toEqual({ cursor: null });
  });
});
