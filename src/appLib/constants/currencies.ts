/**
 * Currencies the user can pick (Settings → Currency, Add Manually), in the design's order. Symbols
 * are for display only; amounts are always formatted with their own ISO code.
 */
export const CURRENCIES = [
  { code: 'USD', name: 'US Dollar', symbol: '$' },
  { code: 'EUR', name: 'Euro', symbol: '€' },
  { code: 'GBP', name: 'British Pound', symbol: '£' },
  { code: 'PKR', name: 'Pakistani Rupee', symbol: 'Rs' },
  { code: 'INR', name: 'Indian Rupee', symbol: '₹' },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'CA$' },
  { code: 'JPY', name: 'Japanese Yen', symbol: '¥' },
  { code: 'CNY', name: 'Chinese Yuan', symbol: 'CN¥' },
  { code: 'AED', name: 'UAE Dirham', symbol: 'AED' },
  { code: 'SAR', name: 'Saudi Riyal', symbol: 'SAR' },
  { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$' },
  { code: 'KRW', name: 'South Korean Won', symbol: '₩' },
] as const;

export type Currency = (typeof CURRENCIES)[number]['code'];

export const CURRENCY_CODES: readonly Currency[] = CURRENCIES.map((currency) => currency.code);

export function isCurrency(value: string): value is Currency {
  return (CURRENCY_CODES as readonly string[]).includes(value);
}

export type CurrencyChoice = { code: string; name: string };

/**
 * Display currencies offered in Settings → Currency (dashboard brief 2026-11-15): the currency of
 * the region the phone is in, and US dollars. A currency saved earlier that is neither stays listed
 * (selected) until the user picks one of the two, so nobody's current setting silently changes.
 * Subscription amounts keep their own currency; this only sets what totals are converted into.
 */
export function displayCurrencyChoices(
  regional: string | null,
  saved: string | null,
): CurrencyChoice[] {
  const codes = [...new Set([regional, 'USD', saved].filter((code): code is string => !!code))];
  return codes.map((code) => ({
    code,
    name: CURRENCIES.find((item) => item.code === code)?.name ?? code,
  }));
}
