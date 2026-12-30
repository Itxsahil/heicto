import { META_TABLE, type Store, type WriteTx } from '../core/store';
import type { Key, Row } from '../core/types';
import { Mutex } from '../util/mutex';

type Table = Map<Key, Row>;

export interface MemoryTxDriver {
  /** Reads a row as this transaction sees it (pending writes included). */
  get(table: string, id: Key): Row | undefined;
  /** All rows of a table as this transaction sees them. */
  all(table: string): Row[];
}

export interface MemoryStore extends Store {
  /** Committed rows of a table, for tests and app reads. */
  rows(table: string): Row[];
  row(table: string, id: Key): Row | undefined;
  /** Committed meta entries, for tests. */
  meta(): Record<string, string>;
  /** Number of committed transactions. */
  readonly commits: number;
}

const DELETED = Symbol('deleted');

/**
 * In-memory store. The reference implementation every other store must match:
 * writes are staged and applied only when the transaction function resolves.
 */
export function memoryStore(): MemoryStore {
  const tables = new Map<string, Table>();
  const meta = new Map<string, string>();
  const writer = new Mutex();
  let commits = 0;

  const table = (name: string): Table => {
    let t = tables.get(name);
    if (!t) {
      t = new Map();
      tables.set(name, t);
    }
    return t;
  };

  return {
    async migrate() {
      table(META_TABLE);
    },

    async getMeta(key) {
      return meta.get(key) ?? null;
    },

    transaction<T>(fn: (tx: WriteTx) => T | Promise<T>): Promise<T> {
      return writer.run(async () => {
        const pendingRows = new Map<string, Map<Key, Row | typeof DELETED>>();
        const pendingMeta = new Map<string, string | typeof DELETED>();
        let open = true;
        const check = () => {
          if (!open) throw new Error('Transaction is closed');
        };
        const pending = (name: string) => {
          let p = pendingRows.get(name);
          if (!p) {
            p = new Map();
            pendingRows.set(name, p);
          }
          return p;
        };
        const readRow = (name: string, id: Key): Row | undefined => {
          const p = pendingRows.get(name)?.get(id);
          if (p === DELETED) return undefined;
          return p ?? tables.get(name)?.get(id);
        };
        const readMeta = (key: string): string | null => {
          const p = pendingMeta.get(key);
          if (p === DELETED) return null;
          return p ?? meta.get(key) ?? null;
        };
        const driver: MemoryTxDriver = {
          get: readRow,
          all(name) {
            const ids = new Set<Key>([...(tables.get(name)?.keys() ?? []), ...(pendingRows.get(name)?.keys() ?? [])]);
            const out: Row[] = [];
            for (const id of ids) {
              const r = readRow(name, id);
              if (r) out.push(r);
            }
            return out;
          },
        };
        const tx: WriteTx = {
          driver,
          upsert(name, rows, keyColumn = 'id') {
            check();
            const p = pending(name);
            for (const row of rows) {
              const id = row[keyColumn];
              if (typeof id !== 'string' && typeof id !== 'number') {
                throw new TypeError(`upsert into "${name}": row has no ${keyColumn}`);
              }
              // Match SQLite upsert: given columns replace, missing ones keep their value.
              const merged: Row = { ...(readRow(name, id) ?? {}) };
              for (const [k, v] of Object.entries(row)) if (v !== undefined) merged[k] = v;
              p.set(id, merged);
            }
          },
          delete(name, ids) {
            check();
            const p = pending(name);
            for (const id of ids) p.set(id, DELETED);
          },
          getMeta(key) {
            check();
            return readMeta(key);
          },
          setMeta(key, value) {
            check();
            pendingMeta.set(key, value === null ? DELETED : value);
          },
          deleteMetaPrefix(prefix) {
            check();
            for (const k of meta.keys()) if (k.startsWith(prefix)) pendingMeta.set(k, DELETED);
            for (const k of pendingMeta.keys()) if (k.startsWith(prefix)) pendingMeta.set(k, DELETED);
          },
        };
        try {
          const result = await fn(tx);
          // Commit: apply staged writes synchronously so no reader sees half of it.
          for (const [name, rows] of pendingRows) {
            const t = table(name);
            for (const [id, r] of rows) {
              if (r === DELETED) t.delete(id);
              else t.set(id, r);
            }
          }
          for (const [k, v] of pendingMeta) {
            if (v === DELETED) meta.delete(k);
            else meta.set(k, v);
          }
          commits++;
          return result;
        } finally {
          open = false;
        }
      });
    },

    rows(name) {
      return [...(tables.get(name)?.values() ?? [])].map((r) => ({ ...r }));
    },
    row(name, id) {
      const r = tables.get(name)?.get(id);
      return r ? { ...r } : undefined;
    },
    meta() {
      return Object.fromEntries(meta);
    },
    get commits() {
      return commits;
    },
  };
}
