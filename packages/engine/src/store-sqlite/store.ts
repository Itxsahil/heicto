import { ConfigError } from '../core/errors';
import { META_TABLE, type Store, type WriteTx } from '../core/store';
import type { Key, Row } from '../core/types';
import type { SqliteConnection, SqliteDriver } from './driver';

export interface SqliteStoreOptions {
  /** Turn on WAL so app reads don't block on the engine's writer. Default true. */
  wal?: boolean;
  /** How long a write waits for a lock held elsewhere, in ms. Default 5000. */
  busyTimeoutMs?: number;
  /** Most bound parameters per statement. Default 999 (the oldest SQLite limit). */
  maxParams?: number;
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
function q(name: string): string {
  if (!IDENT.test(name)) throw new ConfigError(`Invalid SQL identifier "${name}"`);
  return `"${name}"`;
}

/** Turns a JS value into something every SQLite driver binds the same way. */
export function toSqlValue(v: unknown): unknown {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'bigint') return v;
  if (v instanceof Date) return v.toISOString();
  if (v instanceof Uint8Array) return v;
  return JSON.stringify(v);
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function makeTx(conn: SqliteConnection, maxParams: number, isOpen: () => boolean): WriteTx {
  const check = () => {
    if (!isOpen()) throw new Error('Transaction is closed');
  };
  return {
    driver: conn,
    async upsert(table: string, rows: Row[], keyColumn = 'id') {
      check();
      if (rows.length === 0) return;
      // Group rows by column set so a missing field never overwrites a column with NULL.
      const groups = new Map<string, { cols: string[]; rows: Row[] }>();
      for (const row of rows) {
        const cols = Object.keys(row).filter((c) => row[c] !== undefined).sort();
        if (!cols.includes(keyColumn)) throw new TypeError(`upsert into "${table}": row has no ${keyColumn}`);
        const sig = cols.join(',');
        let g = groups.get(sig);
        if (!g) {
          g = { cols, rows: [] };
          groups.set(sig, g);
        }
        g.rows.push(row);
      }
      for (const { cols, rows: groupRows } of groups.values()) {
        const colSql = cols.map(q).join(', ');
        const others = cols.filter((c) => c !== keyColumn);
        const conflict = others.length
          ? `ON CONFLICT(${q(keyColumn)}) DO UPDATE SET ${others.map((c) => `${q(c)} = excluded.${q(c)}`).join(', ')}`
          : `ON CONFLICT(${q(keyColumn)}) DO NOTHING`;
        const perStmt = Math.max(1, Math.floor(maxParams / cols.length));
        const one = `(${cols.map(() => '?').join(', ')})`;
        for (const part of chunk(groupRows, perStmt)) {
          const params: unknown[] = [];
          for (const r of part) for (const c of cols) params.push(toSqlValue(r[c]));
          await conn.run(
            `INSERT INTO ${q(table)} (${colSql}) VALUES ${part.map(() => one).join(', ')} ${conflict}`,
            params,
          );
        }
      }
    },
    async delete(table: string, ids: Key[], keyColumn = 'id') {
      check();
      for (const part of chunk(ids, maxParams)) {
        await conn.run(
          `DELETE FROM ${q(table)} WHERE ${q(keyColumn)} IN (${part.map(() => '?').join(', ')})`,
          part,
        );
      }
    },
    async getMeta(key: string) {
      check();
      const row = await conn.get<{ value: string }>(`SELECT value FROM ${META_TABLE} WHERE key = ?`, [key]);
      return row?.value ?? null;
    },
    async setMeta(key: string, value: string | null) {
      check();
      if (value === null) await conn.run(`DELETE FROM ${META_TABLE} WHERE key = ?`, [key]);
      else
        await conn.run(
          `INSERT INTO ${META_TABLE} (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
          [key, value],
        );
    },
    async deleteMetaPrefix(prefix: string) {
      check();
      await conn.run(`DELETE FROM ${META_TABLE} WHERE substr(key, 1, ?) = ?`, [prefix.length, prefix]);
    },
  };
}

/** Store backed by any SQLite driver. The engine's `_sync_meta` table lives in the app's own database. */
export function sqliteStore(driver: SqliteDriver, options: SqliteStoreOptions = {}): Store {
  const maxParams = options.maxParams ?? 999;
  return {
    async migrate() {
      if (options.wal !== false) await driver.exec('PRAGMA journal_mode = WAL');
      await driver.exec(`PRAGMA busy_timeout = ${Math.max(0, Math.floor(options.busyTimeoutMs ?? 5000))}`);
      await driver.exec(
        `CREATE TABLE IF NOT EXISTS ${META_TABLE} (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)`,
      );
    },
    async getMeta(key) {
      const row = await driver.get<{ value: string }>(`SELECT value FROM ${META_TABLE} WHERE key = ?`, [key]);
      return row?.value ?? null;
    },
    transaction<T>(fn: (tx: WriteTx) => T | Promise<T>): Promise<T> {
      return driver.exclusive(async (conn) => {
        let open = true;
        try {
          return await fn(makeTx(conn, maxParams, () => open));
        } finally {
          open = false;
        }
      });
    },
  };
}
