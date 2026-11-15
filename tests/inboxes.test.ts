import { describe, expect, it } from 'vitest';
import { extensionScope, inInbox, toAccount, withSources } from '../src/api/data';
import { gmailErrorMessage } from '../src/api/gmail';
import { activeTrials, toTrial } from '../src/api/trials';
import { accountLine } from '../src/components/ui';
import type { GmailAccount, Subscription } from '../src/types';

const acct = (over: Partial<GmailAccount>): GmailAccount => ({
  id: 'a1',
  email: 'one@gmail.com',
  status: 'connected',
  scanning: false,
  lastSyncedAt: null,
  ...over,
});
const accounts = [acct({}), acct({ id: 'a2', email: 'Two@Gmail.com' })];
const sub = (id: string, account: string, manual = false) =>
  ({ id, account, manual }) as Subscription;

describe('inboxes', () => {
  it('keeps each inbox’s own address and progress from the backend', () => {
    const a = toAccount({
      id: 'x',
      email: 'real@gmail.com',
      status: 'connected',
      last_synced_at: null,
      job_status: 'running',
      label: 'Work',
      pending_emails: 1240,
      emails_processed: 900,
    });
    expect(a).toMatchObject({
      email: 'real@gmail.com',
      scanning: true,
      label: 'Work',
      pendingEmails: 1240,
      emailsProcessed: 900,
    });
    // Scanning: emails processed (a real count) and subscriptions found so far.
    expect(accountLine(a, 2).text).toBe(
      `Scanning · ${(900).toLocaleString()} emails processed · 2 subscriptions`,
    );
    // "Scan complete" only once the first full pass finished; older mail still being checked is said.
    expect(accountLine({ ...a, firstScanDone: true }, 1).text).toBe(
      'Scan complete · 1 subscription · checking older emails',
    );
    expect(accountLine({ ...a, firstScanDone: true, olderScanDone: true }, 0).text).toBe(
      'Scan complete · 0 subscriptions',
    );
    expect(
      toAccount({
        id: 'y',
        email: 'y@gmail.com',
        status: 'connected',
        last_synced_at: null,
        full_scan_completed_at: '2026-11-15T11:29:00Z',
        backfill_completed_at: null,
      }),
    ).toMatchObject({ firstScanDone: true, olderScanDone: false });
    expect(accountLine({ ...a, status: 'reauth_required' })).toMatchObject({ attention: true });
  });

  it('uses the inboxes the backend reports, else the row’s address; hand-added rows have none', () => {
    const subs = withSources(
      [
        sub('s1', 'one@gmail.com'),
        sub('s2', 'two@gmail.com'),
        sub('s3', 'one@gmail.com'),
        sub('s4', '', true),
      ],
      new Map([['s3', ['a1', 'a2', 'a2']]]),
      accounts,
    );
    expect(subs.map((s) => s.accountIds)).toEqual([['a1'], ['a2'], ['a1', 'a2'], []]);
  });

  it('filters to one inbox; all inboxes shows everything', () => {
    const s = { accountIds: ['a1', 'a2'] };
    expect([
      inInbox(s, null),
      inInbox(s, 'a2'),
      inInbox(s, 'a3'),
      inInbox({ accountIds: [] }, 'a1'),
    ]).toEqual([true, true, false, false]);
  });

  it('a trial found in two inboxes shows once and under both', () => {
    const row = (id: string, account: string) => ({
      id,
      name: 'Canva',
      plan_name: null,
      source_account_id: account,
      trial_end_date: '2026-11-20',
      auto_renewal_status: null,
      gmail_accounts: null,
      subscription_evidence: [{ event: 'trial_started', event_at: '2026-11-06T09:00:00Z' }],
    });
    const shown = activeTrials([
      toTrial(row('t1', 'a1'), '2026-11-14')!,
      toTrial(row('t2', 'a2'), '2026-11-14')!,
    ]);
    expect(shown.map((t) => [t.id, t.accountIds])).toEqual([['t1', ['a1', 'a2']]]);
  });
});

describe('one Gmail account in the extension', () => {
  it('the only inbox: shown, and nothing is filtered (hand-added rows count, as in the app)', () => {
    expect(extensionScope([acct({})], 'a1')).toEqual({
      accounts: [acct({})],
      inbox: null,
      otherInboxes: 0,
    });
  });

  it('with other inboxes (Paid, from the Web App): only the chosen one, totals limited to it', () => {
    const scope = extensionScope(accounts, 'a2');
    expect(scope.accounts.map((a) => a.id)).toEqual(['a2']);
    expect(scope.inbox).toBe('a2');
    expect(scope.otherInboxes).toBe(1);
  });

  it('no inbox linked: none shown', () => {
    expect(extensionScope([], null)).toEqual({ accounts: [], inbox: null, otherInboxes: 0 });
  });

  it('explains the server refusing a second Gmail account from the extension', () => {
    expect(gmailErrorMessage('extension_one_inbox')).toMatch(/full dashboard/);
  });
});

