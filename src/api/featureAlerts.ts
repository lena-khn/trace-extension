import { supabase } from './supabase';
import type { IconName } from '../components/Icon';
import type { ViewState } from '../types';

/**
 * Premium feature alerts in the popup (migration 20261119090000). The Trace server keeps one
 * schedule per account, shared with the Web App: a random 6–12 hours apart, at most 2 a day, the
 * same feature at most once in 7 days, 2 hours away from the Web App's daily Pro popup, never for
 * Pro, never when turned off (in either app). The popup has no page context, so the server picks
 * at random from the library. This file only decides when it is polite to ask.
 */

/** The approved library: the same keys and wording as the Web App (src/featureAlerts.ts there). */
export type AlertFeature =
  | 'renewal_reminders'
  | 'trial_alerts'
  | 'full_monitoring'
  | 'price_increase_alerts'
  | 'savings_history'
  | 'unlimited_inboxes'
  | 'csv_export'
  | 'duplicate_alerts';

export type AlertCopy = { icon: IconName; title: string; body: string };

export const ALERT_COPY: Record<AlertFeature, AlertCopy> = {
  renewal_reminders: {
    icon: 'calendar',
    title: 'Reminders 7, 3 and 1 day before',
    body: 'Pro reminds you a week, three days and a day before every renewal, so none catches you out.',
  },
  trial_alerts: {
    icon: 'sparkle',
    title: 'Know before a trial turns paid',
    body: 'Pro alerts you before each free trial ends, while there’s still time to cancel.',
  },
  full_monitoring: {
    icon: 'check',
    title: 'See every upcoming charge',
    body: 'Pro shows every upcoming charge and trial with its date, not just the next one.',
  },
  price_increase_alerts: {
    icon: 'trendUp',
    title: 'Catch price increases',
    body: 'Pro alerts you when an email shows a subscription now costs more than before.',
  },
  savings_history: {
    icon: 'piggy',
    title: 'Keep your full savings history',
    body: 'Pro keeps every cancellation your providers confirmed and what each one saves you.',
  },
  unlimited_inboxes: {
    icon: 'mail',
    title: 'Connect every Gmail inbox',
    body: 'Pro reads every Gmail account you connect, all in one dashboard.',
  },
  csv_export: {
    icon: 'arrowRight',
    title: 'Export to a spreadsheet',
    body: 'Pro exports every subscription in your account as a CSV file.',
  },
  duplicate_alerts: {
    icon: 'alert',
    title: 'Spot duplicate subscriptions',
    body: 'Pro alerts you when you’re paying for the same service twice.',
  },
};

export function isAlertFeature(value: unknown): value is AlertFeature {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(ALERT_COPY, value);
}

export type ClaimedAlert = { id: string; feature: AlertFeature };

/** Upgrade: the Web App's Plans page, which explains this feature with the real prices. */
export function alertPlansUrl(appUrl: string, feature: AlertFeature): string {
  return `${appUrl.replace(/\/+$/, '')}/plans?source=alert_${feature}`;
}

/* ---------- When it is polite to ask ---------- */

/** Nothing in the first minutes after signing in. */
export const SETTLE_AFTER_SIGN_IN_MS = 3 * 60_000;
/** This install asks the server at most this often (opening the popup again and again stays quiet). */
export const ASK_EVERY_MS = 5 * 60_000;

export type PopupGate = {
  view: ViewState;
  tier: 'free' | 'paid' | null;
  /** The shared setting (null: not loaded, so don't ask). */
  enabled: boolean | null;
  now: number;
  signedInAt: number | null;
  lastAskedAt: number;
};

/**
 * A settled Free user with subscriptions on screen: not while signing in, connecting Gmail or
 * scanning (the popup shows that state), not for Pro, not when turned off, not right after sign-in.
 */
export function canAskInPopup(g: PopupGate): boolean {
  return (
    g.view.kind === 'ready' &&
    g.view.sync.state !== 'syncing' &&
    g.view.accounts.every((a) => !a.scanning) &&
    g.tier === 'free' &&
    g.enabled === true &&
    (g.signedInAt == null || g.now - g.signedInAt >= SETTLE_AFTER_SIGN_IN_MS) &&
    g.now - g.lastAskedAt >= ASK_EVERY_MS
  );
}

const ASKED_KEY = 'trace.featureAlert.askedAt';

export function lastAskedAt(): number {
  try {
    const n = Number(localStorage.getItem(ASKED_KEY));
    return Number.isFinite(n) ? n : 0;
  } catch {
    return 0;
  }
}

export function markAsked(now: number): void {
  try {
    localStorage.setItem(ASKED_KEY, String(now));
  } catch {
    // The server's schedule still keeps alerts rare.
  }
}

/* ---------- Server calls (never throw) ---------- */

function timezone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

export async function claimAlert(): Promise<ClaimedAlert | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc('claim_premium_alert', {
      p_context: 'general',
      p_surface: 'extension',
      p_timezone: timezone(),
    });
    if (error || !data) return null;
    const raw = data as { id?: unknown; feature?: unknown };
    return typeof raw.id === 'string' && isAlertFeature(raw.feature) ? { id: raw.id, feature: raw.feature } : null;
  } catch {
    return null;
  }
}

export function recordAlert(id: string, action: 'dismissed' | 'clicked'): void {
  if (!supabase) return;
  void supabase.rpc('record_premium_alert', { p_id: id, p_action: action }).then(
    () => undefined,
    () => undefined,
  );
}

export async function fetchAlertsEnabled(): Promise<boolean | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc('get_premium_alert_settings');
    if (error || !data) return null;
    const enabled = (data as { enabled?: unknown }).enabled;
    return typeof enabled === 'boolean' ? enabled : null;
  } catch {
    return null;
  }
}

export async function saveAlertsEnabled(enabled: boolean): Promise<boolean> {
  if (!supabase) return false;
  try {
    const { error } = await supabase.rpc('set_premium_alert_settings', { p_enabled: enabled });
    return !error;
  } catch {
    return false;
  }
}

export async function signedInAt(): Promise<number | null> {
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    const at = data.session?.user?.last_sign_in_at;
    const ms = at ? Date.parse(at) : NaN;
    return Number.isFinite(ms) ? ms : null;
  } catch {
    return null;
  }
}
