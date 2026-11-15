import { describe, expect, it } from 'vitest';
import { CACHE_MAX_AGE_MS, cacheKey, usableCache } from '../src/sync/cache';
import { deriveView } from '../src/sync/view';

const NOW = Date.parse('2026-11-15T12:00:00Z');
const copy = (at: string) => ({ accounts: [], subscriptions: [], spending: null, at });

describe('the dashboard copy shown while the fresh numbers load', () => {
  it('is kept per account, so one account never sees another’s', () => {
    expect(cacheKey('user-a')).not.toBe(cacheKey('user-b'));
  });

  it('is shown only when it has the right shape and is recent', () => {
    expect(usableCache(copy('2026-11-15T11:00:00Z'), NOW)?.at).toBe('2026-11-15T11:00:00Z');
    expect(usableCache(copy(new Date(NOW - CACHE_MAX_AGE_MS - 1000).toISOString()), NOW)).toBeNull(); // too old
    expect(usableCache(copy('2026-11-16T00:00:00Z'), NOW)).toBeNull(); // from the future: not trusted
    expect(usableCache({ at: '2026-11-15T11:00:00Z' }, NOW)).toBeNull(); // not a dashboard
    expect(usableCache({ ...copy('x') }, NOW)).toBeNull();
    expect(usableCache(null, NOW)).toBeNull();
    expect(usableCache('text', NOW)).toBeNull();
  });

  it('shows as syncing, never as up to date, until the refresh lands', () => {
    const inbox = { id: 'a1', email: 'a@gmail.com', status: 'connected', scanning: false, lastSyncedAt: null, label: null, emailsProcessed: null, pendingEmails: null };
    const data = usableCache({ ...copy('2026-11-15T11:00:00Z'), accounts: [inbox] }, NOW)!;
    const user = { email: 'a@example.com', name: 'A' };
    const loading = deriveView({ configured: true, user, data, loading: true, failed: false, offline: false });
    expect(loading.kind).not.toBe('loading');
    expect('sync' in loading ? loading.sync : null).toEqual({ state: 'syncing' });
    // With no copy, the first open still says loading.
    expect(deriveView({ configured: true, user, data: null, loading: true, failed: false, offline: false }).kind).toBe('loading');
  });
});
