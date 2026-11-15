import { CURRENCIES } from '../constants/currencies';
import { TIME_ZONE_COUNTRIES } from './timeZoneCountries';

const COUNTRY = /^[A-Z]{2}$/;

/**
 * Where the country came from:
 * time_zone: the phone's time zone, which the network sets from where the phone is. Preferred:
 * many phones keep a Region setting of "United States" wherever they are.
 * region_setting: the phone's Region setting, when the time zone names no country (Etc/UTC).
 */
export type RegionSource = 'time_zone' | 'region_setting';

export type DetectedRegion = { country: string; source: RegionSource } | null;

/** The country a time zone belongs to ("Asia/Karachi" -> "PK"); null for Etc/UTC and the like. */
export function countryFromTimeZone(timeZone: string | null | undefined): string | null {
  return timeZone ? (TIME_ZONE_COUNTRIES[timeZone] ?? null) : null;
}

/**
 * The person's country, from the phone: its time zone first, else its Region setting. An estimate,
 * never a fact about where they are billed: screens show it and let the user change it.
 */
export function detectRegion(input: {
  timeZone: string | null | undefined;
  regionCode: string | null | undefined;
}): DetectedRegion {
  const fromZone = countryFromTimeZone(input.timeZone);
  if (fromZone) {
    return { country: fromZone, source: 'time_zone' };
  }
  const setting = input.regionCode?.toUpperCase() ?? null;
  return setting && COUNTRY.test(setting) ? { country: setting, source: 'region_setting' } : null;
}

/**
 * The official currency of each country, for the currencies Settings offers (src/constants/
 * currencies.ts). Countries using another currency are absent: they keep USD, never a guess.
 * Euro area as of 2026 (Bulgaria from 1 January 2026), plus the countries that use the euro by
 * agreement; US dollar territories and dollarized countries; pound sterling in the UK and Crown
 * Dependencies.
 */
const COUNTRY_CURRENCIES: Readonly<Record<string, string>> = {
  // US dollar
  US: 'USD',
  PR: 'USD',
  GU: 'USD',
  VI: 'USD',
  AS: 'USD',
  MP: 'USD',
  UM: 'USD',
  EC: 'USD',
  SV: 'USD',
  PA: 'USD',
  TL: 'USD',
  FM: 'USD',
  MH: 'USD',
  PW: 'USD',
  BQ: 'USD',
  TC: 'USD',
  VG: 'USD',
  IO: 'USD',
  // Euro
  AT: 'EUR',
  BE: 'EUR',
  BG: 'EUR',
  HR: 'EUR',
  CY: 'EUR',
  EE: 'EUR',
  FI: 'EUR',
  FR: 'EUR',
  DE: 'EUR',
  GR: 'EUR',
  IE: 'EUR',
  IT: 'EUR',
  LV: 'EUR',
  LT: 'EUR',
  LU: 'EUR',
  MT: 'EUR',
  NL: 'EUR',
  PT: 'EUR',
  SK: 'EUR',
  SI: 'EUR',
  ES: 'EUR',
  AD: 'EUR',
  MC: 'EUR',
  SM: 'EUR',
  VA: 'EUR',
  ME: 'EUR',
  XK: 'EUR',
  GF: 'EUR',
  GP: 'EUR',
  MQ: 'EUR',
  RE: 'EUR',
  YT: 'EUR',
  BL: 'EUR',
  MF: 'EUR',
  PM: 'EUR',
  AX: 'EUR',
  // Pound sterling
  GB: 'GBP',
  IM: 'GBP',
  JE: 'GBP',
  GG: 'GBP',
  // One country each
  PK: 'PKR',
  IN: 'INR',
  CA: 'CAD',
  JP: 'JPY',
  CN: 'CNY',
  AE: 'AED',
  SA: 'SAR',
  SG: 'SGD',
  KR: 'KRW',
};

const OFFERED = new Set<string>(CURRENCIES.map((item) => item.code));

/** The display currency for a country, if Settings offers it; null otherwise (USD stays). */
export function regionCurrency(country: string | null | undefined): string | null {
  const code = country ? COUNTRY_CURRENCIES[country] : undefined;
  return code && OFFERED.has(code) ? code : null;
}
