/// <reference types="chrome" />
import { trackLater } from '../api/analytics';
import { installId } from '../api/analytics';
import { browserTimezone, chromePermission, extensionVersion, markClicked, markShown, pendingFor, registerInstall } from '../api/notifications';
import { supabase } from '../api/supabase';
import { traceAppUrl } from '../lib/config';
import {
  DASHBOARD_PATH,
  PENDING_OPEN_KEY,
  asWebAppMessage,
  dashboardUrl,
  livePending,
  takePending,
  webAppOrigin,
} from '../lib/webApp';
import { ensurePushSubscription } from '../api/push';
import {
  NOTIFICATION_PREFIX,
  OPEN_ROUTE_KEY,
  ROUTES_KEY,
  checkNotifications,
  parseRoute,
  routeToHash,
  type OpenRoute,
  type PanelRoute,
} from '../notify/feed';

// Manifest V3 service worker. Chrome can stop it at any time, so it holds no long-running work:
// Gmail scanning and classification run on the Trace backend, and notifications are checked on a
// Chrome alarm (which wakes the worker) rather than by staying alive. Every listener is registered
// at the top level so Chrome can deliver events to a freshly started worker.

const ALARM = 'trace-notifications';
const CHECK_EVERY_MINUTES = 15;
const KEEP_ROUTES = 50;

// Installs and updates, counted in Trace's own database with a random install id (no person, no
// address). Chrome reloads of an unpacked build report "update" too.
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') trackLater('extension_installed', { reason: 'install' });
  if (details.reason === 'update') trackLater('extension_updated', { reason: 'update', previous_version: details.previousVersion ?? 'unknown' });
  void ensureAlarm();
});
chrome.runtime.onStartup.addListener(() => {
  void ensureAlarm();
  void check();
});

async function ensureAlarm() {
  if (!(await chrome.alarms.get(ALARM))) {
    await chrome.alarms.create(ALARM, { delayInMinutes: 1, periodInMinutes: CHECK_EVERY_MINUTES });
  }
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) void check();
});

// On time (20261115160000): Trace sends an empty Web Push the minute a reminder is due. It wakes this
// worker, which fetches and shows what is due through the same check as the alarm. The alarm stays
// as the fallback for a push that never arrives.
type PushWorker = {
  registration?: ServiceWorkerRegistration;
  addEventListener(type: 'push', listener: (event: { waitUntil(promise: Promise<unknown>): void }) => void): void;
};
const worker = self as unknown as PushWorker;
worker.addEventListener('push', (event) => {
  event.waitUntil(check());
});

chrome.runtime.onMessage.addListener((message: unknown, sender, reply) => {
  const type = (message as { type?: string } | null)?.type;
  // Only this extension's own pages (popup, side panel) may open the dashboard.
  if (type === 'trace:open-dashboard' && sender.id === chrome.runtime.id && !sender.tab) {
    void openDashboard().then(reply, () => reply({ status: 'failed' }));
    return true;
  }
  if (type !== 'trace:check-notifications') return;
  void ensureAlarm();
  void check().then((r) => reply(r), () => reply(null));
  return true;
});

// One check at a time: an alarm and a request from the panel can arrive together.
let running: Promise<unknown> | null = null;
function check() {
  running ??= checkNotifications({
    signedIn: async () => {
      if (!supabase) return false;
      // Refreshes an expired session when it can; an ended session means signed out (nothing shown).
      const { data } = await supabase.auth.getSession();
      return !!data.session;
    },
    installId,
    permission: chromePermission,
    version: extensionVersion,
    timezone: browserTimezone,
    register: registerInstall,
    pending: pendingFor,
    show: async (id, options) => {
      try {
        await chrome.notifications.create(id, options);
        return true;
      } catch (caught) {
        console.warn('[notify] not shown', caught instanceof Error ? caught.message : 'unknown');
        return false;
      }
    },
    rememberRoute,
    markShown,
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
  })
    .catch((caught: unknown) => {
      // Offline or the backend failed: nothing was marked shown, so the next alarm retries.
      console.warn('[notify] check failed', caught instanceof Error ? caught.message : 'unknown');
      return null;
    })
    .then(async (result) => {
      // Signed in and registered: keep this install's push subscription saved with Trace.
      await ensurePushSubscription(worker.registration).catch((caught: unknown) =>
        console.warn('[notify] push subscription not saved', caught instanceof Error ? caught.message : 'unknown'),
      );
      return result;
    })
    .finally(() => {
      running = null;
    });
  return running;
}

