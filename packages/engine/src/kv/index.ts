import type { KV } from '../core/store';

export type { KV };

/** In-memory KV, for tests. */
export function memoryKv(initial: Record<string, string> = {}): KV & { dump(): Record<string, string> } {
  const map = new Map(Object.entries(initial));
  return {
    get: (k) => map.get(k) ?? null,
    set: (k, v) => {
      map.set(k, v);
    },
    delete: (k) => {
      map.delete(k);
    },
    dump: () => Object.fromEntries(map),
  };
}

/** The parts of react-native-mmkv's `MMKV` this adapter uses. */
export interface MmkvLike {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  delete?(key: string): void;
  remove?(key: string): void;
}

export function mmkvKv(mmkv: MmkvLike, prefix = 'sync:'): KV {
  return {
    get: (k) => mmkv.getString(prefix + k) ?? null,
    set: (k, v) => mmkv.set(prefix + k, v),
    delete: (k) => {
      if (mmkv.remove) mmkv.remove(prefix + k);
      else mmkv.delete?.(prefix + k);
    },
  };
}

/** The parts of `@react-native-async-storage/async-storage` this adapter uses. */
export interface AsyncStorageLike {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export function asyncStorageKv(storage: AsyncStorageLike, prefix = 'sync:'): KV {
  return {
    get: (k) => storage.getItem(prefix + k),
    set: (k, v) => storage.setItem(prefix + k, v),
    delete: (k) => storage.removeItem(prefix + k),
  };
}

/** Web `localStorage` (or any `Storage`). */
export function localStorageKv(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>, prefix = 'sync:'): KV {
  return {
    get: (k) => storage.getItem(prefix + k),
    set: (k, v) => storage.setItem(prefix + k, v),
    delete: (k) => storage.removeItem(prefix + k),
  };
}
