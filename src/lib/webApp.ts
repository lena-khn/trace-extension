/**
 * The Trace Web App, as the extension talks to it. Pure (no Chrome APIs) so the build and the tests
 * use the same rules.
 */

/** The Web App's origin (scheme, host, port), or null for a missing or unsafe address. */
export function webAppOrigin(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    // Only https, except a local development server.
    if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) return null;
    return u.origin;
  } catch {
    return null;
  }
}

/**
 * The manifest's externally_connectable: only the Web App's pages may message this extension (Chrome
 * enforces it; the background checks the sender's origin again). No address: no field at all.
 */
export function externallyConnectable(url: string | null | undefined): { matches: string[] } | null {
  const origin = webAppOrigin(url);
  return origin ? { matches: [`${origin}/*`] } : null;
}

/**
 * Messages the Web App may send; anything else is ignored.
 * - trace:open: the tab Open Full Dashboard created asks for its code. signedInAs: the Trace account
 *   that page is already signed in to (a user id), so no code is issued for the same account.
 * - trace:switch: "Continue as" / "Switch to": a single-use code for this extension's account.
 * - trace:handoff: the same for Web App builds older than trace:switch (a one-time login token).
 */
export type WebAppMessage =
  | { type: 'trace:who' }
  | { type: 'trace:handoff' }
  | { type: 'trace:switch' }
  | { type: 'trace:open'; signedInAs: string | null };

const USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function asWebAppMessage(value: unknown): WebAppMessage | null {
  const v = value as { type?: unknown; signedInAs?: unknown } | null;
  const type = v?.type;
  if (type === 'trace:open') {
    const id = typeof v?.signedInAs === 'string' && USER_ID.test(v.signedInAs) ? v.signedInAs.toLowerCase() : null;
    return { type, signedInAs: id };
  }
  return type === 'trace:who' || type === 'trace:handoff' || type === 'trace:switch' ? { type } : null;
}

/**
 * "Open Full Dashboard" signs the Web App in as the same account. The click records a pending open for
 * the ONE tab it creates (chrome.storage.session: memory only, gone when Chrome closes). When that tab
 * loads the Web App signed out, it asks (trace:open); the open is used up on the first ask, and only
 * then is a 60-second, single-use code fetched from the backend (web-handoff) and handed over.
 */
export const PENDING_OPEN_KEY = 'trace:pending-open';

/** How long after the click the opened tab may ask. */
export const PENDING_OPEN_MS = 60_000;

/** The page Open Full Dashboard lands on. */
export const DASHBOARD_PATH = '/overview';

export type PendingOpen = { tabId: number; userId: string; path: string; at: number };

export function dashboardUrl(appUrl: string): string | null {
  const origin = webAppOrigin(appUrl);
  return origin ? `${origin}${DASHBOARD_PATH}` : null;
}

/** Saved opens, minus the expired ones (at most a handful: one per click). */
export function livePending(saved: unknown, now: number): PendingOpen[] {
  if (!Array.isArray(saved)) return [];
  return saved.filter(
    (p): p is PendingOpen =>
      !!p &&
      typeof p.tabId === 'number' &&
      typeof p.userId === 'string' &&
      typeof p.path === 'string' &&
      typeof p.at === 'number' &&
      now - p.at >= 0 &&
      now - p.at < PENDING_OPEN_MS,
  ).slice(-5);
}

/**
 * The pending open this tab may use, and what stays saved. Only the tab the click created, still on
 * the Web App's origin at the page it was opened for (Sign-in pages may add nothing but ?/#).
 */
export function takePending(
  saved: unknown,
  sender: { tabId?: number; url?: string; origin?: string },
  webOrigin: string,
  now: number,
): { open: PendingOpen | null; rest: PendingOpen[] } {
  const live = livePending(saved, now);
  if (sender.tabId == null || sender.origin !== webOrigin) return { open: null, rest: live };
  const mine = live.find((p) => p.tabId === sender.tabId) ?? null;
  // Used up on the first ask, whatever happens next.
  const rest = live.filter((p) => p.tabId !== sender.tabId);
  if (!mine) return { open: null, rest };
  let path: string | null = null;
  try {
    const u = new URL(sender.url ?? '');
    path = u.origin === webOrigin ? u.pathname : null;
  } catch {
    path = null;
  }
  return { open: path === mine.path ? mine : null, rest };
}
