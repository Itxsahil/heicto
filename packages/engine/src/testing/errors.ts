/** HTTP-style error the mock server throws; the default classifier reads `status`. */
export class HttpError extends Error {
  override name = 'HttpError';
  constructor(
    readonly status: number,
    readonly retryAfter?: number,
  ) {
    super(`HTTP ${status}`);
  }
}

/** What a failed fetch throws in browsers and React Native. */
export class MockNetworkError extends TypeError {
  override name = 'TypeError';
  constructor() {
    super('Network request failed');
  }
}

/** Seeded PRNG (mulberry32) so fuzz runs are repeatable. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
