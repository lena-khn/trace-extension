import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  ALERT_COPY,
  ASK_EVERY_MS,
  SETTLE_AFTER_SIGN_IN_MS,
  alertPlansUrl,
  canAskInPopup,
  isAlertFeature,
  type PopupGate,
} from '../src/api/featureAlerts';
import { FeatureAlertCard } from '../src/components/FeatureAlertCard';
import { Popup } from '../src/popup/Popup';
import { sampleStates } from '../src/preview/samples';

const NOW = 50 * 60 * 60_000;
const ready = sampleStates.ready;
const settled: PopupGate = {
  view: ready,
  tier: 'free',
  enabled: true,
  now: NOW,
  signedInAt: NOW - 24 * 60 * 60_000,
  lastAskedAt: 0,
};

describe('feature alerts in the popup: when to ask the server', () => {
  it('a settled Free user with subscriptions on screen', () => {
    expect(ready.kind).toBe('ready');
    expect(canAskInPopup(settled)).toBe(true);
  });

  it('never for Pro, an unknown plan, or when turned off (in either app)', () => {
    expect(canAskInPopup({ ...settled, tier: 'paid' })).toBe(false);
    expect(canAskInPopup({ ...settled, tier: null })).toBe(false);
    expect(canAskInPopup({ ...settled, enabled: false })).toBe(false);
    expect(canAskInPopup({ ...settled, enabled: null })).toBe(false);
  });

  it('not while signing in, connecting Gmail or scanning', () => {
    for (const kind of ['loading', 'signed-out', 'no-gmail', 'empty'] as const) {
      const view = sampleStates[kind as keyof typeof sampleStates] ?? { kind: 'loading' as const };
      expect(canAskInPopup({ ...settled, view }), kind).toBe(false);
    }
    if (ready.kind !== 'ready') throw new Error('sample');
    expect(canAskInPopup({ ...settled, view: { ...ready, sync: { state: 'syncing' } } })).toBe(false);
    expect(
      canAskInPopup({ ...settled, view: { ...ready, accounts: ready.accounts.map((a) => ({ ...a, scanning: true })) } }),
    ).toBe(false);
  });

  it('not right after signing in, and not on every opening of the popup', () => {
    expect(canAskInPopup({ ...settled, signedInAt: NOW - SETTLE_AFTER_SIGN_IN_MS + 1000 })).toBe(false);
    expect(canAskInPopup({ ...settled, lastAskedAt: NOW - 1000 })).toBe(false);
    expect(canAskInPopup({ ...settled, lastAskedAt: NOW - ASK_EVERY_MS })).toBe(true);
  });
});

describe('feature alerts in the popup: library and card', () => {
  it('the same eight live features as the server library; no cancellation automation', () => {
    expect(Object.keys(ALERT_COPY).sort()).toEqual(
      [
        'csv_export',
        'duplicate_alerts',
        'full_monitoring',
        'price_increase_alerts',
        'renewal_reminders',
        'savings_history',
        'trial_alerts',
        'unlimited_inboxes',
      ].sort(),
    );
    expect(isAlertFeature('cancel_for_me')).toBe(false);
  });

  it('one benefit sentence each, no invented figures or urgency', () => {
    for (const [id, copy] of Object.entries(ALERT_COPY)) {
      expect(copy.body, id).toMatch(/^[^.!?]+\.$/);
      const text = `${copy.title} ${copy.body}`;
      expect(text, id).not.toMatch(/[$€£%]|today only|hurry|limited|left|ends in|last chance/i);
      for (const n of text.match(/\d+/g) ?? []) expect(['7', '3', '1'], id).toContain(n);
    }
  });

  it('Upgrade opens the Web App’s Plans page for that feature', () => {
    expect(alertPlansUrl('https://tracemoney.app/', 'trial_alerts')).toBe(
      'https://tracemoney.app/plans?source=alert_trial_alerts',
    );
  });

  it('the card: title, one sentence, small Pro label, Upgrade, close; inside the popup column', () => {
    const alert = { id: 'a1', feature: 'renewal_reminders' as const };
    const card = renderToStaticMarkup(
      createElement(FeatureAlertCard, { alert, onClose: () => undefined, onUpgrade: () => undefined }),
    );
    expect(card).toContain(ALERT_COPY.renewal_reminders.title);
    expect(card).toContain(ALERT_COPY.renewal_reminders.body);
    expect(card).toContain('>Pro<');
    expect(card).toContain('Upgrade');
    expect(card).toContain('aria-label="Close"');

    const popup = renderToStaticMarkup(
      createElement(Popup, {
        state: ready,
        appUrl: null,
        featureAlert: { alert, onClose: () => undefined, onUpgrade: () => undefined },
      }),
    );
    // Between the summary and Open Trace, in the normal flow (no overlay).
    const at = popup.indexOf('feature-alert');
    expect(at).toBeGreaterThan(popup.indexOf('popup__amount'));
    expect(at).toBeLessThan(popup.indexOf('Open Trace'));
    // Without an alert, the popup is unchanged.
    expect(renderToStaticMarkup(createElement(Popup, { state: ready, appUrl: null }))).not.toContain('feature-alert');
  });
});
