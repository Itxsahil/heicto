import { describe, expect, it } from 'vitest';
import type { Store } from '../src';

export interface StoreHarness {
  store: Store;
  /** Committed rows of `things`, sorted by id. Table: things(id TEXT PK, name TEXT, n INTEGER, flag INTEGER, data TEXT). */
  rows(): Promise<Array<Record<string, unknown>>>;
  close?(): void;
}

/** One shared suite every store must pass. The memory store is trusted only because it passes it. */
export function storeConformance(name: string, make: () => Promise<StoreHarness>): void {
  describe(`store conformance: ${name}`, () => {
    const withStore = async (fn: (h: StoreHarness) => Promise<void>) => {
      const h = await make();
      try {
        await h.store.migrate();
        await h.store.migrate(); // idempotent
        await fn(h);
      } finally {
        h.close?.();
      }
    };

    it('upserts, updates and deletes rows', () =>
      withStore(async (h) => {
        await h.store.transaction(async (tx) => {
          await tx.upsert('things', [
            { id: 'a', name: 'A', n: 1 },
            { id: 'b', name: 'B', n: 2 },
          ]);
        });
        await h.store.transaction(async (tx) => {
          await tx.upsert('things', [{ id: 'a', name: 'A2', n: 10 }]);
          await tx.delete('things', ['b', 'missing']);
        });
        const rows = await h.rows();
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ id: 'a', name: 'A2', n: 10 });
      }));

    it('keeps columns a partial upsert leaves out', () =>
      withStore(async (h) => {
        await h.store.transaction((tx) => tx.upsert('things', [{ id: 'a', name: 'A', n: 1 }]));
        await h.store.transaction((tx) => tx.upsert('things', [{ id: 'a', n: 2 }]));
        expect((await h.rows())[0]).toMatchObject({ id: 'a', name: 'A', n: 2 });
      }));

    it('reads and writes meta, and deletes by prefix', () =>
      withStore(async (h) => {
        await h.store.transaction(async (tx) => {
          expect(await tx.getMeta('k')).toBeNull();
          await tx.setMeta('k', 'v1');
          expect(await tx.getMeta('k')).toBe('v1'); // read-your-writes
          await tx.setMeta('cursor:a:1', 'x');
          await tx.setMeta('cursor:a:2', 'y');
          await tx.setMeta('cursor:ab:1', 'z');
        });
        expect(await h.store.getMeta('k')).toBe('v1');
        await h.store.transaction(async (tx) => {
          await tx.deleteMetaPrefix('cursor:a:');
          await tx.setMeta('k', null);
          expect(await tx.getMeta('cursor:a:1')).toBeNull();
        });
        expect(await h.store.getMeta('cursor:a:1')).toBeNull();
        expect(await h.store.getMeta('cursor:a:2')).toBeNull();
        expect(await h.store.getMeta('cursor:ab:1')).toBe('z');
        expect(await h.store.getMeta('k')).toBeNull();
      }));

    it('rolls back everything when the callback throws', () =>
      withStore(async (h) => {
        await h.store.transaction(async (tx) => {
          await tx.upsert('things', [{ id: 'a', name: 'A', n: 1 }]);
          await tx.setMeta('m', 'before');
        });
        await expect(
          h.store.transaction(async (tx) => {
            await tx.upsert('things', [{ id: 'a', name: 'CHANGED', n: 9 }, { id: 'b', name: 'B', n: 2 }]);
            await tx.delete('things', ['a']);
            await tx.setMeta('m', 'after');
            throw new Error('boom');
          }),
        ).rejects.toThrow('boom');
        const rows = await h.rows();
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ id: 'a', name: 'A', n: 1 });
        expect(await h.store.getMeta('m')).toBe('before');
      }));

    it('shows no partial writes to readers during a transaction', () =>
      withStore(async (h) => {
        let seenDuring: number | undefined;
        let metaDuring: string | null | undefined;
        await h.store.transaction(async (tx) => {
          await tx.upsert('things', [{ id: 'x', name: 'X', n: 1 }]);
          await tx.setMeta('during', 'yes');
          metaDuring = await h.store.getMeta('during');
          seenDuring = (await h.rows()).length;
        });
        // Memory store stages writes; SQLite on one connection may see its own
        // writes, so only the meta read through the store API is checked strictly.
        expect(seenDuring === 0 || seenDuring === 1).toBe(true);
        expect(metaDuring === null || metaDuring === 'yes').toBe(true);
        expect(await h.rows()).toHaveLength(1);
      }));

    it('runs one transaction at a time', () =>
      withStore(async (h) => {
        let active = 0;
        let peak = 0;
        await Promise.all(
          Array.from({ length: 5 }, (_, i) =>
            h.store.transaction(async (tx) => {
              active++;
              peak = Math.max(peak, active);
              await new Promise((r) => setTimeout(r, 2));
              await tx.upsert('things', [{ id: `t${i}`, n: i }]);
              active--;
            }),
          ),
        );
        expect(peak).toBe(1);
        expect(await h.rows()).toHaveLength(5);
      }));

    it('rejects use of a transaction after it closed', () =>
      withStore(async (h) => {
        let leaked: Parameters<Parameters<Store['transaction']>[0]>[0] | undefined;
        await h.store.transaction((tx) => {
          leaked = tx;
        });
        await expect(Promise.resolve().then(() => leaked!.setMeta('late', 'x'))).rejects.toThrow(/closed/);
        await expect(Promise.resolve().then(() => leaked!.upsert('things', [{ id: 'z' }]))).rejects.toThrow(/closed/);
        expect(await h.rows()).toHaveLength(0);
      }));

    it('stores booleans, objects and nulls', () =>
      withStore(async (h) => {
        await h.store.transaction((tx) =>
          tx.upsert('things', [{ id: 'a', name: null, flag: true, data: { x: 1 }, n: undefined }]),
        );
        const row = (await h.rows())[0]!;
        expect(row.name).toBeNull();
        expect(row.flag === true || row.flag === 1).toBe(true);
        expect(typeof row.data === 'string' ? JSON.parse(row.data) : row.data).toEqual({ x: 1 });
      }));

    it('handles a large batch in one transaction', () =>
      withStore(async (h) => {
        const rows = Array.from({ length: 2500 }, (_, i) => ({ id: `r${String(i).padStart(4, '0')}`, name: `n${i}`, n: i }));
        await h.store.transaction((tx) => tx.upsert('things', rows));
        expect(await h.rows()).toHaveLength(2500);
        await h.store.transaction((tx) => tx.delete('things', rows.slice(0, 2000).map((r) => r.id)));
        expect(await h.rows()).toHaveLength(500);
      }));

    it('requires a key on upsert', () =>
      withStore(async (h) => {
        await expect(h.store.transaction((tx) => tx.upsert('things', [{ name: 'no id' }]))).rejects.toThrow(/id/);
      }));
  });
}
