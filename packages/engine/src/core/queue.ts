import { abortReason, defaultClassifyError, getRetryAfterMs, isAbortError } from './errors';
import { LANES, type ClassifyError, type Lane } from './types';
import { backoffDelay, type BackoffOptions } from '../util/backoff';
import { Mutex, Semaphore } from '../util/mutex';

export interface JobContext {
  signal: AbortSignal;
  /** Retry attempt, 0 on the first run of a page. */
  attempt: number;
  /** Holds one network slot while `fn` runs (cap from `networkConcurrency`). */
  network<T>(fn: () => Promise<T>): Promise<T>;
  /** Holds the single writer while `fn` runs (FR-2). */
  write<T>(fn: () => Promise<T>): Promise<T>;
}

export interface JobSpec {
  lane: Lane;
  /** `collection|strategy|scopeHash`. One job per key at a time; duplicates are deduped. */
  key: string;
  /** `'more'` re-queues the job for its next page. */
  run(ctx: JobContext): Promise<'done' | 'more'>;
}

export interface JobEvent {
  phase: 'start' | 'end' | 'retry' | 'fail' | 'cancel';
  key: string;
  lane: Lane;
  attempt: number;
  ms?: number;
  error?: unknown;
  /** For `retry`: the delay before the next attempt. */
  delayMs?: number;
}

export interface JobQueueOptions {
  /** Most concurrent network requests (FR-7). Default 2. */
  networkConcurrency?: number;
  /** Pause between pages of the same job, in ms (FR-7). Default 0. */
  pageThrottleMs?: number;
  classifyError?: ClassifyError;
  backoff?: BackoffOptions;
  /** Give up after this many attempts on one page. Default: never. */
  maxAttempts?: number;
  onEvent?: (e: JobEvent) => void;
  /** Called when a job hits an `'offline'` error; the queue pauses itself. */
  onOffline?: () => void;
}

export interface JobQueue {
  enqueue(spec: JobSpec): void;
  cancel(pred?: (key: string) => boolean): void;
  pause(): void;
  resume(): void;
  readonly paused: boolean;
  /** True while a job with this key is queued, running, or waiting to retry. */
  has(key: string): boolean;
  /** Keys queued, running or waiting. */
  keys(): string[];
  /** Resolves once the job with this key leaves the queue (done, failed or cancelled). */
  settled(key: string): Promise<void>;
  /** Resolves when nothing runs, nothing waits to retry, and nothing is queued (or the queue is paused). */
  idle(): Promise<void>;
  /** Resolves when every running job has returned. */
  drain(): Promise<void>;
}

type State = 'queued' | 'running' | 'waiting';
interface Entry {
  spec: JobSpec;
  state: State;
  attempt: number;
  rerun: boolean;
  controller: AbortController;
  timer?: ReturnType<typeof setTimeout>;
  cancelled: boolean;
}

