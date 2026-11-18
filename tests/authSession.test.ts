import { describe, expect, it } from 'vitest';
import { isNetworkError, reasonCode, sessionOutcome, sessionRetryDelay } from '../src/lib/authSession';

describe('popup and side panel session check', () => {
  it('a session is signed in', () => {
    expect(sessionOutcome({ data: { session: {} }, error: null })).toBe('signed-in');
  });
  it('no session from the server (ended, revoked, never signed in) is signed out', () => {
    expect(sessionOutcome({ data: { session: null }, error: null })).toBe('signed-out');
    expect(sessionOutcome({ data: { session: null }, error: { name: 'AuthApiError', status: 400 } })).toBe('signed-out');
  });
  it('no session because the network or server failed (worker woke offline, Wi-Fi not up) is unreachable', () => {
    expect(sessionOutcome({ data: { session: null }, error: { name: 'AuthRetryableFetchError', status: 0 } })).toBe('unreachable');
    expect(sessionOutcome({ data: { session: null }, error: { name: 'AuthUnknownError', status: 503 } })).toBe('unreachable');
    expect(isNetworkError(undefined)).toBe(false);
  });
  it('checks again soon, then every 30 s', () => {
    expect([0, 1, 2, 3, 4, 9].map(sessionRetryDelay)).toEqual([2000, 5000, 10000, 20000, 30000, 30000]);
  });
  it('logs reason codes only', () => {
    expect(reasonCode('exchange_invalid_grant')).toBe('exchange_invalid_grant');
    expect(reasonCode('a@b.com')).toBe('other');
    expect(reasonCode(null)).toBe('unknown');
  });
});
