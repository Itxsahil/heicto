# sync0

Offline-first sync engine for React Native, Expo, web and Node. It keeps a
local database in step with any backend that meets a small server contract,
so apps work offline and stay fresh without hand-written sync loops.

The npm name isn't chosen yet; the package is called `the-engine` as a
placeholder (rename it in `packages/engine/package.json` and the imports).

**Status: milestone 0.1, core pull.** Pull only: backfill and delta, one
priority queue, cursors saved in the same transaction as their page, memory
and SQLite stores, change/status/progress events, start/foreground/network
triggers. Realtime (0.2), query and tombstones (0.3), push/outbox (0.4) and
React hooks (0.5) are not in 0.1.

## Layout

```
packages/engine/
  src/
    core/          types, errors, queue, cursors, collections, pipeline, strategies, engine
    util/          signals, backoff, mutex, emitter, hashing (no runtime deps)
    store-memory/  the-engine/store-memory
    store-sqlite/  the-engine/store-sqlite (driver interface, expo-sqlite, better-sqlite3)
    kv/            the-engine/kv (memory, MMKV, AsyncStorage, localStorage)
    react-native/  the-engine/react-native (NetInfo, AppState)
    testing/       the-engine/testing (mock server, invariant helpers)
  test/            unit, conformance, scenario, fuzz and process-kill tests
examples/expo-sqlite/   smallest app that syncs one collection
```

## Use

```ts
import { createSyncEngine, defineCollection } from 'the-engine';
import { expoSqliteDriver, sqliteStore } from 'the-engine/store-sqlite';
import { appStateEvents, netInfoStatus } from 'the-engine/react-native';

const orders = defineCollection<Order>({
  name: 'orders',
  key: 'id',
  scope: (ctx) => ({ tenantId: ctx.tenantId, siteId: ctx.siteId }),
  strategies: ['backfill', 'delta'],
  fetchPage: ({ strategy, cursor, limit, signal }) => api.orders.list({ strategy, cursor, limit, signal }),
  // -> { items, nextCursor, hasMore, deltaSeed? (first backfill page) }
  accept: (item, ctx) => canSee(item, ctx),
  transform: (item) => toRow(item),
  save: (tx, rows) => tx.upsert('orders', rows),
  remove: (tx, ids) => tx.delete('orders', ids),
});

const engine = createSyncEngine({
  store: sqliteStore(expoSqliteDriver(db)),
  collections: [orders],
  network: netInfoStatus(NetInfo),
  appState: appStateEvents(AppState),
});

await engine.start({ userId, tenantId, siteId });
engine.on('change', ({ collection, saved, removed }) => {/* re-read local data */});
await engine.sync('orders');                  // pull-to-refresh
await engine.setScope({ siteId: newSiteId }); // cancels and resets only collections whose scope changed
await engine.stop({ clear: true });           // logout
```

### Server contract used by 0.1

- Lists sort by a change marker plus the item id and page by "after this
  marker and id", for both directions.
- Backfill pages go newest to oldest. The first backfill page (cursor `null`)
  returns `deltaSeed`: the newest position it saw. Delta starts from there, so
  edits made during backfill are not missed. Without a seed, delta starts from
  `null` (a full oldest-first pull).
- Every change to an item moves its marker. Deletes need tombstones (0.3);
  until then, deleted items stay on the device.

## Decisions taken for 0.1

1. Cursors live in the app's database, in the engine's `_sync_meta` table, and
   commit in the same transaction as their page (FR-4). KV holds nothing that
   must agree with stored data.
2. The first backfill page returns `deltaSeed` for delta.
3. expo-sqlite is the first driver; better-sqlite3 runs the same SQLite store in
   Node for CI and the kill test.

Small changes from the plan's interface sketch:

- `WriteTx` gained `deleteMetaPrefix()` (to clear one collection's cursors) and
  `upsert`/`delete` take an optional key column.
- `Store` gained `getMeta()` so jobs read cursors without waiting on the writer.
- `SqliteDriver.exclusive(fn)` hands `fn` the transaction's connection, because
  expo-sqlite runs exclusive-transaction statements on a separate object.
- Jobs get `network()` and `write()` helpers instead of a bare signal, so a page
  holds a network slot only while fetching and then waits on the single writer.
- 408 and 429 retry, and `Retry-After` is honoured (the plan's suggested FR-5 change).

## Develop

```sh
pnpm install
cd packages/engine
pnpm typecheck
pnpm test            # unit, conformance, scenarios, 500-seed restart fuzz
pnpm test:coverage   # 90% gate on core/ and util/
pnpm test:kill       # 200 real SIGKILLs against a SQLite file (builds first)
pnpm build && pnpm size && pnpm lint:pkg
```

## Not done in 0.1 yet

- Pilot: one collection in a real app writing to a shadow table for a week.
  Waits on choosing the app (personal or company project).
- The Expo example has not been built or run on a device, so the on-device
  checks (50 ms per 100-item page, force-quit resume) are still open, and CI
  doesn't build it yet.
- No LICENSE file until it's decided who owns the project.
