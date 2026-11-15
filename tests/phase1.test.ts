import { describe, expect, it } from 'vitest';
import { bySoonest, isInactive, toAccount, toSubscription, toSummary } from '../src/api/data';
import { deriveView, type Loaded } from '../src/sync/view';
import type { Subscription } from '../src/types';

// api/auth.ts and api/gmail.ts read chrome.* only inside functions, so their pure parsers load here.
const { parseAuthRedirect, isUserCancel } = await import('../src/api/auth');
const { parseGmailReturn, gmailErrorMessage } = await import('../src/api/gmail');

const user = { email: 'a@example.com', name: 'A' };
const base = { configured: true, user, data: null, loading: false, failed: false, offline: false };
const loaded = (over: Partial<Loaded> = {}): Loaded => ({
  accounts: [],
  spending: null,
  subscriptions: [],
  at: '2026-11-14T10:00:00Z',
  ...over,
});
const account = { id: 'x', email: 'a@example.com', status: 'connected' as const, scanning: false, lastSyncedAt: null };
const sub = (over: Partial<Subscription> = {}): Subscription => ({
  id: 's',
  provider: 'P',
  plan: null,
  price: { amount: 1, currency: 'USD' },
  amountText: null,
  interval: 'month',
  nextRenewal: null,
  account: 'a@example.com',
  verification: { state: 'verified', reasons: [], byUser: false },
  autoRenewal: { status: 'unknown', verifiedAt: null },
  ...over,
});

describe('deriveView', () => {
  it('walks from setup to ready', () => {
    expect(deriveView({ ...base, configured: false }).kind).toBe('not-configured');
    expect(deriveView({ ...base, user: undefined }).kind).toBe('loading');
    expect(deriveView({ ...base, user: null }).kind).toBe('signed-out');
    expect(deriveView({ ...base, loading: true }).kind).toBe('loading');
    expect(deriveView({ ...base, data: loaded() }).kind).toBe('no-gmail');
    expect(deriveView({ ...base, data: loaded({ accounts: [account] }) }).kind).toBe('empty');
    expect(deriveView({ ...base, data: loaded({ accounts: [account], subscriptions: [sub()] }) }).kind).toBe('ready');
  });

  it('hand-added subscriptions show even with no Gmail connected', () => {
    expect(deriveView({ ...base, data: loaded({ subscriptions: [sub()] }) }).kind).toBe('ready');
  });

  it('a failed first load is an error; a failed refresh keeps the data', () => {
    expect(deriveView({ ...base, failed: true })).toEqual({ kind: 'error', user, offline: false });
    expect(deriveView({ ...base, offline: true })).toEqual({ kind: 'error', user, offline: true });
    const view = deriveView({ ...base, failed: true, offline: true, data: loaded({ subscriptions: [sub()] }) });
    expect(view.kind === 'ready' && view.sync).toEqual({ state: 'offline' });
  });

  it('never invents a total', () => {
    const view = deriveView({ ...base, data: loaded({ subscriptions: [sub()] }) });
    expect(view.kind === 'ready' && view.spending).toBeNull();
  });
});

