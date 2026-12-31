import type { SqliteConnection, SqliteDriver } from './driver';

type Params = unknown[];

/** The parts of expo-sqlite's `SQLiteDatabase` the driver uses (SDK 51+). */
export interface ExpoSqliteDatabaseLike {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, params: Params): Promise<unknown>;
  getFirstAsync<T>(source: string, params: Params): Promise<T | null>;
  getAllAsync<T>(source: string, params: Params): Promise<T[]>;
  withExclusiveTransactionAsync?(task: (txn: ExpoSqliteDatabaseLike) => Promise<void>): Promise<void>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
}

function connection(db: ExpoSqliteDatabaseLike): SqliteConnection {
  return {
    exec: (sql) => db.execAsync(sql),
    run: async (sql, params) => {
      await db.runAsync(sql, params as Params);
    },
    get: async <T>(sql: string, params: unknown[]) => (await db.getFirstAsync<T>(sql, params as Params)) ?? undefined,
    all: <T>(sql: string, params: unknown[]) => db.getAllAsync<T>(sql, params as Params),
  };
}

/**
 * expo-sqlite driver. Uses `withExclusiveTransactionAsync` so other writes on the
 * same database can't slip into the engine's transaction. On web, where that
 * method is missing, it falls back to `withTransactionAsync`.
 */
export function expoSqliteDriver(db: ExpoSqliteDatabaseLike): SqliteDriver {
  return {
    ...connection(db),
    async exclusive<T>(fn: (conn: SqliteConnection) => Promise<T>): Promise<T> {
      let result!: T;
      if (db.withExclusiveTransactionAsync) {
        await db.withExclusiveTransactionAsync(async (txn) => {
          result = await fn(connection(txn));
        });
      } else {
        await db.withTransactionAsync(async () => {
          result = await fn(connection(db));
        });
      }
      return result;
    },
  };
}
