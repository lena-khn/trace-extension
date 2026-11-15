/// <reference types="chrome" />
// Chrome notifications from Trace's own notification records (migration 20261115118000).
//
// The background service worker checks in on a Chrome alarm (every 15 minutes, and when Chrome
// starts or the side panel asks): it registers this install for the signed-in user, asks the backend
// what this install should show, shows each with chrome.notifications, and records it as shown only
// once Chrome accepted it, so a failure is retried on the next check. The backend decides what is
// worth showing (verified subscriptions only, proof-confirmed cancellations, reminders still ahead,
// the switches below); nothing here invents or rewrites a notification's text, dates or amounts.

export const PREF_KEYS = ['detections', 'renewals', 'trials', 'cancellations', 'price_changes', 'gmail', 'scans'] as const;
export type PrefKey = (typeof PREF_KEYS)[number];
export type Prefs = Record<PrefKey, boolean>;

export const PREF_LABELS: Record<PrefKey, { title: string; text: string }> = {
  detections: { title: 'New subscriptions', text: 'When Trace verifies a subscription it found in your Gmail.' },
  renewals: { title: 'Upcoming payments', text: 'Before a subscription renews, on the dates your emails state.' },
  trials: { title: 'Free trials ending', text: 'Before a free trial’s stated end date.' },
  cancellations: { title: 'Cancellations', text: 'When a cancellation is confirmed by the provider.' },
  price_changes: { title: 'Price changes', text: 'When a verified subscription’s price changes.' },
  gmail: { title: 'Gmail connection', text: 'When an inbox needs reconnecting.' },
  scans: { title: 'Inbox reads', text: 'When Trace finishes the first full read of an inbox.' },
};

export const ALL_ON: Prefs = Object.fromEntries(PREF_KEYS.map((k) => [k, true])) as Prefs;

export function toPrefs(value: unknown): Prefs {
  const v = (value ?? {}) as Record<string, unknown>;
  return Object.fromEntries(PREF_KEYS.map((k) => [k, v[k] !== false])) as Prefs;
}

/* ---------- Where a click goes ---------- */

export type Section = 'renewals' | 'trials' | 'inboxes' | 'subscriptions';
export type PanelRoute = { view: 'subscription'; id: string } | { view: 'section'; section: Section } | { view: 'settings' };

const SECTIONS: readonly Section[] = ['renewals', 'trials', 'inboxes', 'subscriptions'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The backend's route ("subscription:<id>", "section:renewals"); anything else is not followed. */
export function parseRoute(route: string | null | undefined): PanelRoute | null {
  if (!route) return null;
  const [kind, value] = route.split(':');
  if (kind === 'subscription' && value && UUID.test(value)) return { view: 'subscription', id: value.toLowerCase() };
  if (kind === 'section' && (SECTIONS as readonly string[]).includes(value ?? '')) return { view: 'section', section: value as Section };
  if (kind === 'settings') return { view: 'settings' };
  return null;
}

export function routeToHash(r: PanelRoute): string {
  if (r.view === 'subscription') return `#/subscription/${r.id}`;
  if (r.view === 'section') return `#/section/${r.section}`;
  return '#/settings';
}

export function routeFromHash(hash: string): PanelRoute | null {
  const [, kind, value] = hash.replace(/^#/, '').split('/');
  if (kind === 'settings') return { view: 'settings' };
  return parseRoute(kind && value ? `${kind}:${value}` : null);
}

/** Set by a notification click; the side panel follows it once, if it is recent. */
export const OPEN_ROUTE_KEY = 'trace.openRoute';
export const ROUTE_FRESH_MS = 2 * 60_000;
export type OpenRoute = { route: PanelRoute; at: number };

export function freshRoute(value: unknown, now = Date.now()): PanelRoute | null {
  const v = value as Partial<OpenRoute> | null;
  if (!v || typeof v.at !== 'number' || now - v.at > ROUTE_FRESH_MS || !v.route) return null;
  return v.route as PanelRoute;
}

/* ---------- What Chrome shows ---------- */

export type Pending = { id: string; kind: string; title: string; body: string; priority: string; route: string; event_date: string | null };

/** Chrome's notification for one record: the backend's own words, the Trace logo, nothing added. */
export function chromeOptions(n: Pending, iconUrl: string): chrome.notifications.NotificationCreateOptions {
  const critical = n.priority === 'critical';
  return {
    type: 'basic',
    iconUrl,
    title: n.title.slice(0, 120),
    message: n.body.slice(0, 300),
    contextMessage: 'Trace',
    // -1 and -2 make Chrome drop the notification on Windows, Mac and Linux.
    priority: critical ? 2 : n.priority === 'low' ? 0 : 1,
    requireInteraction: critical,
  };
}

export const NOTIFICATION_PREFIX = 'trace:';
export const ROUTES_KEY = 'trace.notificationRoutes';

/* ---------- One check ---------- */

export type CheckDeps = {
  signedIn: () => Promise<boolean>;
  installId: () => Promise<string | null>;
  permission: () => Promise<'granted' | 'denied'>;
  version: () => string | null;
  timezone: () => string | null;
  register: (installId: string, version: string | null, permission: string, timezone: string | null) => Promise<Prefs>;
  pending: (installId: string) => Promise<Pending[]>;
  /** Shows it; false when Chrome refused. */
  show: (notificationId: string, options: chrome.notifications.NotificationCreateOptions) => Promise<boolean>;
  rememberRoute: (notificationId: string, route: string) => Promise<void>;
  markShown: (installId: string, ids: string[]) => Promise<void>;
  iconUrl: string;
};

export type CheckResult = { status: 'signed_out' | 'no_install' | 'blocked' | 'done'; shown: number; failed: number };

export async function checkNotifications(d: CheckDeps): Promise<CheckResult> {
  if (!(await d.signedIn())) return { status: 'signed_out', shown: 0, failed: 0 };
  const install = await d.installId();
  if (!install) return { status: 'no_install', shown: 0, failed: 0 };
  const permission = await d.permission();
  // Registering also tells the backend Chrome's setting, so a blocked install is visible there.
  await d.register(install, d.version(), permission, d.timezone());
  if (permission !== 'granted') return { status: 'blocked', shown: 0, failed: 0 };

  const shown: string[] = [];
  let failed = 0;
  for (const n of await d.pending(install)) {
    const notificationId = `${NOTIFICATION_PREFIX}${n.id}`;
    await d.rememberRoute(notificationId, n.route);
    if (await d.show(notificationId, chromeOptions(n, d.iconUrl))) shown.push(n.id);
    else failed++;
  }
  if (shown.length) await d.markShown(install, shown);
  return { status: 'done', shown: shown.length, failed };
}
