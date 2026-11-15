import { displayCurrencyChoices, type CurrencyChoice } from '../appLib/constants/currencies';
import { detectRegion, regionCurrency } from '../appLib/lib/region';

/**
 * The display currency of the person's region, from this browser's time zone (then its language
 * region), with the app's own rule (src/lib/region.ts). Read in the browser; nothing is looked up.
 */
export function localCurrency(): string | null {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? null;
  const regionCode =
    typeof navigator !== 'undefined' ? (new Intl.Locale(navigator.language).region ?? null) : null;
  return regionCurrency(detectRegion({ timeZone, regionCode })?.country);
}

/** The same choices as the app's Settings → Currency: local currency or US dollars. */
export function currencyChoices(saved: string | null): CurrencyChoice[] {
  return displayCurrencyChoices(localCurrency(), saved);
}
