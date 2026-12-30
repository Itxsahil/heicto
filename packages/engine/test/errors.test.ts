import { describe, expect, it } from 'vitest';
import {
  AbortError,
  defaultClassifyError,
  getRetryAfterMs,
  getStatus,
  isAbortError,
  isNetworkError,
} from '../src';
import { abortReason, throwIfAborted } from '../src/core/errors';
import { HttpError, MockNetworkError } from '../src/testing';

describe('defaultClassifyError', () => {
  it.each([
    [500, 'retry'],
    [502, 'retry'],
    [503, 'retry'],
    [599, 'retry'],
    [408, 'retry'],
    [429, 'retry'],
    [400, 'fail'],
    [401, 'fail'],
    [403, 'fail'],
    [404, 'fail'],
    [409, 'fail'],
    [422, 'fail'],
  ] as const)('status %i -> %s', (status, expected) => {
    expect(defaultClassifyError(new HttpError(status))).toBe(expected);
    expect(defaultClassifyError({ statusCode: status })).toBe(expected);
    expect(defaultClassifyError({ response: { status } })).toBe(expected);
  });

  it('retries network errors and timeouts', () => {
    expect(defaultClassifyError(new MockNetworkError())).toBe('retry');
    expect(defaultClassifyError(new TypeError('Failed to fetch'))).toBe('retry');
    expect(defaultClassifyError(Object.assign(new Error('x'), { code: 'ECONNRESET' }))).toBe('retry');
    const t = new Error('t');
    t.name = 'TimeoutError';
    expect(defaultClassifyError(t)).toBe('retry');
    expect(defaultClassifyError(new Error('wrapper', { cause: new MockNetworkError() }))).toBe('retry');
  });

  it('fails everything else', () => {
    expect(defaultClassifyError(new Error('bug'))).toBe('fail');
    expect(defaultClassifyError('string')).toBe('fail');
    expect(defaultClassifyError(null)).toBe('fail');
    expect(isNetworkError(null)).toBe(false);
    expect(getStatus(undefined)).toBeUndefined();
  });
});

describe('getRetryAfterMs', () => {
  it('reads the common shapes', () => {
    expect(getRetryAfterMs({ retryAfterMs: 250 })).toBe(250);
    expect(getRetryAfterMs(new HttpError(429, 3))).toBe(3000);
    expect(getRetryAfterMs({ headers: { 'retry-after': '2' } })).toBe(2000);
    expect(getRetryAfterMs({ headers: new Headers({ 'Retry-After': '1' }) })).toBe(1000);
    const now = Date.parse('2026-01-01T00:00:00Z');
    expect(getRetryAfterMs({ response: { headers: { 'Retry-After': 'Thu, 01 Jan 2026 00:00:05 GMT' } } }, now)).toBe(5000);
    expect(getRetryAfterMs({ headers: { 'retry-after': 'soon' } })).toBeUndefined();
    expect(getRetryAfterMs({ headers: { 'retry-after': '' } })).toBeUndefined();
    expect(getRetryAfterMs(new Error('x'))).toBeUndefined();
    expect(getRetryAfterMs(7)).toBeUndefined();
  });
});

describe('abort helpers', () => {
  it('recognises aborts', () => {
    expect(isAbortError(new AbortError())).toBe(true);
    expect(isAbortError({ name: 'AbortError' })).toBe(true);
    expect(isAbortError(new Error('x'))).toBe(false);
    const c = new AbortController();
    throwIfAborted(c.signal);
    c.abort('plain reason');
    expect(abortReason(c.signal)).toBeInstanceOf(AbortError);
    expect(() => throwIfAborted(c.signal)).toThrow(AbortError);
    const c2 = new AbortController();
    const reason = new Error('mine');
    c2.abort(reason);
    expect(abortReason(c2.signal)).toBe(reason);
  });
});
