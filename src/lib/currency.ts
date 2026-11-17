/**
 * The display currency: one currency for every amount the extension shows, the same rules and the
 * same currency list as the Trace Web App (its src/currency.ts).
 *
 * - Saved on the Trace profile (profiles.currency), shared with the Web App and the phone app, so it
 *   follows the user everywhere. A new user is USD; Trace never picks a currency from the region.
 * - Stored subscription amounts and currencies never change: amounts are converted only to be shown.
 * - Rates are the backend's exchange_rates (units per US dollar). A missing rate is never invented:
 *   the amount is shown as billed and says conversion is unavailable.
 * - Changing the currency saves the profile and reloads Trace's own data. It never reads Gmail again.
 */
import { convert, formatMoney, type Rates } from './money';

export const DEFAULT_CURRENCY = 'USD';

/**
 * Always offered, whether or not rates have loaded (60 widely used ISO 4217 currencies). Every other
 * currency the rate feed covers is offered too.
 */
export const CORE_CURRENCIES = [
  'USD', 'EUR', 'GBP', 'JPY', 'CNY', 'INR', 'PKR', 'CAD', 'AUD', 'NZD',
  'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'RON', 'BGN', 'TRY',
  'RUB', 'UAH', 'ILS', 'AED', 'SAR', 'QAR', 'KWD', 'BHD', 'OMR', 'JOD',
  'EGP', 'MAD', 'NGN', 'KES', 'GHS', 'ZAR', 'BRL', 'MXN', 'ARS', 'CLP',
  'COP', 'PEN', 'UYU', 'SGD', 'HKD', 'TWD', 'KRW', 'THB', 'MYR', 'IDR',
  'PHP', 'VND', 'BDT', 'LKR', 'NPR', 'KZT', 'ISK', 'GEL', 'AZN', 'UZS',
] as const;

export type CurrencyOption = {
  code: string;
  name: string;
  symbol: string;
  /** False when Trace has no exchange rate for it right now: amounts can't be converted into it. */
  hasRate: boolean;
};

const names = (() => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'currency', fallback: 'none' });
  } catch {
    return null;
  }
})();

/** "Euro" for EUR; null for a code Intl doesn't know (never offered then). */
export function currencyName(code: string): string | null {
  try {
    return names?.of(code) ?? null;
  } catch {
    return null;
  }
}

/** "€" for EUR, "A$" for AUD (not a bare "$"), the code itself when it has no symbol of its own. */
export function currencySymbol(code: string): string {
  const symbol = (display: 'symbol' | 'narrowSymbol') => {
    try {
      return (
        new Intl.NumberFormat('en', { style: 'currency', currency: code, currencyDisplay: display })
          .formatToParts(0)
          .find((p) => p.type === 'currency')?.value ?? code
      );
    } catch {
      return code;
    }
  };
  const full = symbol('symbol');
  return full === code ? symbol('narrowSymbol') : full;
}

/** Every currency on offer, by name: the core list plus each one the rate feed covers. */
export function currencyOptions(rates: Rates | null): CurrencyOption[] {
  const codes = new Set<string>(CORE_CURRENCIES);
  for (const code of Object.keys(rates?.perUsd ?? {})) if (/^[A-Z]{3}$/.test(code)) codes.add(code);
  const options: CurrencyOption[] = [];
  for (const code of codes) {
    const name = currencyName(code);
    if (!name) continue;
    options.push({
      code,
      name,
      symbol: currencySymbol(code),
      hasRate: code === DEFAULT_CURRENCY || !!rates?.perUsd[code],
    });
  }
  return options.sort((a, b) => a.name.localeCompare(b.name));
}

/** Matches the code, the name or the symbol, ignoring case and accents ("eur", "euro", "€"). */
export function searchCurrencies(options: CurrencyOption[], query: string): CurrencyOption[] {
  const fold = (t: string) =>
    t
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase();
  const q = fold(query.trim());
  if (!q) return options;
  return options.filter(
    (o) => fold(o.code).includes(q) || fold(o.name).includes(q) || fold(o.symbol) === q,
  );
}

/** An amount ready to show: the main line in the display currency and what it was billed as. */
export type Shown = {
  main: string;
  /** The billed amount under a converted one; or why it isn't converted. */
  original: string | null;
  state: 'same' | 'converted' | 'unavailable' | 'unconfirmed';
};

/**
 * An amount in the display currency. Converted: "≈ €9.20" with the billed "$10.00" underneath. No
 * rate: the billed amount, saying conversion to the display currency is unavailable. No confirmed
 * currency: the amount as the email wrote it. Display unknown (nothing loaded yet): as billed.
 */
export function showMoney(
  money: { amount: number; currency: string | null },
  display: string | null,
  rates: Rates | null,
  asWritten: string | null = null,
): Shown {
  if (!money.currency)
    return {
      main: asWritten ?? formatMoney({ amount: money.amount, currency: null }),
      original: 'Currency not confirmed',
      state: 'unconfirmed',
    };
  if (!display || money.currency === display)
    return { main: formatMoney({ amount: money.amount, currency: money.currency }), original: null, state: 'same' };
  const converted = convert({ amount: money.amount, currency: money.currency }, display, rates);
  if (!converted)
    return {
      main: formatMoney({ amount: money.amount, currency: money.currency }),
      original: `Conversion to ${display} unavailable`,
      state: 'unavailable',
    };
  return {
    main: `≈ ${formatMoney(converted)}`,
    original: formatMoney({ amount: money.amount, currency: money.currency }),
    state: 'converted',
  };
}
