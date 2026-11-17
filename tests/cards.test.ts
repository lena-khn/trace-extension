import { describe, expect, it } from 'vitest';
import { cancelKind, cardButton } from '../src/api/cancellation';
import { amountLines } from '../src/components/ui';
import { convert, type Rates } from '../src/lib/money';
import type { Subscription } from '../src/types';

const rates: Rates = { perUsd: { USD: 1, PKR: 280, EUR: 0.9, JPY: 150 }, rateDate: '2026-11-13' };

const sub = (over: Partial<Subscription> = {}): Subscription => ({
  id: 's',
  provider: 'P',
  plan: null,
  price: { amount: 20, currency: 'USD' },
  amountText: null,
  interval: 'month',
  nextRenewal: null,
  account: 'a@example.com',
  verification: { state: 'verified', reasons: [], byUser: false },
  autoRenewal: { status: 'unknown', verifiedAt: null },
  ...over,
});

describe('converting amounts for display', () => {
  it('converts through the stored rates and never changes the original', () => {
    const price = { amount: 20, currency: 'USD' };
    expect(convert(price, 'PKR', rates)).toEqual({ amount: 5600, currency: 'PKR' });
    expect(convert({ amount: 9, currency: 'EUR' }, 'USD', rates)!.amount).toBeCloseTo(10, 6);
    expect(price).toEqual({ amount: 20, currency: 'USD' });
  });

  it('refuses when there is no currency or no rate', () => {
    expect(convert({ amount: 20, currency: null }, 'PKR', rates)).toBeNull();
    expect(convert({ amount: 20, currency: 'GBP' }, 'PKR', rates)).toBeNull();
    expect(convert({ amount: 20, currency: 'USD' }, 'PKR', null)).toBeNull();
  });
});

describe('a card’s amount', () => {
  it('shows the display currency first and the original underneath', () => {
    const lines = amountLines(sub(), 'PKR', rates);
    expect(lines.main.startsWith('≈ ')).toBe(true);
    expect(lines.main).toMatch(/5,600/);
    expect(lines.original).toMatch(/20/);
  });

  it('same currency, unknown currency, missing rate, no amount', () => {
    expect(amountLines(sub(), 'USD', rates).original).toBeNull();
    expect(amountLines(sub({ price: { amount: 479, currency: null }, amountText: 'Rs 479' }), 'USD', rates)).toEqual({
      main: 'Rs 479',
      original: 'Currency not confirmed',
    });
    expect(amountLines(sub({ price: { amount: 15, currency: 'GBP' } }), 'PKR', rates).original).toBe('Conversion to PKR unavailable');
    expect(amountLines(sub({ price: null }), 'PKR', rates)).toEqual({ main: 'No amount', original: null });
  });
});

describe('Cancel or Review (same rule as the app and get_cancellation_routes)', () => {
  const now = new Date('2026-11-14T12:00:00Z');
  const route = { method: 'secure_in_app_web', official: true, urlIsDirect: true, verifiedAt: '2026-11-11' };
  it('Cancel: an official page that cancels or manages it directly, recently verified', () => {
    expect(cancelKind(route, now)).toBe('cancel');
    expect(cancelKind({ ...route, method: 'google_play', urlIsDirect: false }, now)).toBe('cancel');
    expect(cancelKind({ ...route, method: 'app_store', urlIsDirect: false }, now)).toBe('cancel');
  });
  it('Review: a help article, no verified page, or a stale route', () => {
    expect(cancelKind({ ...route, urlIsDirect: false, method: 'guided' }, now)).toBe('review');
    expect(cancelKind({ ...route, official: false, method: 'unsupported' }, now)).toBe('review');
    expect(cancelKind({ ...route, verifiedAt: '2026-01-01' }, now)).toBe('review');
    expect(cancelKind({ ...route, verifiedAt: null }, now)).toBe('review');
  });
});

describe('a card’s button follows the backend’s verdict', () => {
  it('Cancel with the verified page when the route says cancel', () => {
    expect(cardButton({ action: 'cancel', name: 'Zapier', url: 'https://zapier.com/app/settings/billing' })).toEqual({
      kind: 'cancel',
      label: 'Cancel',
      url: 'https://zapier.com/app/settings/billing',
    });
  });
  it('Review for a help article or a search, and when nothing is known', () => {
    expect(cardButton({ action: 'review', name: 'X', url: 'https://help.x.com/cancel' })).toEqual({ kind: 'review', label: 'Review' });
    expect(cardButton({ action: 'review', name: '', url: 'https://www.google.com/search?q=x+cancel+subscription' }).kind).toBe('review');
    expect(cardButton(undefined).kind).toBe('review');
    // A cancel verdict without a page to open is not a Cancel.
    expect(cardButton({ action: 'cancel', name: 'P', url: '' }).kind).toBe('review');
  });
});
