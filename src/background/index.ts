/// <reference types="chrome" />
import { trackLater } from '../api/analytics';
import { installId } from '../api/analytics';
import { browserTimezone, chromePermission, extensionVersion, markClicked, markShown, pendingFor, registerInstall } from '../api/notifications';
import { supabase } from '../api/supabase';
import { traceAppUrl } from '../lib/config';
import { asWebAppMessage, cancelWindowPath, webAppOrigin } from '../lib/webApp';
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

chrome.runtime.onMessage.addListener((message: unknown, _sender, reply) => {
  if ((message as { type?: string } | null)?.type !== 'trace:check-notifications') return;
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

// The Trace Web App asks (its sign-in page and dashboard): who is signed in here, and, when the user
// clicks "Continue as …", a one-time sign-in code for the same Trace account. Chrome delivers these
// only from the origin in the manifest's externally_connectable (built from VITE_TRACE_APP_URL); the
// sender is checked again here. The code comes from the backend (web-handoff), is single use and
// short lived, travels only in this reply, and is never stored or logged. No session is shared.
const WEB_APP_ORIGIN = webAppOrigin(traceAppUrl);

chrome.runtime.onMessageExternal.addListener((raw: unknown, sender, reply) => {
  const message = asWebAppMessage(raw);
  if (!message || !WEB_APP_ORIGIN || sender.origin !== WEB_APP_ORIGIN) return;
  if (message.type === 'trace:cancel') {
    // Opens Trace's own Cancel window. Nothing runs until the user starts it there, and the final
    // cancel click needs their Confirm in that window.
    void chrome.windows
      .create({ url: chrome.runtime.getURL(cancelWindowPath(message.subscriptionId)), type: 'popup', width: 420, height: 640, focused: true })
      .then(() => reply({ opened: true }), () => reply({ error: 'failed' }));
    return true;
  }
  void answerWebApp(message.type).then(reply, () => reply({ error: 'failed' }));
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
