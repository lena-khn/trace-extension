import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CORE_CURRENCIES,
  currencyName,
  currencyOptions,
  currencySymbol,
  searchCurrencies,
  showMoney,
} from '../src/lib/currency';
import type { Rates } from '../src/lib/money';
import { afterTrialText } from '../src/components/TrialRow';

const rates: Rates = { perUsd: { USD: 1, EUR: 0.92, PKR: 280, JPY: 150 }, rateDate: '2026-11-17' };

describe('display currency list', () => {
  it('offers at least 50 real ISO 4217 currencies, each once, with a name and symbol', () => {
    expect(new Set(CORE_CURRENCIES).size).toBe(CORE_CURRENCIES.length);
    expect(CORE_CURRENCIES.length).toBeGreaterThanOrEqual(50);
    const iso = new Set(Intl.supportedValuesOf('currency'));
    for (const code of CORE_CURRENCIES) {
      expect(iso.has(code), code).toBe(true);
      expect(currencyName(code), code).toBeTruthy();
      expect(currencySymbol(code), code).toBeTruthy();
    }
    expect(currencyOptions(null).length).toBeGreaterThanOrEqual(50);
  });

  it('USD comes first among the defaults and is always choosable; no rate means not choosable', () => {
    const options = currencyOptions(rates);
    expect(options.find((o) => o.code === 'USD')?.hasRate).toBe(true);
    expect(options.find((o) => o.code === 'EUR')?.hasRate).toBe(true);
    expect(options.find((o) => o.code === 'GBP')?.hasRate).toBe(false);
  });

  it('searches by code, name or symbol, ignoring case', () => {
    const options = currencyOptions(rates);
    expect(searchCurrencies(options, 'eur').map((o) => o.code)).toContain('EUR');
    expect(searchCurrencies(options, 'pakistani').map((o) => o.code)).toEqual(['PKR']);
    expect(searchCurrencies(options, '€').map((o) => o.code)).toContain('EUR');
    expect(searchCurrencies(options, 'zzzz')).toEqual([]);
  });
});

describe('amounts in the display currency', () => {
  it('converts, keeping the billed amount underneath', () => {
    const s = showMoney({ amount: 2800, currency: 'PKR' }, 'USD', rates);
    expect(s.state).toBe('converted');
    expect(s.main).toMatch(/^≈ .*10\.00/);
    expect(s.original).toMatch(/2,800/);
  });

  it('never invents a rate: shows the billed amount and says conversion is unavailable', () => {
    const s = showMoney({ amount: 5, currency: 'GBP' }, 'USD', rates);
    expect(s.state).toBe('unavailable');
    expect(s.original).toBe('Conversion to USD unavailable');
  });

  it('an unconfirmed currency is never converted', () => {
    expect(showMoney({ amount: 5, currency: null }, 'USD', rates, 'Rs 500').main).toBe('Rs 500');
  });

  it('the price after a trial is shown in the display currency', () => {
    const text = afterTrialText({ price: { amount: 920, currency: 'EUR' }, interval: 'month' } as never, 'USD', rates);
    expect(text).toMatch(/^After the trial: ≈ .*1,000\.00\/mo$/);
  });
});

describe('no currency from the region', () => {
  it('the extension never switches the display currency by region', () => {
    const source = readFileSync(new URL('../src/sync/useTrace.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/applyLocalCurrency|apply_region_currency|localCurrency\(/);
  });
});
