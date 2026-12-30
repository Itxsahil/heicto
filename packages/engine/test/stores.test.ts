import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../src/store-memory';
import {
  betterSqlite3Driver,
  expoSqliteDriver,
  sqliteStore,
  toSqlValue,
  type ExpoSqliteDatabaseLike,
} from '../src/store-sqlite';
import { storeConformance } from './store-conformance';

const DDL = 'CREATE TABLE things (id TEXT PRIMARY KEY, name TEXT, n INTEGER, flag INTEGER, data TEXT)';

storeConformance('memory', async () => {
  const store = memoryStore();
  return {
    store,
    rows: async () => store.rows('things').sort((a, b) => String(a.id).localeCompare(String(b.id))),
  };
});

function openDb(): Database.Database {
  const db = new Database(':memory:');
  db.exec(DDL);
  return db;
}

storeConformance('sqlite (better-sqlite3 driver)', async () => {
  const db = openDb();
  return {
    store: sqliteStore(betterSqlite3Driver(db), { maxParams: 250 }),
    rows: async () => db.prepare('SELECT * FROM things ORDER BY id').all() as Array<Record<string, unknown>>,
    close: () => db.close(),
  };
});

/**
 * An expo-sqlite look-alike over better-sqlite3, so the expo driver's code path
 * (exclusive transaction handing statements to `txn`) runs in Node.
 */
export function fakeExpoDb(db: Database.Database, opts: { exclusive?: boolean } = {}): ExpoSqliteDatabaseLike {
  let chain: Promise<unknown> = Promise.resolve();
  const api: ExpoSqliteDatabaseLike = {
    execAsync: async (sql) => {
      db.exec(sql);
    },
    runAsync: async (sql, params) => db.prepare(sql).run(...(params as unknown[])),
    getFirstAsync: async <T>(sql: string, params: unknown[]) => (db.prepare(sql).get(...params) as T) ?? null,
    getAllAsync: async <T>(sql: string, params: unknown[]) => db.prepare(sql).all(...params) as T[],
    withTransactionAsync: async (task) => {
      const run = chain.then(async () => {
        db.exec('BEGIN');
        try {
          await task();
          db.exec('COMMIT');
        } catch (e) {
          db.exec('ROLLBACK');
          throw e;
        }
      });
      chain = run.catch(() => undefined);
      await run;
    },
  };
  if (opts.exclusive !== false) {
    api.withExclusiveTransactionAsync = (task) => api.withTransactionAsync(() => task(api));
  }
  return api;
}

storeConformance('sqlite (expo driver, exclusive)', async () => {
  const db = openDb();
  return {
    store: sqliteStore(expoSqliteDriver(fakeExpoDb(db)), { wal: false }),
    rows: async () => db.prepare('SELECT * FROM things ORDER BY id').all() as Array<Record<string, unknown>>,
    close: () => db.close(),
  };
});

storeConformance('sqlite (expo driver, web fallback)', async () => {
  const db = openDb();
  return {
    store: sqliteStore(expoSqliteDriver(fakeExpoDb(db, { exclusive: false })), { busyTimeoutMs: 100 }),
    rows: async () => db.prepare('SELECT * FROM things ORDER BY id').all() as Array<Record<string, unknown>>,
    close: () => db.close(),
  };
});

describe('sqlite store details', () => {
  it('rejects unsafe identifiers', async () => {
    const db = openDb();
    const store = sqliteStore(betterSqlite3Driver(db));
    await store.migrate();
    await expect(store.transaction((tx) => tx.upsert('things; DROP TABLE things', [{ id: 'a' }]))).rejects.toThrow(
      /identifier/,
    );
    await expect(store.transaction((tx) => tx.upsert('things', [{ id: 'a', 'bad col': 1 }]))).rejects.toThrow(/identifier/);
  });

  it('upserting only the key column inserts without overwriting', async () => {
    const db = openDb();
    const store = sqliteStore(betterSqlite3Driver(db));
    await store.migrate();
    await store.transaction((tx) => tx.upsert('things', [{ id: 'a', name: 'A' }]));
    await store.transaction((tx) => tx.upsert('things', [{ id: 'a' }, { id: 'b' }]));
    expect(db.prepare('SELECT id, name FROM things ORDER BY id').all()).toEqual([
      { id: 'a', name: 'A' },
      { id: 'b', name: null },
    ]);
  });

  it('turns on WAL for file databases', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { tmpdir } = await import('node:os');
    const dir = mkdtempSync(join(tmpdir(), 'sync0-'));
    const db = new Database(join(dir, 'a.db'));
    try {
      await sqliteStore(betterSqlite3Driver(db)).migrate();
      expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
      expect(db.pragma('busy_timeout', { simple: true })).toBe(5000);
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('toSqlValue normalises values', () => {
    expect(toSqlValue(undefined)).toBeNull();
    expect(toSqlValue(false)).toBe(0);
    expect(toSqlValue(new Date('2026-01-01T00:00:00Z'))).toBe('2026-01-01T00:00:00.000Z');
    expect(toSqlValue([1, 2])).toBe('[1,2]');
    const bytes = new Uint8Array([1]);
    expect(toSqlValue(bytes)).toBe(bytes);
    expect(toSqlValue(10n)).toBe(10n);
  });
});

describe('memory store extras', () => {
  it('exposes rows, a single row, meta and commit count', async () => {
    const s = memoryStore();
    await s.migrate();
    await s.transaction(async (tx) => {
      await tx.upsert('t', [{ k: 1, v: 'a' }], 'k');
      const d = tx.driver as { get(t: string, id: number): unknown; all(t: string): unknown[] };
      expect(d.get('t', 1)).toEqual({ k: 1, v: 'a' });
      expect(d.all('t')).toHaveLength(1);
      await tx.delete('t', [1]);
      expect(d.get('t', 1)).toBeUndefined();
      expect(d.all('t')).toHaveLength(0);
      await tx.upsert('t', [{ k: 2, v: 'b' }], 'k');
      await tx.setMeta('x', '1');
    });
    expect(s.row('t', 2)).toEqual({ k: 2, v: 'b' });
    expect(s.row('t', 9)).toBeUndefined();
    expect(s.rows('nope')).toEqual([]);
    expect(s.meta()).toEqual({ x: '1' });
    expect(s.commits).toBe(1);
  });
});
