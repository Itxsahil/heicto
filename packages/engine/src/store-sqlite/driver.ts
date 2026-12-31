/** One SQLite connection, or a transaction on it. */
export interface SqliteConnection {
  exec(sql: string): Promise<void>;
  run(sql: string, params: unknown[]): Promise<void>;
  get<T = Record<string, unknown>>(sql: string, params: unknown[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, params: unknown[]): Promise<T[]>;
}

/**
 * What the SQLite store needs from a driver. `exclusive` runs `fn` inside one
 * write transaction and must roll back if `fn` throws. Statements inside `fn`
 * go through the connection it is given.
 */
export interface SqliteDriver extends SqliteConnection {
  exclusive<T>(fn: (conn: SqliteConnection) => Promise<T>): Promise<T>;
}
