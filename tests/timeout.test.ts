import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TimeoutError, withTimeout } from '../src/lib/timeout';
import { deriveView } from '../src/sync/view';

describe('withTimeout', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('passes a result through in time', async () => {
    await expect(withTimeout(Promise.resolve(7), 1000, 'x')).resolves.toBe(7);
  });

  it('gives up on a step that never finishes', async () => {
    const stuck = withTimeout(new Promise(() => {}), 1000, 'session');
    vi.advanceTimersByTime(1000);
    await expect(stuck).rejects.toBeInstanceOf(TimeoutError);
  });

  it('passes a failure through as it is', async () => {
    await expect(withTimeout(Promise.reject(new Error('boom')), 1000, 'x')).rejects.toThrow('boom');
  });
});

describe('a session read that never finishes', () => {
  it('shows the error screen (Try again), not an endless loading screen', () => {
    const base = { configured: true, user: undefined, data: null, loading: false, failed: false, offline: false };
    expect(deriveView(base).kind).toBe('loading');
    expect(deriveView({ ...base, sessionStuck: true })).toEqual({ kind: 'error', user: null, offline: false });
  });
});
