import { describe, expect, it } from 'vitest';
import { activeTrials, afterTrialPrice, toTrial, trialState } from '../src/api/trials';
import { afterTrialText, trialEndText } from '../src/components/TrialRow';
import { activeLine } from '../src/popup/Popup';

const today = '2026-11-14';
const row = (over: Record<string, unknown> = {}) => ({
  id: 't',
  name: 'Canva',
  plan_name: 'Pro',
  trial_end_date: '2026-11-20',
  auto_renewal_status: 'on' as const,
  gmail_accounts: { email: 'a@example.com' },
  subscription_evidence: [{ event: 'trial_started', event_at: '2026-11-06T09:00:00Z' }],
  ...over,
});

describe('free trials', () => {
  it('shows a trial whose stated end date has not passed', () => {
    const t = toTrial(row(), today)!;
    expect(t.status).toBe('active');
    expect(t.daysLeft).toBe(6);
    expect(activeTrials([t])).toHaveLength(1);
  });

  it('marks the last three days as ending soon', () => {
    expect(trialState('2026-11-16', [], today).status).toBe('ending_soon');
  });

  it('hides trials with no stated end date (no invented countdown)', () => {
    const t = toTrial(row({ trial_end_date: null }), today)!;
    expect(t.status).toBe('unknown');
    expect(activeTrials([t])).toHaveLength(0);
  });

  it('hides ended, converted and cancelled trials', () => {
    const ended = toTrial(row({ trial_end_date: '2026-11-10' }), today)!;
    const converted = toTrial(
      row({ subscription_evidence: [
        { event: 'trial_started', event_at: '2026-11-06T09:00:00Z' },
        { event: 'payment_succeeded', event_at: '2026-11-12T09:00:00Z' },
      ] }),
      today,
    )!;
    const cancelled = toTrial(
      row({ subscription_evidence: [
        { event: 'trial_started', event_at: '2026-11-06T09:00:00Z' },
        { event: 'cancellation_confirmed', event_at: '2026-11-08T09:00:00Z' },
      ] }),
      today,
    )!;
    expect([ended.status, converted.status, cancelled.status]).toEqual(['expired', 'converted', 'cancelled']);
    expect(activeTrials([ended, converted, cancelled])).toHaveLength(0);
  });

  it('ignores rows without trial evidence', () => {
    expect(toTrial(row({ subscription_evidence: [{ event: 'payment_succeeded', event_at: '2026-11-01T00:00:00Z' }] }), today)).toBeNull();
  });

  it('describes the end date in words', () => {
    expect(trialEndText({ endDate: '2026-11-14', daysLeft: 0 })).toMatch(/^Ends today/);
    expect(trialEndText({ endDate: '2026-11-15', daysLeft: 1 })).toMatch(/^Ends tomorrow/);
    expect(trialEndText({ endDate: '2026-11-20', daysLeft: 6 })).toMatch(/6 days left$/);
  });

  it('shows the price after the trial only when a trial email states amount and currency', () => {
    const at = '2026-11-06T09:00:00Z';
    const stated = { amount: { value: '9.99', currency: 'USD', currencyStatus: 'explicit_code' }, interval: 'P1M' };
    expect(afterTrialPrice([{ event: 'trial_started', event_at: at, facts: stated }])).toEqual({
      price: { amount: 9.99, currency: 'USD' },
      interval: 'month',
    });
    // Rs could be PKR, INR or NPR: not shown.
    const ambiguous = { amount: { value: '1650', currency: 'PKR', currencyStatus: 'ambiguous' } };
    expect(afterTrialPrice([{ event: 'trial_started', event_at: at, facts: ambiguous }])).toBeNull();
    // Free today is not a price; a receipt is not a trial email.
    const zero = { amount: { value: '0', currency: 'USD', currencyStatus: 'explicit_code' } };
    expect(afterTrialPrice([{ event: 'trial_started', event_at: at, facts: zero }])).toBeNull();
    expect(afterTrialPrice([{ event: 'payment_succeeded', event_at: at, facts: stated }])).toBeNull();
    expect(afterTrialText({ price: { amount: 9.99, currency: 'USD' }, interval: 'month' })).toBe('After the trial: $9.99/mo');
  });

  it('shows the same trial from two inboxes once', () => {
    const a = toTrial(row({ id: 'a' }), today)!;
    const b = toTrial(row({ id: 'b', gmail_accounts: { email: 'b@example.com' } }), today)!;
    expect(activeTrials([a, b]).map((t) => t.id)).toEqual(['a']);
  });

  it('says active and trials in the popup as in the side panel', () => {
    expect(activeLine(3, 0)).toBe('3 active');
    expect(activeLine(3, 1)).toBe('3 active · 1 free trial');
    expect(activeLine(0, 2)).toBe('0 active · 2 free trials');
  });
});
