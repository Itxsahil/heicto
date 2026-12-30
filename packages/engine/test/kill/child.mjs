// Child process for the kill test: syncs a deterministic mock server into a
// SQLite file through the real engine, until killed or done.
import Database from 'better-sqlite3';
import { createSyncEngine, defineCollection } from '../../dist/index.js';
import { betterSqlite3Driver, sqliteStore } from '../../dist/store-sqlite/index.js';
import { MockServer } from '../../dist/testing/index.js';

const [dbPath, nStr, pageStr] = process.argv.slice(2);
const n = Number(nStr);
const pageSize = Number(pageStr);

const items = Array.from({ length: n }, (_, i) => ({ id: `i${String(i).padStart(5, '0')}`, title: `Item ${i}` }));
const server = new MockServer({ items, latencyMs: 2 });

const db = new Database(dbPath);
db.exec('CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, title TEXT, marker INTEGER)');
const store = sqliteStore(betterSqlite3Driver(db));

const items$ = defineCollection({
  name: 'items',
  key: 'id',
  strategies: ['backfill', 'delta'],
  pageSize,
  fetchPage: server.fetchPage,
  transform: (i) => ({ id: i.id, title: i.title, marker: i.marker }),
  save: async (tx, rows) => {
    // Split the write so a kill can land between statements of one transaction.
    const half = Math.ceil(rows.length / 2);
    await tx.upsert('items', rows.slice(0, half));
    await new Promise((r) => setImmediate(r));
    await tx.upsert('items', rows.slice(half));
  },
  remove: (tx, ids) => tx.delete('items', ids),
});

const engine = createSyncEngine({ store, collections: [items$] });
await engine.start();
await engine.idle();
process.stdout.write('done\n');
db.close();