describe('backend rows', () => {
  it('reads totals as the app does, and none without a currency', () => {
    expect(toSummary({ currency: 'USD', spending: '51.46', upcoming: 10, unconverted_count: 2 })).toEqual({
      monthly: { amount: 51.46, currency: 'USD' },
      upcoming30: { amount: 10, currency: 'USD' },
      unconvertedCount: 2,
      unverifiedCount: null,
    });
    expect(toSummary({ currency: null, spending: 0, upcoming: 0, unconverted_count: 0 })).toBeNull();
    expect(toSummary(undefined)).toBeNull();
  });

  it('marks review like the app: scan rows that are neither confirmed nor high confidence', () => {
    const row = {
      id: '1',
      account_email: 'a',
      name: 'N',
      plan: null,
      price: '9.99',
      currency: 'EUR',
      period: 'yearly' as const,
      status: 'active' as const,
      next_renewal: '2026-12-01',
      source: 'scan' as const,
    };
    expect(toSubscription({ ...row, confidence_level: 'medium' })).toMatchObject({
      verification: { state: 'needs_review', reasons: [], byUser: false },
      interval: 'year',
      price: { amount: 9.99, currency: 'EUR' },
    });
    expect(toSubscription({ ...row, confidence_level: 'high' }).verification.state).toBe('verified');
    expect(toSubscription({ ...row, user_confirmed: true }).verification).toEqual({ state: 'verified', reasons: [], byUser: true });
    expect(toSubscription({ ...row, source: 'manual' }).verification.byUser).toBe(true);
  });

  it('drops a plan that only repeats the provider', () => {
    const row = { id: '1', account_email: 'a', name: 'X', plan: 'x', price: 1, currency: 'USD', period: 'monthly' as const, status: 'active' as const, next_renewal: null, source: 'scan' as const };
    expect(toSubscription(row).plan).toBeNull();
    expect(toSubscription({ ...row, plan: 'Premium' }).plan).toBe('Premium');
  });

  it('keeps rows with no amount, currency or period, without guessing', () => {
    const row = {
      id: '1',
      account_email: null,
      name: '',
      plan: null,
      price: null,
      currency: null,
      period: null,
      status: 'unknown' as const,
      next_renewal: null,
      source: 'scan' as const,
    };
    expect(toSubscription(row)).toMatchObject({
      provider: 'Unknown provider',
      price: null,
      interval: null,
      verification: { state: 'status_unknown', reasons: ['status_unknown'], byUser: false },
      account: '',
    });
  });

  it('uses the backend verification state and its reasons when present', () => {
    const row = { id: '1', account_email: 'a', name: 'N', plan: null, price: 5, currency: 'USD', period: 'monthly' as const, status: 'active' as const, next_renewal: null, source: 'scan' as const, confidence_level: 'high' as const };
    expect(toSubscription({ ...row, verification_state: 'needs_review', verification_reasons: ['no_date_signal'], verification_basis: 'automatic' }).verification)
      .toEqual({ state: 'needs_review', reasons: ['no_date_signal'], byUser: false });
    expect(toSubscription({ ...row, verification_state: 'verified', verification_reasons: [], verification_basis: 'user_confirmed' }).verification.byUser).toBe(true);
  });

  it('leaves out inactive rows like the app', () => {
    const row = { status: 'active', cancel_expected_by: null } as Parameters<typeof isInactive>[0];
    expect(isInactive({ ...row, status: 'cancelled' }, '2026-11-14')).toBe(true);
    expect(isInactive({ ...row, status: 'paused' }, '2026-11-14')).toBe(true);
    expect(isInactive({ ...row, status: 'cancelling', cancel_expected_by: '2026-11-13' }, '2026-11-14')).toBe(true);
    expect(isInactive({ ...row, status: 'cancelling', cancel_expected_by: '2026-11-14' }, '2026-11-14')).toBe(false);
    expect(isInactive({ ...row, status: 'past_due' }, '2026-11-14')).toBe(false);
    expect(isInactive({ ...row, status: 'pending' }, '2026-11-14')).toBe(true);
    expect(isInactive({ ...row, status: 'unknown' }, '2026-11-14')).toBe(true);
    expect(isInactive({ ...row, status: 'cancelling', cancel_expected_by: null }, '2026-11-14')).toBe(false);
  });

  it('sorts upcoming renewals first, then past dates, then unknown dates', () => {
    const list = [
      sub({ id: 'none', provider: 'C' }),
      sub({ id: 'later', nextRenewal: '2026-12-01' }),
      sub({ id: 'past-old', nextRenewal: '2026-09-23' }),
      sub({ id: 'soon', nextRenewal: '2026-11-20' }),
      sub({ id: 'past-recent', nextRenewal: '2026-11-03' }),
    ];
    expect(list.sort(bySoonest('2026-11-14')).map((s) => s.id)).toEqual(['soon', 'later', 'past-recent', 'past-old', 'none']);
  });

  it('knows when an inbox is being read', () => {
    const row = { id: '1', email: 'e', status: 'connected' as const, last_synced_at: null };
    expect(toAccount({ ...row, job_status: 'running' }).scanning).toBe(true);
    expect(toAccount({ ...row, job_status: 'completed' }).scanning).toBe(false);
  });
});

describe('OAuth redirects', () => {
  const base = 'https://bdmdbdgnidbjhfleaiaaihdbpgjhpedn.chromiumapp.org';

  it('reads the sign-in code or error', () => {
    expect(parseAuthRedirect(`${base}/auth?code=abc`)).toEqual({ code: 'abc' });
    expect(parseAuthRedirect(`${base}/auth#error=access_denied&error_description=Nope`)).toEqual({ error: 'Nope' });
    expect(parseAuthRedirect(`${base}/auth`)).toEqual({ error: 'no_code' });
  });

  it('reads the Gmail callback result', () => {
    expect(parseGmailReturn(`${base}/gmail?status=connected&account=42`)).toEqual({ status: 'connected', accountId: '42' });
    expect(parseGmailReturn(`${base}/gmail?status=cancelled&reason=access_denied`)).toEqual({ status: 'cancelled' });
    expect(parseGmailReturn(`${base}/gmail?status=error&reason=scope_not_granted`)).toEqual({
      status: 'error',
      reason: 'scope_not_granted',
    });
    expect(parseGmailReturn(`${base}/gmail?status=connected`)).toEqual({ status: 'error', reason: 'unknown' });
  });

  it('explains Gmail errors without technical codes', () => {
    expect(gmailErrorMessage('scope_not_granted')).toMatch(/Tick the Gmail box/);
    expect(gmailErrorMessage('server_error')).toBe('Gmail could not be connected. Try again.');
    expect(gmailErrorMessage('inbox_limit')).toMatch(/one Gmail account/);
  });

  it('treats a closed Google window as cancelling', () => {
    expect(isUserCancel(new Error('The user did not approve access.'))).toBe(true);
    expect(isUserCancel(new Error('Authorization page could not be loaded.'))).toBe(false);
  });
});
