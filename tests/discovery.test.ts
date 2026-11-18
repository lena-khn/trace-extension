import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { momentFeatures, toDiscovery } from '../src/api/discovery';
import { toSubscription } from '../src/api/data';
import { discoveryLine } from '../src/popup/Popup';
import { DiscoveryFigures, DiscoveryMomentCard, ForgottenYearly } from '../src/sidepanel/DiscoveryPanel';

/** A get_discovery_summary answer (migration 20261119120000), Free, as the server shapes it. */
const FREE = {
  tier: 'free', currency: 'USD', today: '2026-11-19', ready: true, show_moment: true,
  monthly: { count: 7, amount: 86, unconverted: 0 },
  yearly: { count: 3, amount: 420, monthly_equivalent: 35, unconverted: 0 },
  other: { count: 0, monthly_amount: 0 },
  total: { count: 10, monthly: 121, annual: 1452, unconverted: 0 },
  upcoming_yearly: { window_days: 60, count: 1, amount: 79 },
  renewing_soon: { window_days: 30, count: 4 },
  needs_review: 0,
  forgotten_yearly: {
    rows: [{ id: 'y1', name: 'Pixelgrove', logo_url: null, price: 79, currency: 'USD', converted: 79, last_payment: '2025-12-04',
      next_renewal: '2026-12-04', basis: 'estimated', days_until: 15, status: 'active' }],
    total_count: 3, hidden_count: 2, hidden_amount: 341,
  },
};
const d = toDiscovery(FREE)!;

describe('discovery in the extension (same server summary as the Web App)', () => {
  it('reads the summary; a bad answer unlocks nothing', () => {
    expect(d.forgottenYearly).toMatchObject({ totalCount: 3, hiddenCount: 2, hiddenAmount: 341 });
    expect(toDiscovery({ tier: 'pro' })!.tier).toBe('free');
    expect(toDiscovery(undefined)).toBeNull();
  });

  it('popup line: counts and a year in total, or no total when it can’t be shown', () => {
    expect(discoveryLine(d, null)).toBe('7 monthly · 3 yearly · $1,452.00 a year');
    expect(discoveryLine(d, null, 'EUR')).toBe('7 monthly · 3 yearly');
  });

  it('Free yearly list: one row in full, marked as an estimate; the rest a count and a total', () => {
    const html = renderToStaticMarkup(createElement(ForgottenYearly, { d, display: 'USD', rates: null }));
    expect(html).toContain('Pixelgrove');
    expect(html).toContain('Estimated');
    expect(html).toContain('2 more yearly plans · $341.00 a year');
  });

  it('figures and the one-time card show the user’s real numbers, then Pro for Free', () => {
    const figures = renderToStaticMarkup(createElement(DiscoveryFigures, { d, display: 'USD', rates: null }));
    for (const text of ['Monthly plans', '$1,452.00', '$86.00 a month', '$420.00 a year', '$35.00']) expect(figures).toContain(text);
    const card = renderToStaticMarkup(createElement(DiscoveryMomentCard, { d, display: 'USD', rates: null }));
    expect(card).toContain('You found your hidden subscriptions');
    expect(card).toContain('Some subscriptions renew only once a year.');
    expect(card).toContain('See Pro');
    const seen = renderToStaticMarkup(createElement(DiscoveryMomentCard, { d: { ...d, showMoment: false }, display: 'USD', rates: null }));
    expect(seen).toBe('');
  });

  it('names only Pro features the plan includes', () => {
    expect(momentFeatures(['price_hike_alerts'])).toEqual(['Alerts when a price goes up']);
  });

  it('estimated dates carry their basis', () => {
    const row = {
      id: 's', account_email: 'a@gmail.com', name: 'Pixelgrove', plan: null, price: 79, currency: 'USD', period: 'yearly' as const,
      status: 'active' as const, next_renewal: '2026-12-04', source: 'scan' as const, next_renewal_basis: 'estimated' as const,
    };
    expect(toSubscription(row).renewalBasis).toBe('estimated');
  });
});
