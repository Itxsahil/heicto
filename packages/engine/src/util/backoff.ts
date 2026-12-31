export interface BackoffOptions {
  /** First delay cap in ms. Default 1 s. */
  baseMs?: number;
  /** Largest delay in ms. Default 5 min. */
  maxMs?: number;
  /** Random source in [0, 1). */
  random?: () => number;
}

/**
 * Exponential backoff with full jitter: a random delay in [0, min(max, base * 2^attempt)].
 * `attempt` starts at 0 for the first retry.
 */
export function backoffDelay(attempt: number, opts: BackoffOptions = {}): number {
  const base = opts.baseMs ?? 1000;
  const max = opts.maxMs ?? 300_000;
  const random = opts.random ?? Math.random;
  const exp = Math.min(max, base * 2 ** Math.min(Math.max(0, attempt), 30));
  // Keep at least a little delay so a hot error loop can't spin.
  const floor = Math.min(base, exp) / 10;
  return Math.round(floor + random() * (exp - floor));
}
