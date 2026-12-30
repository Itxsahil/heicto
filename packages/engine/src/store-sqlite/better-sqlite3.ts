import { Mutex } from '../util/mutex';
import type { SqliteConnection, SqliteDriver } from './driver';

/** The parts of better-sqlite3's `Database` the driver uses. */
export interface BetterSqlite3DatabaseLike {
  exec(sql: string): unknown;
  prepare(sql: string): {
    run(...params: unknown[]): unknown;
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
  };
}

/**
 * better-sqlite3 driver, meant for Node tests and CI so the SQLite store runs
 * the same code as on device. Transactions use `BEGIN IMMEDIATE`; a JS mutex
 * keeps two engine transactions from interleaving on one connection.
 */
export function betterSqlite3Driver(db: BetterSqlite3DatabaseLike): SqliteDriver {
  const lock = new Mutex();
  const conn: SqliteConnection = {
    exec: async (sql) => {
      db.exec(sql);
    },
    run: async (sql, params) => {
      db.prepare(sql).run(...params);
    },
    get: async <T>(sql: string, params: unknown[]) => db.prepare(sql).get(...params) as T | undefined,
    all: async <T>(sql: string, params: unknown[]) => db.prepare(sql).all(...params) as T[],
  };
  return {
    ...conn,
    exclusive<T>(fn: (c: SqliteConnection) => Promise<T>): Promise<T> {
      return lock.run(async () => {
        db.exec('BEGIN IMMEDIATE');
        try {
          const result = await fn(conn);
          db.exec('COMMIT');
          return result;
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
      });
    },
  };
}
