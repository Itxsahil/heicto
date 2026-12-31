import { describe, expect, it, vi } from 'vitest';
import { backoffDelay, linkSignals, Mutex, Semaphore, sleep } from '../src';
import { Emitter, canonicalJson, hashString, raceAbort } from '../src/util';
import { seededRandom } from '../src/testing';

describe('backoffDelay', () => {
  it('stays within bounds over 10,000 draws', () => {
    const rnd = seededRandom(42);
    for (let i = 0; i < 10_000; i++) {
      const attempt = i % 40;
      const d = backoffDelay(attempt, { random: rnd });
      const cap = Math.min(300_000, 1000 * 2 ** attempt);
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThanOrEqual(cap);
    }
  });
  it('grows with attempts and respects options', () => {
    expect(backoffDelay(0, { random: () => 1 })).toBe(1000);
    expect(backoffDelay(3, { random: () => 1 })).toBe(8000);
    expect(backoffDelay(50, { random: () => 1 })).toBe(300_000);
    expect(backoffDelay(2, { baseMs: 10, maxMs: 25, random: () => 1 })).toBe(25);
    expect(backoffDelay(0, { random: () => 0 })).toBe(100);
    expect(backoffDelay(-3, { random: () => 1 })).toBe(1000);
  });
});

describe('Mutex', () => {
  it('is fair (FIFO)', async () => {
    const m = new Mutex();
    const order: number[] = [];
    const release = await m.lock();
    const waits = [1, 2, 3, 4].map((n) => m.run(async () => void order.push(n)));
    expect(m.waiting).toBe(4);
    expect(m.isLocked).toBe(true);
    release();
    release(); // double release is a no-op
    await Promise.all(waits);
    expect(order).toEqual([1, 2, 3, 4]);
    expect(m.isLocked).toBe(false);
  });
  it('releases when fn throws', async () => {
    const m = new Mutex();
    await expect(m.run(() => Promise.reject(new Error('x')))).rejects.toThrow('x');
    expect(m.isLocked).toBe(false);
  });
});

describe('Semaphore', () => {
  it('caps concurrency in FIFO order', async () => {
    const s = new Semaphore(2);
    let active = 0;
    let peak = 0;
    const order: number[] = [];
    await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        s.run(async () => {
          active++;
          peak = Math.max(peak, active);
          order.push(n);
          await new Promise((r) => setTimeout(r, 2));
          active--;
        }),
      ),
    );
    expect(peak).toBe(2);
    expect(order).toEqual([1, 2, 3, 4, 5]);
    expect(s.inUse).toBe(0);
    expect(() => new Semaphore(0)).toThrow(RangeError);
  });
});

describe('linkSignals', () => {
  it('aborts when any parent aborts', () => {
    const a = new AbortController();
    const b = new AbortController();
    const linked = linkSignals(a.signal, undefined, b.signal);
    expect(linked.signal.aborted).toBe(false);
    b.abort('why');
    expect(linked.signal.aborted).toBe(true);
    expect(linked.signal.reason).toBe('why');
  });
  it('starts aborted if a parent already is', () => {
    const a = new AbortController();
    a.abort();
    expect(linkSignals(a.signal).signal.aborted).toBe(true);
  });
  it('dispose detaches from parents; abort() aborts directly', () => {
    const a = new AbortController();
    const linked = linkSignals(a.signal);
    linked.dispose();
    a.abort();
    expect(linked.signal.aborted).toBe(false);
    const l2 = linkSignals();
    l2.abort();
    expect(l2.signal.aborted).toBe(true);
  });
});

describe('sleep and raceAbort', () => {
  it('sleep resolves, or rejects on abort', async () => {
    vi.useFakeTimers();
    try {
      const p = sleep(100);
      await vi.advanceTimersByTimeAsync(100);
      await expect(p).resolves.toBeUndefined();
      const c = new AbortController();
      const p2 = sleep(1000, c.signal);
      c.abort();
      await expect(p2).rejects.toThrow();
      await expect(sleep(5, c.signal)).rejects.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });
  it('raceAbort follows the promise unless aborted', async () => {
    const c = new AbortController();
    await expect(raceAbort(Promise.resolve(1), c.signal)).resolves.toBe(1);
    await expect(raceAbort(Promise.reject(new Error('e')), c.signal)).rejects.toThrow('e');
    const pending = raceAbort(new Promise(() => {}), c.signal);
    c.abort();
    await expect(pending).rejects.toThrow();
    await expect(raceAbort(Promise.resolve(1), c.signal)).rejects.toThrow();
  });
});

describe('Emitter', () => {
  it('delivers, unsubscribes, and isolates throwing handlers', () => {
    const errors: unknown[] = [];
    const e = new Emitter<{ a: number }>((err) => errors.push(err));
    const got: number[] = [];
    e.on('a', () => {
      throw new Error('boom');
    });
    const off = e.on('a', (n) => got.push(n));
    e.emit('a', 1);
    off();
    e.emit('a', 2);
    expect(got).toEqual([1]);
    expect(errors).toHaveLength(2);
    e.clear();
    e.emit('a', 3);
    expect(errors).toHaveLength(2);
  });
});

describe('hashing', () => {
  it('canonical JSON ignores key order and undefined', () => {
    expect(canonicalJson({ b: 1, a: [1, { d: 2, c: undefined }] })).toBe('{"a":[1,{"d":2}],"b":1}');
    expect(canonicalJson(undefined)).toBe('null');
    expect(hashString('abc')).toBe(hashString('abc'));
    expect(hashString('abc')).not.toBe(hashString('abd'));
    expect(hashString('abc')).toHaveLength(14);
  });
});
