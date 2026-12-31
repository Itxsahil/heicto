import { describe, expect, it } from 'vitest';
import { ConfigError, defineCollection, hashScope } from '../src';

const base = {
  name: 'orders',
  key: 'id' as const,
  strategies: ['backfill', 'delta'] as const,
  fetchPage: async () => ({ items: [], nextCursor: null, hasMore: false }),
  save: () => {},
  remove: () => {},
};

describe('defineCollection', () => {
  it('accepts a valid config and fills defaults', () => {
    const c = defineCollection<{ id: string }>(base);
    expect(c.pageSize).toBe(100);
    expect(c.has('delta')).toBe(true);
    expect(c.getKey({ id: 'a' })).toBe('a');
    expect(c.scopeFor({ anything: 1 })).toEqual({});
    expect(Object.isFrozen(c)).toBe(true);
    const fnKey = defineCollection<{ code: number }>({ ...base, key: (i) => i.code, strategies: ['delta'] });
    expect(fnKey.getKey({ code: 7 })).toBe(7);
    expect(fnKey.has('backfill')).toBe(false);
  });

  it.each([
    [{ name: '' }, /name/],
    [{ name: 'has space' }, /name/],
    [{ name: 'a:b' }, /name/],
    [{ key: 5 }, /key/],
    [{ key: '' }, /key/],
    [{ strategies: [] }, /strategies/],
    [{ strategies: ['tombstones'] }, /unknown strategy "tombstones"/],
    [{ strategies: ['delta', 'delta'] }, /repeat/],
    [{ fetchPage: undefined }, /fetchPage/],
    [{ save: 'x' }, /save/],
    [{ remove: null }, /remove/],
    [{ accept: 1 }, /accept/],
    [{ pageSize: 0 }, /pageSize/],
    [{ pageSize: 1.5 }, /pageSize/],
    [{ pageSize: 20_000 }, /pageSize/],
  ])('rejects bad config %j with a clear message', (patch, message) => {
    expect(() => defineCollection({ ...base, ...(patch as object) } as never)).toThrow(ConfigError);
    expect(() => defineCollection({ ...base, ...(patch as object) } as never)).toThrow(message);
  });

  it('rejects a missing config and items without a key', () => {
    expect(() => defineCollection(undefined as never)).toThrow(/config object/);
    const c = defineCollection<{ id?: string }>(base as never);
    expect(() => c.getKey({})).toThrow(/no usable key/);
  });

  it('same scope always gives the same hash', () => {
    const c = defineCollection({ ...base, scope: (ctx) => ({ tenant: ctx.tenant as string, site: ctx.site as string }) });
    const h1 = c.scopeHash({ tenant: 't', site: 's', other: 1 });
    const h2 = c.scopeHash({ site: 's', tenant: 't', other: 2 });
    expect(h1).toBe(h2);
    expect(c.scopeHash({ tenant: 't', site: 'x' })).not.toBe(h1);
    expect(hashScope({ a: 1, b: 2 })).toBe(hashScope({ b: 2, a: 1 }));
  });
});