async function rememberRoute(notificationId: string, route: string) {
  const stored = ((await chrome.storage.local.get(ROUTES_KEY))[ROUTES_KEY] ?? {}) as Record<string, string>;
  stored[notificationId] = route;
  const kept = Object.entries(stored).slice(-KEEP_ROUTES);
  await chrome.storage.local.set({ [ROUTES_KEY]: Object.fromEntries(kept) });
}

// A click opens the right place: the side panel when Chrome allows it from here, else the same
// screen in a tab. The route is also saved so a panel that is already open follows it.
chrome.notifications.onClicked.addListener((notificationId) => {
  if (!notificationId.startsWith(NOTIFICATION_PREFIX)) return;
  void (async () => {
    const routes = ((await chrome.storage.local.get(ROUTES_KEY))[ROUTES_KEY] ?? {}) as Record<string, string>;
    const route: PanelRoute = parseRoute(routes[notificationId]) ?? { view: 'section', section: 'subscriptions' };
    await chrome.storage.local.set({ [OPEN_ROUTE_KEY]: { route, at: Date.now() } satisfies OpenRoute });
    void chrome.notifications.clear(notificationId);
    void markClicked(notificationId.slice(NOTIFICATION_PREFIX.length)).catch(() => {});
    let opened = false;
    try {
      const win = await chrome.windows.getLastFocused();
      if (win.id != null) {
        await chrome.sidePanel.open({ windowId: win.id });
        opened = true;
      }
    } catch {
      // Chrome may not count a notification click as the user action the side panel needs.
    }
    if (!opened) await chrome.tabs.create({ url: chrome.runtime.getURL(`sidepanel/index.html${routeToHash(route)}`), active: true });
  })();
});

// The Trace Web App asks (its sign-in page and dashboard): who is signed in here; when the user
// clicks "Continue as …", a one-time sign-in code for the same Trace account (trace:handoff); and,
// for the tab Open Full Dashboard just created, a 60-second single-use code it redeems itself
// (trace:open). Chrome delivers these only from the origin in the manifest's externally_connectable
// (built from VITE_TRACE_APP_URL); the sender is checked again here. Codes come from the backend
// (web-handoff), travel only in this reply, and are never stored or logged. No session is shared.
const WEB_APP_ORIGIN = webAppOrigin(traceAppUrl);

chrome.runtime.onMessageExternal.addListener((raw: unknown, sender, reply) => {
  const message = asWebAppMessage(raw);
  if (!message || !WEB_APP_ORIGIN || sender.origin !== WEB_APP_ORIGIN) return;
  const answer =
    message.type === 'trace:open'
      ? answerOpen({ tabId: sender.tab?.id, url: sender.url, origin: sender.origin }, message.signedInAs)
      : message.type === 'trace:switch'
        ? answerSwitch()
        : answerWebApp(message.type);
  void answer.then(reply, () => reply({ error: 'failed' }));
  return true;
});

async function answerWebApp(type: 'trace:who' | 'trace:handoff') {
  if (!supabase) return { signedIn: false };
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session) return { signedIn: false };
  if (type === 'trace:who') return { signedIn: true, email: session.user.email ?? null };
  const { data: body, error } = await supabase.functions.invoke<{ tokenHash?: string }>('web-handoff', { body: {} });
  if (error || !body?.tokenHash) {
    console.warn('[web-app] sign-in code not issued', error?.name ?? 'empty');
    return { error: 'failed' };
  }
  return { tokenHash: body.tokenHash };
}

