import { defineCollection, type CollectionConfig } from '../src';
import { MockServer, type MockItem } from '../src/testing';

export function makeItems(n: number, prefix = 'i'): Array<{ id: string; title: string }> {
  return Array.from({ length: n }, (_, i) => ({ id: `${prefix}${String(i).padStart(5, '0')}`, title: `Item ${i}` }));
}

export function serverWith(n: number, prefix = 'i'): MockServer {
  return new MockServer({ items: makeItems(n, prefix) });
}

/** A collection that mirrors a mock server into table `table` (default: the collection name). */
export function mirrorCollection(
  server: MockServer,
  overrides: Partial<CollectionConfig<MockItem>> & { name?: string; table?: string } = {},
) {
  const { table, ...rest } = overrides;
  const name = rest.name ?? 'items';
  const t = table ?? name;
  return defineCollection<MockItem>({
    name,
    key: 'id',
    strategies: ['backfill', 'delta'],
    fetchPage: server.fetchPage,
    save: (tx, rows) => tx.upsert(t, rows),
    remove: (tx, ids) => tx.delete(t, ids),
    clear: async (tx) => {
      const driver = tx.driver as { all?: (table: string) => Array<{ id: string }> };
      if (driver.all) await tx.delete(t, driver.all(t).map((r) => r.id));
    },
    ...rest,
  });
}

/** Lets pending promise callbacks run. */
export async function flush(times = 5): Promise<void> {
  for (let i = 0; i < times; i++) await Promise.resolve();
}