describe('analytics', () => {
  it('turns any error into a short code with no message text', async () => {
    const { errorCode } = await import('../src/api/analytics');
    expect(errorCode('load timed out')).toBe('load_timed_out');
    expect(errorCode('subscriptions: PGRST301 JWT expired for user@example.com')).toBe(
      'subscriptions',
    );
    expect(errorCode('user@example.com not found')).toBe('unknown');
    expect(errorCode('')).toBe('unknown');
  });
});

describe('renewal timeline', () => {
  it('lists verified charges in the next 7 days, soonest first; past, later, undated and unverified are left out', async () => {
    const { upcomingRenewals } = await import('../src/api/data');
    const s = (
      id: string,
      nextRenewal: string | null,
      state: 'verified' | 'needs_review' = 'verified',
    ) =>
      ({
        id,
        nextRenewal,
        verification: { state, reasons: [], byUser: false },
      }) as unknown as Subscription;
    const rows = [
      s('later', '2026-12-20'),
      s('soon', '2026-11-16'),
      s('today', '2026-11-15'),
      s('past', '2026-11-10'),
      s('none', null),
      s('review', '2026-11-17', 'needs_review'),
      s('edge', '2026-11-22'),
      s('week-and-a-day', '2026-11-23'),
    ];
    expect(upcomingRenewals(rows, '2026-11-15').map((x) => x.id)).toEqual([
      'today',
      'soon',
      'edge',
    ]);
  });
});

describe('cancellation awaiting proof', () => {
  it('takes each subscription’s latest cancellation; submitted or reported done waits for the email', async () => {
    const { awaitingProof } = await import('../src/api/cancellation');
    const rows = [
      { subscription_id: 'reported', cancellation_status: 'verification_pending' },
      { subscription_id: 'submitted', cancellation_status: 'submitted' },
      { subscription_id: 'done', cancellation_status: 'confirmed' },
      { subscription_id: 'retried', cancellation_status: 'not_started' },
      { subscription_id: 'retried', cancellation_status: 'verification_pending' }, // older
      { subscription_id: 'failed', cancellation_status: 'failed' },
    ];
    expect(awaitingProof(rows).sort()).toEqual(['reported', 'submitted']);
  });
});

describe('edit a subscription', () => {
  it('saves the same fields as the app, and refuses a price that is not a number', async () => {
    const { validateEdit } = await import('../src/components/EditSubscription');
    expect(validateEdit({ plan: ' Premium ', price: '1,650.50', period: 'monthly' })).toEqual({
      change: { plan: 'Premium', price: 1650.5, period: 'monthly' },
    });
    expect(validateEdit({ plan: '', price: '9.99', period: 'yearly' })).toEqual({
      change: { plan: null, price: 9.99, period: 'yearly' },
    });
    expect('error' in validateEdit({ plan: 'x', price: 'abc', period: 'monthly' })).toBe(true);
    expect('error' in validateEdit({ plan: 'x', price: '-1', period: 'monthly' })).toBe(true);
    expect('error' in validateEdit({ plan: 'x', price: '5', period: '' })).toBe(true);
  });
});

describe('instant currency switch', () => {
  it('converts the totals and savings with the loaded rates; waits for the server when a rate is missing', async () => {
    const { convertSummary, convertSavings, ratesAreStale } = await import('../src/api/data');
    const rates = { perUsd: { USD: 1, PKR: 280 }, rateDate: '2026-11-14' };
    const pkr = {
      monthly: { amount: 2800, currency: 'PKR' },
      yearly: { amount: 33600, currency: 'PKR' },
      upcoming30: { amount: 1400, currency: 'PKR' },
      unconvertedCount: 0,
      unverifiedCount: 0,
    };
    expect(convertSummary(pkr, 'USD', rates)).toMatchObject({
      monthly: { amount: 10, currency: 'USD' },
      yearly: { amount: 120, currency: 'USD' },
      upcoming30: { amount: 5, currency: 'USD' },
    });
    expect(convertSummary(pkr, 'GBP', rates)).toBeNull();
    const savings = {
      currency: 'PKR',
      savedThisMonth: 1400,
      savedThisMonthCount: 1,
      savingPerMonth: 2800,
      provenCount: 2,
      potentialPerMonth: 560,
      potentialCount: 1,
    };
    expect(convertSavings(savings, 'USD', rates)).toMatchObject({
      currency: 'USD',
      savedThisMonth: 5,
      savingPerMonth: 10,
      potentialPerMonth: 2,
    });
    expect([
      ratesAreStale(rates, '2026-11-15'),
      ratesAreStale(rates, '2026-11-17'),
      ratesAreStale(null, '2026-11-15'),
    ]).toEqual([false, true, true]);
  });

  it('finds the browser region’s currency with the app’s rule', async () => {
    const { displayCurrencyChoices } = await import('../src/appLib/constants/currencies');
    const { detectRegion, regionCurrency } = await import('../src/appLib/lib/region');
    const local = (timeZone: string, regionCode: string | null) =>
      regionCurrency(detectRegion({ timeZone, regionCode })?.country);
    expect([
      local('Asia/Karachi', null),
      local('America/New_York', 'US'),
      local('Europe/London', 'GB'),
    ]).toEqual(['PKR', 'USD', 'GBP']);
    expect(displayCurrencyChoices('GBP', 'GBP').map((c) => c.code)).toEqual(['GBP', 'USD']);
  });
});