export function createJobQueue(options: JobQueueOptions = {}): JobQueue {
  const cap = options.networkConcurrency ?? 2;
  const net = new Semaphore(cap);
  const writer = new Mutex();
  // One more runner than network slots, so one job can write while others fetch.
  const maxRunning = cap + 1;
  const classify = options.classifyError ?? defaultClassifyError;
  const throttle = options.pageThrottleMs ?? 0;
  const maxAttempts = options.maxAttempts ?? Infinity;

  const entries = new Map<string, Entry>();
  const lanes = new Map<Lane, string[]>(LANES.map((l) => [l, []]));
  const settledWaiters = new Map<string, Array<() => void>>();
  let idleWaiters: Array<() => void> = [];
  let drainWaiters: Array<() => void> = [];
  let running = 0;
  let paused = false;

  const emit = (e: JobEvent) => {
    try {
      options.onEvent?.(e);
    } catch {
      /* observers never break the queue */
    }
  };

  const isIdle = () => {
    if (running > 0) return false;
    for (const e of entries.values()) {
      if (e.state === 'waiting') return false;
      if (e.state === 'queued' && !paused) return false;
    }
    return true;
  };

  const checkWaiters = () => {
    if (running === 0 && drainWaiters.length) {
      const w = drainWaiters;
      drainWaiters = [];
      w.forEach((f) => f());
    }
    if (idleWaiters.length && isIdle()) {
      const w = idleWaiters;
      idleWaiters = [];
      w.forEach((f) => f());
    }
  };

  const finish = (entry: Entry) => {
    const key = entry.spec.key;
    if (entries.get(key) !== entry) return;
    entries.delete(key);
    const w = settledWaiters.get(key);
    if (w) {
      settledWaiters.delete(key);
      w.forEach((f) => f());
    }
  };

  const pushLane = (entry: Entry, front = false) => {
    entry.state = 'queued';
    const lane = lanes.get(entry.spec.lane)!;
    if (front) lane.unshift(entry.spec.key);
    else lane.push(entry.spec.key);
  };

  const next = (): Entry | undefined => {
    for (const lane of LANES) {
      const keys = lanes.get(lane)!;
      while (keys.length) {
        const key = keys.shift()!;
        const e = entries.get(key);
        if (e && e.state === 'queued' && !e.cancelled) return e;
      }
    }
    return undefined;
  };

  const pump = () => {
    while (!paused && running < maxRunning) {
      const entry = next();
      if (!entry) break;
      void runEntry(entry);
    }
    checkWaiters();
  };

  async function runEntry(entry: Entry): Promise<void> {
    entry.state = 'running';
    running++;
    const { spec } = entry;
    const started = Date.now();
    emit({ phase: 'start', key: spec.key, lane: spec.lane, attempt: entry.attempt });
    const signal = entry.controller.signal;
    const ctx: JobContext = {
      signal,
      attempt: entry.attempt,
      network: (fn) => net.run(() => (signal.aborted ? Promise.reject(abortReason(signal)) : fn())),
      write: (fn) => writer.run(() => (signal.aborted ? Promise.reject(abortReason(signal)) : fn())),
    };
    try {
      const result = await spec.run(ctx);
      if (entry.cancelled) return;
      emit({ phase: 'end', key: spec.key, lane: spec.lane, attempt: entry.attempt, ms: Date.now() - started });
      entry.attempt = 0;
      if (result === 'more') {
        if (throttle > 0) {
          entry.state = 'waiting';
          entry.timer = setTimeout(() => {
            entry.timer = undefined;
            if (!entry.cancelled) {
              pushLane(entry);
              pump();
            }
          }, throttle);
        } else {
          pushLane(entry);
        }
      } else if (entry.rerun) {
        entry.rerun = false;
        pushLane(entry);
      } else {
        finish(entry);
      }
    } catch (err) {
      if (entry.cancelled || (signal.aborted && isAbortError(err)) || signal.aborted) {
        return;
      }
      const cls = isAbortError(err) ? 'fail' : classify(err);
      if (cls === 'offline') {
        pushLane(entry, true);
        paused = true;
        options.onOffline?.();
      } else if (cls === 'retry' && entry.attempt + 1 < maxAttempts) {
        const delay = Math.max(getRetryAfterMs(err) ?? 0, backoffDelay(entry.attempt, options.backoff));
        emit({ phase: 'retry', key: spec.key, lane: spec.lane, attempt: entry.attempt, error: err, delayMs: delay });
        entry.attempt++;
        entry.state = 'waiting';
        entry.timer = setTimeout(() => {
          entry.timer = undefined;
          if (!entry.cancelled) {
            pushLane(entry);
            pump();
          }
        }, delay);
      } else {
        emit({ phase: 'fail', key: spec.key, lane: spec.lane, attempt: entry.attempt, error: err, ms: Date.now() - started });
        if (entry.rerun) {
          // A newer request came in while this one failed: give it one fresh try.
          entry.rerun = false;
          entry.attempt = 0;
          pushLane(entry);
        } else {
          finish(entry);
        }
      }
    } finally {
      running--;
      if (entry.cancelled) finish(entry);
      pump();
    }
  }

  return {
    enqueue(spec) {
      const existing = entries.get(spec.key);
      if (existing && !existing.cancelled) {
        if (existing.state === 'running') existing.rerun = true;
        else if (existing.state === 'waiting' && existing.attempt > 0) {
          // A fresh request beats waiting out a long backoff.
          clearTimeout(existing.timer);
          existing.timer = undefined;
          pushLane(existing);
          pump();
        }
        return;
      }
      const entry: Entry = {
        spec,
        state: 'queued',
        attempt: 0,
        rerun: false,
        controller: new AbortController(),
        cancelled: false,
      };
      entries.set(spec.key, entry);
      pushLane(entry);
      pump();
    },

    cancel(pred) {
      for (const [key, e] of [...entries]) {
        if (pred && !pred(key)) continue;
        e.cancelled = true;
        if (e.timer) clearTimeout(e.timer);
        e.controller.abort();
        emit({ phase: 'cancel', key, lane: e.spec.lane, attempt: e.attempt });
        // Running entries finish in their own finally block.
        if (e.state !== 'running') finish(e);
      }
      checkWaiters();
    },

    pause() {
      paused = true;
      checkWaiters();
    },

    resume() {
      paused = false;
      pump();
    },

    get paused() {
      return paused;
    },

    has(key) {
      const e = entries.get(key);
      return Boolean(e && !e.cancelled);
    },

    keys() {
      return [...entries].filter(([, e]) => !e.cancelled).map(([k]) => k);
    },

    settled(key) {
      if (!entries.has(key)) return Promise.resolve();
      return new Promise((resolve) => {
        const list = settledWaiters.get(key) ?? [];
        list.push(resolve);
        settledWaiters.set(key, list);
      });
    },

    idle() {
      if (isIdle()) return Promise.resolve();
      return new Promise((resolve) => idleWaiters.push(resolve));
    },

    drain() {
      if (running === 0) return Promise.resolve();
      return new Promise((resolve) => drainWaiters.push(resolve));
    },
  };
}

