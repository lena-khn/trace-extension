import { describe, expect, it } from 'vitest';
import { priceLine } from '../src/api/plan';
import { PRO_PREFS } from '../src/sidepanel/NotificationSettings';
import { PREF_KEYS } from '../src/notify/feed';

describe('Pro lock in the extension', () => {
  it('locks only the alerts the server holds back on Free', () => {
    const locked = PREF_KEYS.filter((k) => PRO_PREFS[k]);
    expect(locked).toEqual(['renewals', 'trials', 'price_changes']);
  });

  it('shows the server’s Web App prices', () => {
    expect(
      priceLine([
        { period: 'monthly', amountMinor: 1000, currency: 'USD' },
        { period: 'yearly', amountMinor: 9600, currency: 'USD' },
      ]),
    ).toMatch(/10\/month or .*96\/year/);
    expect(priceLine([])).toBeNull();
  });
});
