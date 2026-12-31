import type { ErrorClass } from './types';

/** Base class for errors the engine raises itself. */
export class SyncError extends Error {
  override name = 'SyncError';
}

/** A collection or engine option is invalid. Thrown at define/create time. */
export class ConfigError extends SyncError {
  override name = 'ConfigError';
}

/** The server returned a page that breaks the contract (for example `hasMore` with no cursor). */
export class ContractError extends SyncError {
  override name = 'ContractError';
}

/** Thrown when a job's signal aborts. Hermes may lack DOMException, so this is our own. */
export class AbortError extends Error {
  override name = 'AbortError';
  constructor(message = 'The operation was aborted') {
    super(message);
  }
}

export function isAbortError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    ((err as { name?: unknown }).name === 'AbortError' || err instanceof AbortError)
  );
}

/** Abort reason for a signal, normalised to an Error. */
export function abortReason(signal: AbortSignal): Error {
  const r: unknown = signal.reason;
  return r instanceof Error ? r : new AbortError();
}

export function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw abortReason(signal);
}

/** Reads an HTTP status from common error shapes: `status`, `statusCode`, `response.status`. */
export function getStatus(err: unknown): number | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const e = err as { status?: unknown; statusCode?: unknown; response?: { status?: unknown } };
  const s = e.status ?? e.statusCode ?? e.response?.status;
  return typeof s === 'number' ? s : undefined;
}

const NETWORK_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ETIMEDOUT',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'EPIPE',
  'UND_ERR_SOCKET',
  'UND_ERR_CONNECT_TIMEOUT',
]);
const NETWORK_MESSAGES = /network request failed|failed to fetch|network ?error|load failed|fetch failed/i;

/** True for errors that mean the request never got an HTTP answer. */
export function isNetworkError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const e = err as { name?: unknown; code?: unknown; message?: unknown; cause?: unknown };
  if (e.name === 'NetworkError' || e.name === 'TimeoutError') return true;
  if (typeof e.code === 'string' && NETWORK_CODES.has(e.code)) return true;
  if (typeof e.message === 'string' && NETWORK_MESSAGES.test(e.message) && getStatus(err) === undefined) return true;
  if (e.cause && e.cause !== err) return isNetworkError(e.cause);
  return false;
}

/**
 * Default classifier. Network errors, timeouts, 5xx, 408 and 429 retry;
 * other 4xx and anything else (bugs, contract errors) fail the job.
 */
export function defaultClassifyError(err: unknown): ErrorClass {
  const status = getStatus(err);
  if (status !== undefined) {
    if (status >= 500 || status === 408 || status === 429) return 'retry';
    return 'fail';
  }
  if (isNetworkError(err)) return 'retry';
  return 'fail';
}

/**
 * Delay the server asked for, in ms. Reads `retryAfterMs`, `retryAfter` (seconds),
 * or a `Retry-After` header (seconds or HTTP date).
 */
export function getRetryAfterMs(err: unknown, now: number = Date.now()): number | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const e = err as {
    retryAfterMs?: unknown;
    retryAfter?: unknown;
    headers?: unknown;
    response?: { headers?: unknown };
  };
  if (typeof e.retryAfterMs === 'number' && e.retryAfterMs >= 0) return e.retryAfterMs;
  if (typeof e.retryAfter === 'number' && e.retryAfter >= 0) return e.retryAfter * 1000;
  const headers = e.headers ?? e.response?.headers;
  let raw: unknown;
  if (headers && typeof (headers as { get?: unknown }).get === 'function') {
    raw = (headers as { get(n: string): unknown }).get('retry-after');
  } else if (headers && typeof headers === 'object') {
    const h = headers as Record<string, unknown>;
    raw = h['retry-after'] ?? h['Retry-After'];
  }
  if (typeof raw !== 'string' || raw.trim() === '') return undefined;
  const secs = Number(raw);
  if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
  const at = Date.parse(raw);
  return Number.isNaN(at) ? undefined : Math.max(0, at - now);
}