/**
 * "Continue as" / "Switch to" on the Web App: the same 60-second, single-use code as Open Full
 * Dashboard, bound to the Web App's origin and redeemed by that page itself (web-handoff). Travels
 * only in this reply; never stored or logged.
 */
async function answerSwitch() {
  if (!supabase || !WEB_APP_ORIGIN) return { signedIn: false };
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session) return { signedIn: false };
  const { data: body, error } = await supabase.functions.invoke<{ code?: string }>('web-handoff', {
    body: { action: 'issue', origin: WEB_APP_ORIGIN, destination: DASHBOARD_PATH },
  });
  if (error || !body?.code) {
    console.warn('[web-app] switch code not issued', error?.name ?? 'empty');
    trackLater('extension_error', { step: 'auth_switch', error_code: 'code_not_issued' });
    return { error: 'failed' };
  }
  return { code: body.code, userId: session.user.id };
}

/**
 * Open Full Dashboard: checks the session first (renewing an expired one), so a signed-out user gets
 * a message here instead of a tab. Signed in: opens the production Web App's Overview and remembers,
 * for that tab only, that it may sign in as this account.
 */
async function openDashboard(): Promise<{ status: 'opened' | 'signed-out' | 'failed' }> {
  const url = dashboardUrl(traceAppUrl);
  if (!url) return { status: 'failed' };
  let userId: string | null = null;
  let reachable = true;
  if (supabase) {
    try {
      const { data, error } = await supabase.auth.getSession();
      userId = data.session?.user.id ?? null;
      // A renewal that failed on the network is not "signed out": the Web App gets its sign-in page.
      if (error?.name === 'AuthRetryableFetchError') reachable = false;
    } catch {
      reachable = false;
    }
  }
  if (!userId && reachable) return { status: 'signed-out' };
  const tab = await chrome.tabs.create({ url, active: true });
  if (userId && tab.id != null) {
    const now = Date.now();
    const saved = livePending((await chrome.storage.session.get(PENDING_OPEN_KEY))[PENDING_OPEN_KEY], now);
    await chrome.storage.session.set({
      [PENDING_OPEN_KEY]: [...saved, { tabId: tab.id, userId, path: DASHBOARD_PATH, at: now }],
    });
  }
  return { status: 'opened' };
}

/** The opened tab asks for its sign-in code: used up on the first ask; only for the same account. */
async function answerOpen(sender: { tabId?: number; url?: string; origin?: string }, signedInAs: string | null = null) {
  if (!supabase || !WEB_APP_ORIGIN) return { pending: false };
  const saved = (await chrome.storage.session.get(PENDING_OPEN_KEY))[PENDING_OPEN_KEY];
  const { open, rest } = takePending(saved, sender, WEB_APP_ORIGIN, Date.now());
  await chrome.storage.session.set({ [PENDING_OPEN_KEY]: rest });
  if (!open) return { pending: false };
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session) return { pending: true, signedIn: false };
  // Signed out and into another account since the click: that account was not the one asked for.
  if (session.user.id !== open.userId) return { pending: true, error: 'account_changed' };
  // The page is already signed in to this account: nothing to hand over.
  if (signedInAs && signedInAs === session.user.id.toLowerCase()) return { pending: true, same: true, userId: open.userId };
  const { data: body, error } = await supabase.functions.invoke<{ code?: string }>('web-handoff', {
    body: { action: 'issue', origin: WEB_APP_ORIGIN, destination: open.path },
  });
  if (error || !body?.code) {
    console.warn('[web-app] dashboard code not issued', error?.name ?? 'empty');
    trackLater('extension_error', { step: 'auth_open', error_code: 'code_not_issued' });
    return { pending: true, error: 'failed' };
  }
  return { pending: true, code: body.code, userId: open.userId };
}
