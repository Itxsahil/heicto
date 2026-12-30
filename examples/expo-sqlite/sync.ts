import NetInfo from '@react-native-community/netinfo';
import type { SQLiteDatabase } from 'expo-sqlite';
import { AppState } from 'react-native';
import { createSyncEngine, defineCollection, type SyncEngine } from 'the-engine';
import { appStateEvents, netInfoStatus } from 'the-engine/react-native';
import { expoSqliteDriver, sqliteStore } from 'the-engine/store-sqlite';
import { MockServer, type MockItem } from 'the-engine/testing';

/**
 * Demo backend: an in-app mock server with 2,000 items, so the example runs
 * with no network setup. Swap `fetchPage` for a real API call when piloting.
 */
export const demoServer = new MockServer({
  items: Array.from({ length: 2000 }, (_, i) => ({ id: `t${String(i).padStart(5, '0')}`, title: `Todo ${i}`, done: i % 3 === 0 })),
  latencyMs: 80,
});

/** Save time per page, for the NFR check (under 50 ms per 100 items on a mid-range Android phone). */
export const saveTimings: number[] = [];

export async function createEngine(db: SQLiteDatabase): Promise<SyncEngine> {
  await db.execAsync(
    'CREATE TABLE IF NOT EXISTS todos (id TEXT PRIMARY KEY NOT NULL, title TEXT, done INTEGER, marker INTEGER)',
  );

  const todos = defineCollection<MockItem>({
    name: 'todos',
    key: 'id',
    strategies: ['backfill', 'delta'],
    pageSize: 100,
    fetchPage: demoServer.fetchPage,
    transform: (item) => ({ id: item.id, title: item.title, done: item.done, marker: item.marker }),
    save: async (tx, rows) => {
      const t0 = performance.now();
      await tx.upsert('todos', rows);
      saveTimings.push(performance.now() - t0);
    },
    remove: (tx, ids) => tx.delete('todos', ids),
    clear: async (tx) => {
      const conn = tx.driver as { exec(sql: string): Promise<void> };
      await conn.exec('DELETE FROM todos');
    },
  });

  return createSyncEngine({
    store: sqliteStore(expoSqliteDriver(db)),
    collections: [todos],
    network: netInfoStatus(NetInfo),
    appState: appStateEvents(AppState),
    logger: { warn: (m, d) => console.warn(m, d), info: (m) => console.log(m) },
  });
}
