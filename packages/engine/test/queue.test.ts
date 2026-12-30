import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createJobQueue, type JobEvent, type JobSpec, type Lane } from '../src';
import { HttpError, MockNetworkError } from '../src/testing';

function deferred<T = void>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((r, j) => {
    resolve = r;
    reject = j;
  });
  return { promise, resolve, reject };
}

const job = (key: string, lane: Lane, run: JobSpec['run']): JobSpec => ({ key, lane, run });

describe('job queue', () => {
  it('runs lanes in priority order, FIFO within a lane', async () => {
    const q = createJobQueue({ networkConcurrency: 1 });
    const order: string[] = [];
    const gate = deferred();
    q.pause();
    for (const [k, lane] of [
      ['b1', 'backfill'],
      ['d1', 'delta'],
      ['b2', 'backfill'],
      ['q1', 'query'],
      ['p1', 'push'],
      ['t1', 'tombstones'],
      ['d2', 'delta'],
    ] as const) {
      q.enqueue(job(k, lane, async (ctx) => (await ctx.network(async () => void order.push(k)), 'done')));
    }
    expect(q.paused).toBe(true);
    await q.idle(); // paused with queued work counts as idle
    q.resume();
    gate.resolve();
    await q.idle();
    expect(order).toEqual(['q1', 'p1', 'd1', 'd2', 't1', 'b1', 'b2']);
  });

  it('dedupes: a key already queued is ignored, a running key gets at most one rerun', async () => {
    const q = createJobQueue();
    let runs = 0;
    const gate = deferred();
    const spec = job('k', 'delta', async () => {
      runs++;
      if (runs === 1) await gate.promise;
      return 'done';
    });
    q.enqueue(spec);
    for (let i = 0; i < 4; i++) q.enqueue(spec);
    expect(q.has('k')).toBe(true);
    gate.resolve();
    await q.idle();
    expect(runs).toBe(2);
    expect(q.has('k')).toBe(false);

    const q2 = createJobQueue();
    let runs2 = 0;
    q2.pause();
    for (let i = 0; i < 5; i++) q2.enqueue(job('k', 'delta', async () => (runs2++, 'done')));
    q2.resume();
    await q2.idle();
    expect(runs2).toBe(1);
  });

  it("re-queues on 'more' and interleaves other keys of the same lane", async () => {
    const q = createJobQueue({ networkConcurrency: 1 });
    const order: string[] = [];
    let a = 0;
    let b = 0;
    q.pause();
    q.enqueue(job('a', 'backfill', async () => (order.push(`a${a}`), ++a < 3 ? 'more' : 'done')));
    q.enqueue(job('b', 'backfill', async () => (order.push(`b${b}`), ++b < 2 ? 'more' : 'done')));
    q.resume();
    await q.idle();
    expect(order).toContain('a2');
    expect(order).toContain('b1');
    expect(order.indexOf('b0')).toBeLessThan(order.indexOf('a2'));
  });

  it('never runs more than the network cap at once, and one writer', async () => {
    const q = createJobQueue({ networkConcurrency: 2 });
    let net = 0;
    let netPeak = 0;
    let writes = 0;
    let writePeak = 0;
    let concurrentRuns = 0;
    let runPeak = 0;
    for (let i = 0; i < 10; i++) {
      q.enqueue(
        job(`k${i}`, 'backfill', async (ctx) => {
          concurrentRuns++;
          runPeak = Math.max(runPeak, concurrentRuns);
          await ctx.network(async () => {
            net++;
            netPeak = Math.max(netPeak, net);
            await new Promise((r) => setTimeout(r, 3));
            net--;
          });
          await ctx.write(async () => {
            writes++;
            writePeak = Math.max(writePeak, writes);
            await new Promise((r) => setTimeout(r, 2));
            writes--;
          });
          concurrentRuns--;
          return 'done';
        }),
      );
    }
    await q.idle();
    expect(netPeak).toBe(2);
    expect(writePeak).toBe(1);
    expect(runPeak).toBeLessThanOrEqual(3);
  });

  it('cancel aborts running jobs and drops queued ones', async () => {
    const q = createJobQueue({ networkConcurrency: 1 });
    const events: JobEvent[] = [];
    const q2 = createJobQueue({ networkConcurrency: 1, onEvent: (e) => events.push(e) });
    let sawAbort = false;
    q2.enqueue(
      job('x|delta', 'delta', (ctx) => new Promise((_, reject) => ctx.signal.addEventListener('abort', () => {
        sawAbort = true;
        reject(new Error('aborted'));
      }))),
    );
    q2.enqueue(job('y|delta', 'delta', async () => 'done'));
    q2.enqueue(job('x|backfill', 'backfill', async () => 'done'));
    const settled = q2.settled('x|delta');
    q2.cancel((k) => k.startsWith('x|'));
    await settled;
    await q2.idle();
    expect(sawAbort).toBe(true);
    expect(events.filter((e) => e.phase === 'cancel').map((e) => e.key).sort()).toEqual(['x|backfill', 'x|delta']);
    expect(events.some((e) => e.phase === 'end' && e.key === 'y|delta')).toBe(true);
    expect(events.some((e) => e.phase === 'fail')).toBe(false);
    q.cancel();
    await q.drain();
    expect(await Promise.race([q.settled('nope'), Promise.resolve('x')])).toBeUndefined();
  });

  it('a job enqueued again after cancel is a fresh job', async () => {
    const q = createJobQueue();
    const gate = deferred();
    let second = false;
    q.enqueue(
      job('k', 'delta', (ctx) => new Promise((_, reject) => ctx.signal.addEventListener('abort', () => reject(new Error('x'))))),
    );
    q.cancel();
    q.enqueue(job('k', 'delta', async () => {
      second = true;
      await gate.promise;
      return 'done';
    }));
    await Promise.resolve();
    expect(q.has('k')).toBe(true);
    gate.resolve();
    await q.idle();
    expect(second).toBe(true);
    expect(q.keys()).toEqual([]);
  });

  it('network() and write() refuse to start once aborted', async () => {
    const q = createJobQueue();
    let netRan = false;
    q.enqueue(
      job('k', 'delta', async (ctx) => {
        q.cancel();
        await ctx.network(async () => {
          netRan = true;
        });
        return 'done';
      }),
    );
    await q.idle();
    expect(netRan).toBe(false);
    let wrote = false;
    q.enqueue(
      job('w', 'delta', async (ctx) => {
        q.cancel();
        await ctx.write(async () => {
          wrote = true;
        });
        return 'done';
      }),
    );
    await q.idle();
    expect(wrote).toBe(false);
  });

  it("'offline' errors pause the queue and keep the job at the front", async () => {
    let offline = 0;
    const q = createJobQueue({
      classifyError: () => 'offline',
      onOffline: () => offline++,
    });
    let runs = 0;
    q.enqueue(job('k', 'delta', async () => {
      runs++;
      if (runs === 1) throw new MockNetworkError();
      return 'done';
    }));
    await q.idle();
    expect(q.paused).toBe(true);
    expect(offline).toBe(1);
    expect(q.has('k')).toBe(true);
    q.resume();
    await q.idle();
    expect(runs).toBe(2);
  });

  it('throttles between pages', async () => {
    vi.useFakeTimers();
    try {
      const q = createJobQueue({ pageThrottleMs: 500 });
      let pages = 0;
      q.enqueue(job('k', 'backfill', async () => (++pages < 3 ? 'more' : 'done')));
      await vi.advanceTimersByTimeAsync(0);
      expect(pages).toBe(1);
      await vi.advanceTimersByTimeAsync(499);
      expect(pages).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(pages).toBe(2);
      q.cancel();
      await vi.advanceTimersByTimeAsync(1000);
      expect(pages).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  describe('retries (fake timers)', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('500, then 500, then 200: two retries with growing delay', async () => {
      const events: JobEvent[] = [];
      const q = createJobQueue({ backoff: { random: () => 1 }, onEvent: (e) => events.push(e) });
      const answers = [new HttpError(500), new HttpError(500)];
      let calls = 0;
      q.enqueue(job('k', 'delta', async () => {
        calls++;
        const e = answers.shift();
        if (e) throw e;
        return 'done';
      }));
      await vi.advanceTimersByTimeAsync(0);
      expect(calls).toBe(1);
      await vi.advanceTimersByTimeAsync(999);
      expect(calls).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(calls).toBe(2);
      await vi.advanceTimersByTimeAsync(1999);
      expect(calls).toBe(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(calls).toBe(3);
      const retries = events.filter((e) => e.phase === 'retry');
      expect(retries.map((e) => e.delayMs)).toEqual([1000, 2000]);
      expect(events.at(-1)?.phase).toBe('end');
    });

    it('401 fails without retry; Retry-After is honoured', async () => {
      const events: JobEvent[] = [];
      const q = createJobQueue({ backoff: { random: () => 0 }, onEvent: (e) => events.push(e) });
      q.enqueue(job('a', 'delta', async () => {
        throw new HttpError(401);
      }));
      await vi.advanceTimersByTimeAsync(0);
      expect(events.map((e) => e.phase)).toEqual(['start', 'fail']);

      let calls = 0;
      q.enqueue(job('b', 'delta', async () => {
        if (++calls === 1) throw new HttpError(429, 30);
        return 'done';
      }));
      await vi.advanceTimersByTimeAsync(29_999);
      expect(calls).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(calls).toBe(2);
    });

    it('a new request skips a long backoff wait; maxAttempts gives up', async () => {
      const q = createJobQueue({ backoff: { random: () => 1 }, maxAttempts: 2 });
      let calls = 0;
      const spec = job('k', 'delta', async () => {
        calls++;
        throw new HttpError(503);
      });
      q.enqueue(spec);
      await vi.advanceTimersByTimeAsync(0);
      expect(calls).toBe(1);
      q.enqueue(spec); // pull-to-refresh while waiting
      await vi.advanceTimersByTimeAsync(0);
      expect(calls).toBe(2);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(calls).toBe(2);
      expect(q.has('k')).toBe(false);
    });

    it('a failure with a pending rerun gets one fresh try', async () => {
      const q = createJobQueue();
      const gate = deferred();
      let calls = 0;
      const spec = job('k', 'delta', async () => {
        calls++;
        if (calls === 1) {
          await gate.promise;
          throw new HttpError(400);
        }
        return 'done';
      });
      q.enqueue(spec);
      await vi.advanceTimersByTimeAsync(0);
      q.enqueue(spec);
      gate.resolve();
      await vi.advanceTimersByTimeAsync(0);
      expect(calls).toBe(2);
    });
  });

  it('observer errors never break the queue', async () => {
    const q = createJobQueue({
      onEvent: () => {
        throw new Error('observer');
      },
    });
    let ran = false;
    q.enqueue(job('k', 'delta', async () => ((ran = true), 'done')));
    await q.idle();
    expect(ran).toBe(true);
  });
});
