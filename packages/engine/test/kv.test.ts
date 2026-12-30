import { describe, expect, it } from 'vitest';
import { asyncStorageKv, localStorageKv, memoryKv, mmkvKv } from '../src/kv';

describe('kv adapters', () => {
  it('memory, MMKV, AsyncStorage and localStorage', async () => {
    const m = memoryKv({ a: '1' });
    expect(m.get('a')).toBe('1');
    m.set('b', '2');
    m.delete('a');
    expect(m.dump()).toEqual({ b: '2' });
    expect(m.get('a')).toBeNull();

    const map = new Map<string, string>();
    const mmkv = mmkvKv({ getString: (k) => map.get(k), set: (k, v) => void map.set(k, v), delete: (k) => void map.delete(k) });
    mmkv.set('x', 'y');
    expect(map.get('sync:x')).toBe('y');
    expect(mmkv.get('x')).toBe('y');
    mmkv.delete('x');
    expect(mmkv.get('x')).toBeNull();
    const mmkv4 = mmkvKv({ getString: (k) => map.get(k), set: (k, v) => void map.set(k, v), remove: (k) => void map.delete(k) }, 'p:');
    mmkv4.set('z', '1');
    mmkv4.delete('z');
    expect(map.has('p:z')).toBe(false);

    const store = new Map<string, string>();
    const as = asyncStorageKv({
      getItem: async (k) => store.get(k) ?? null,
      setItem: async (k, v) => void store.set(k, v),
      removeItem: async (k) => void store.delete(k),
    });
    await as.set('k', 'v');
    expect(await as.get('k')).toBe('v');
    await as.delete('k');
    expect(await as.get('k')).toBeNull();

    const ls = localStorageKv({
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => void store.set(k, v),
      removeItem: (k) => void store.delete(k),
    });
    ls.set('q', '1');
    expect(ls.get('q')).toBe('1');
    ls.delete('q');
    expect(ls.get('q')).toBeNull();
  });
});
