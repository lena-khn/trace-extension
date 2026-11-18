import type { User } from '@supabase/supabase-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { signInWithGoogle, signOut } from '../api/auth';
import { fetchDiscovery } from '../api/discovery';
import {
  convertSavings,
  convertSummary,
  fetchPriceIncreases,
  fetchSavings,
  setDisplayCurrency,
  extensionScope,
  fetchAccounts,
  fetchExtensionInbox,
  fetchRates,
  inInbox,
  fromConnectedInbox,
  fetchSpending,
  fetchSubscriptionSources,
  fetchSubscriptions,
  withSources,
  ratesAreStale,
  refreshRates,
} from '../api/data';
import { fetchAwaitingProof, fetchCardRoutes } from '../api/cancellation';
import { fetchActiveTrials } from '../api/trials';
import { connectGmail, disconnectGmail } from '../api/gmail';
import { requestCheck, unregisterInstall } from '../api/notifications';
import { errorCode, trackLater } from '../api/analytics';
import { isAdmin } from '../api/admin';
import { supabase } from '../api/supabase';
import { isConfigured } from '../lib/config';
import { LOAD_TIMEOUT_MS, withTimeout } from '../lib/timeout';
import { reasonCode, sessionOutcome, sessionRetryDelay } from '../lib/authSession';
import { clearCache, readCache, savedSessionUser, writeCache } from './cache';
import { localToday } from '../lib/date';
import type { Actions, Activity, TraceUser, ViewState } from '../types';
import { deriveView, type Loaded } from './view';

/** While an inbox is being read, check for new results this often. */
/** A burst of changes (a scan saving many rows) becomes one reload. */
const LIVE_DEBOUNCE_MS = 800;
const SCANNING_REFRESH_MS = 15_000;
/** Otherwise refresh this often while the page is open (and whenever it comes back into view). */
const IDLE_REFRESH_MS = 5 * 60_000;

/** Milliseconds since this popup or panel opened. */
const sinceOpen = () => Math.round(typeof performance !== 'undefined' ? performance.now() : 0);
const newRequestId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 12);

function toUser(user: User): TraceUser {
  const meta = user.user_metadata as { full_name?: unknown; name?: unknown };
  const name =
    typeof meta.full_name === 'string'
      ? meta.full_name
      : typeof meta.name === 'string'
        ? meta.name
        : null;
  return { email: user.email ?? '', name: name?.split(' ')[0] ?? null };
}

export function useTrace(): { view: ViewState; activity: Activity; actions: Actions } {
  const [user, setUser] = useState<TraceUser | null | undefined>(
    isConfigured && supabase ? undefined : null,
  );
  const [userId, setUserId] = useState<string | null>(null);
  const [data, setData] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [offline, setOffline] = useState(
    () => typeof navigator !== 'undefined' && !navigator.onLine,
  );
  const [activity, setActivity] = useState<Activity>({ busy: null, notice: null });
  const loadId = useRef(0);
  // The extension's one inbox when the user has others; null when it is their only one.
  const [selectedInbox, setSelectedInbox] = useState<string | null>(null);
  // Reading the saved session never finished (seen once right after an extension reload).
  const [sessionStuck, setSessionStuck] = useState(false);
  // A load already running is shared by the timer, the page coming back into view and live changes.
  const inflight = useRef<{ promise: Promise<void>; id: number } | null>(null);
  const timing = useRef<{ session?: number; cached?: number; sent: boolean }>({ sent: false });

  // Trace admins get a menu item for the command center (the server checks again on every read).
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    setAdmin(false);
    if (userId) void isAdmin().then(setAdmin);
  }, [userId]);

  // One "opened" per popup or side panel load, once the session is known (signed out counts too).
  const opened = useRef(false);
  useEffect(() => {
    if (user === undefined || opened.current) return;
    opened.current = true;
    const surface =
      typeof location !== 'undefined' && location.pathname.includes('popup')
        ? 'popup'
        : 'side_panel';
    trackLater('extension_opened', { surface, reason: user ? 'signed_in' : 'signed_out' });
  }, [user]);

  /** Checks the session again now (Try again, back online); set by the session effect. */
  const recheckSession = useRef<() => void>(() => undefined);

  // Session: read once, then follow sign-in, sign-out and token refreshes.
  useEffect(() => {
    if (!supabase) return;
    let checked = false;
    // The account this Chrome was signed in as shows at once, with its saved copy, while
    // supabase-js checks (and maybe renews) the session over the network.
    void savedSessionUser().then((saved) => {
      if (checked || !saved) return;
      setUser((u) => (u === undefined ? saved.user : u));
      setUserId((id) => id ?? saved.id);
    });
    const client = supabase;
    let live = true;
    let attempt = 0;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    // A renewal that failed on the network (or a check that stalled) is never taken for signed out:
    // the saved account and its copy stay, and the check is tried again by itself.
    const unreachable = (reason: string) => {
      if (attempt === 0) {
        console.warn('[auth] session not reachable', reason);
        trackLater('extension_error', { step: 'auth_session', error_code: reason });
      }
      setSessionStuck(true);
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = setTimeout(() => void check(), sessionRetryDelay(attempt++));
    };
    const check = async () => {
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = null;
      let result: Awaited<ReturnType<typeof client.auth.getSession>>;
      try {
        result = await withTimeout(client.auth.getSession(), LOAD_TIMEOUT_MS, 'session');
      } catch {
        if (live && !checked) unreachable('timeout');
        return;
      }
      if (!live || checked) return;
      const outcome = sessionOutcome(result);
      if (outcome === 'unreachable') return unreachable('unreachable');
      checked = true;
      timing.current.session = sinceOpen();
      setSessionStuck(false);
      const s = result.data.session;
      setUser(s ? toUser(s.user) : null);
      setUserId(s?.user.id ?? null);
      if (!s) void clearCache();
    };
    recheckSession.current = () => {
      if (!checked) {
        attempt = 0;
        void check();
      }
    };
    void check();
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      // The check above answers for this open (INITIAL_SESSION would say "signed out" while a renewal
      // only waits for the network).
      if (event === 'INITIAL_SESSION') return;
      if (session) {
        checked = true;
        setSessionStuck(false);
      }
      setUser(session ? toUser(session.user) : null);
      setUserId(session?.user.id ?? null);
    });
    const onOnline = () => recheckSession.current();
    window.addEventListener('online', onOnline);
    return () => {
      live = false;
      if (retryTimer) clearTimeout(retryTimer);
      window.removeEventListener('online', onOnline);
      sub.subscription.unsubscribe();
    };
  }, []);

  // Stale exchange rates are refreshed on the backend at most once per open (never reads Gmail).
  const ratesRefreshed = useRef(false);

  const load = useCallback((fresh = false): Promise<void> => {
    if (!fresh && inflight.current) return inflight.current.promise;
    const id = ++loadId.current;
    const promise = run(id);
    inflight.current = { promise, id };
    return promise;
  }, []);

  const run = async (id: number): Promise<void> => {
    const rid = newRequestId();
    const started = sinceOpen();
    setLoading(true);
    try {
      const uid =
        (await withTimeout(supabase?.auth.getSession() ?? Promise.resolve(null), LOAD_TIMEOUT_MS, 'session'))?.data
          .session?.user.id ?? null;
      // One Gmail account here, whatever the plan: totals and lists are that inbox's alone when the
      // user has others (those are in the Web App).
      const [allAccounts, chosen] = await withTimeout(
        Promise.all([fetchAccounts(), fetchExtensionInbox()]),
        LOAD_TIMEOUT_MS,
        'inbox',
      );
      const scope = extensionScope(allAccounts, chosen);
      const accounts = scope.accounts;
      const inbox = scope.inbox;
      const noInboxHere = accounts.length === 0 && scope.otherInboxes > 0;
      const [
        spending,
        rows,
        sources,
        rates,
        cardRoutes,
        trials,
        awaitingProof,
        savings,
        priceIncreases,
        discovery,
      ] = await withTimeout(
        Promise.all([
          noInboxHere ? Promise.resolve(null) : fetchSpending(inbox, allAccounts.map((a) => a.id)),
          fetchSubscriptions(),
          fetchSubscriptionSources().catch(() => new Map<string, string[]>()),
          fetchRates(),
          fetchCardRoutes(),
          fetchActiveTrials().catch(() => []),
          fetchAwaitingProof().catch(() => []),
          fetchSavings().catch(() => null),
          fetchPriceIncreases().catch(() => []),
          fetchDiscovery().catch(() => null),
        ]),
        LOAD_TIMEOUT_MS,
        'load',
      );
      if (id !== loadId.current) return;
      // Subscriptions found only by a disconnected inbox are kept in the database but not shown.
      const connected = new Set(allAccounts.map((a) => a.id));
      const subscriptions = noInboxHere
        ? []
        : withSources(rows, sources, allAccounts).filter(
            (s) => inInbox(s, inbox) && fromConnectedInbox(s, connected),
          );
      const shownIds = new Set(subscriptions.map((s) => s.id));
      setSelectedInbox(inbox);
      const fresh: Loaded = {
        accounts,
        spending,
        subscriptions,
        rates,
        cardRoutes,
        trials: noInboxHere
          ? []
          : trials.filter(
              (t) =>
                (inbox == null || t.accountIds.includes(inbox)) &&
                (t.accountIds.length === 0 || t.accountIds.some((a) => connected.has(a))),
            ),
        awaitingProof,
        // Savings are counted per Trace login; shown only when this inbox is the user's only one.
        savings: scope.otherInboxes === 0 ? savings : null,
        priceIncreases: priceIncreases.filter((p) => shownIds.has(p.subscriptionId)),
        // Counted over every connected inbox (as savings): shown only when this inbox is the only one,
        // so the figures always match the list here.
        discovery: scope.otherInboxes === 0 ? discovery : null,
        otherInboxes: scope.otherInboxes,
        at: new Date().toISOString(),
      };
      setData(fresh);
      // Rates older than two days: ask the backend for fresh ones once, then reload with them.
      if (!ratesRefreshed.current && ratesAreStale(fresh.rates ?? null, localToday())) {
        ratesRefreshed.current = true;
        void refreshRates().then((updated) => {
          if (updated) void load(true);
        });
      }
      setFailed(false);
      // Kept for the next open. The extension always shows this same scope (its one inbox), so the
      // copy is exactly what the next open shows first.
      // A saved copy never shows the one-time summary again: only a fresh answer from the server does.
      if (uid) void writeCache(uid, fresh.discovery ? { ...fresh, discovery: { ...fresh.discovery, showMoment: false } } : fresh);
      const ms = sinceOpen() - started;
      console.info(`[trace] ${rid} load ${ms}ms`);
      if (!timing.current.sent) {
        timing.current.sent = true;
        trackLater('dashboard_loaded', {
          request_id: rid,
          ms_session: timing.current.session ?? -1,
          ms_cached: timing.current.cached ?? -1,
          ms_fresh: sinceOpen(),
          ms_load: ms,
          failed_count: 0,
        });
      }
    } catch (caught) {
      if (id !== loadId.current) return;
      console.error(`[trace] ${rid} load failed after ${sinceOpen() - started}ms`, caught instanceof Error ? errorCode(caught.message) : 'unknown');
      trackLater('extension_error', {
        step: 'load',
        error_code: errorCode(caught instanceof Error ? caught.message : 'unknown'),
        request_id: rid,
      });
      setFailed(true);
    } finally {
      if (id === loadId.current) setLoading(false);
      if (inflight.current?.id === id) inflight.current = null;
    }
  };

  // A different account (or signing out) never shows the previous account's data.
  useEffect(() => {
    loadId.current++;
    inflight.current = null;
    setSelectedInbox(null);
    setData(null);
    setFailed(false);
    if (userId) {
      // The last dashboard this Chrome loaded for this account shows at once; the load replaces it.
      const forUser = userId;
      const at = loadId.current;
      void readCache(forUser).then((cached) => {
        if (!cached || loadId.current !== at + 1) return;
        timing.current.cached ??= sinceOpen();
        setData((current) => current ?? cached);
      });
      void load();
    }
    // A signed-in panel also attaches this Chrome to the account (switching accounts moves it).
    if (userId) requestCheck();
  }, [userId, load]);

  // Live: a change to one of this user's Home rows (a scan result, or an edit or cancellation made
  // in the app) reloads the dashboard. The event is only a signal; numbers come from the same reads.
  useEffect(() => {
    if (!supabase || !userId) return;
    const client = supabase;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const changed = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void load(), LIVE_DEBOUNCE_MS);
    };
    const channel = client
      .channel(`home:${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'subscriptions', filter: `user_id=eq.${userId}` },
        changed,
      )
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      void client.removeChannel(channel);
    };
  }, [userId, load]);

  // Refresh: faster while an inbox is being read, on coming back into view, and when back online.
  const scanning = data?.accounts.some((a) => a.scanning) ?? false;
  useEffect(() => {
    if (!userId) return;
    const timer = setInterval(
      () => {
        if (document.visibilityState === 'visible') void load();
      },
      scanning ? SCANNING_REFRESH_MS : IDLE_REFRESH_MS,
    );
    const onVisible = () => document.visibilityState === 'visible' && void load();
    const onOnline = () => {
      setOffline(false);
      void load();
    };
    const onOffline = () => setOffline(true);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [userId, scanning, load]);

  const actions: Actions = {
    signIn: () => {
      if (activity.busy) return;
      setActivity({ busy: 'sign-in', notice: null });
      void signInWithGoogle()
        .catch((caught: unknown) => ({
          status: 'error' as const,
          message: 'Could not sign in with Google. Try again.',
          reason: caught instanceof Error ? caught.name : 'unknown',
        }))
        .then((r) => {
          if (r.status === 'done') trackLater('extension_activated');
          // Attach this Chrome to the account now, so its notifications start without waiting for the alarm.
          if (r.status === 'done') requestCheck();
          if (r.status === 'error')
            trackLater('extension_error', { step: 'sign_in', error_code: reasonCode(r.reason ?? 'sign_in_failed') });
          setActivity({
            busy: null,
            notice: r.status === 'error' ? { tone: 'error', text: r.message } : null,
          });
        });
    },
    // This Chrome stops showing the account's notifications first, while it can still prove who it is.
    signOut: () => void Promise.allSettled([unregisterInstall(), clearCache()]).finally(() => signOut()),
    connectGmail: (options) => {
      if (activity.busy) return;
      setActivity({ busy: 'gmail', notice: null });
      void connectGmail(options).then(async (r) => {
        if (r.status === 'done')
          trackLater('extension_gmail_connected', {
            account_id: r.accountId,
            reason: options?.chooseAccount ? 'add' : 'connect',
          });
        if (r.status === 'error')
          trackLater('extension_error', {
            step: 'gmail_connect',
            error_code: 'gmail_connect_failed',
          });
        if (r.status === 'done') await load(true);
        setActivity({
          busy: null,
          notice:
            r.status === 'error'
              ? { tone: 'error', text: r.message }
              : r.status === 'done'
                ? { tone: 'info', text: 'Gmail connected. Scanning now.' }
                : null,
        });
      });
    },
    disconnectGmail: (accountId, keepData) => {
      if (activity.busy) return;
      setActivity({ busy: `disconnect:${accountId}`, notice: null });
      void disconnectGmail(accountId, keepData).then(async (r) => {
        if (r.status === 'error')
          trackLater('extension_error', {
            step: 'gmail_disconnect',
            error_code: 'gmail_disconnect_failed',
          });
        if (r.status === 'done') await load(true);
        setActivity({
          busy: null,
          notice:
            r.status === 'error'
              ? { tone: 'error', text: r.message }
              : {
                  tone: 'info',
                  text: keepData
                    ? 'Inbox disconnected.'
                    : 'Inbox disconnected and its data deleted.',
                },
        });
      });
    },
    openAdmin: admin
      ? () => {
          const url =
            typeof chrome !== 'undefined' && chrome.runtime?.getURL
              ? chrome.runtime.getURL('admin/index.html')
              : '/admin/index.html';
          if (typeof chrome !== 'undefined' && chrome.tabs)
            void chrome.tabs.create({ url, active: true });
          else window.open(url, '_blank', 'noopener');
        }
      : undefined,
    // Instant: every amount switches now from the loaded rates; the choice saves in the background and
    // the server's figures replace these a moment later. Without a rate, it waits for the server.
    setCurrency: (code) => {
      const before = data;
      if (before?.spending) {
        const spending = convertSummary(before.spending, code, before.rates ?? null);
        const savings = before.savings
          ? convertSavings(before.savings, code, before.rates ?? null)
          : null;
        if (spending) setData({ ...before, spending, savings: before.savings ? savings : null });
      }
      void setDisplayCurrency(code)
        .then(() => load(true))
        .catch(() => {
          if (before) setData(before);
          setActivity({
            busy: null,
            notice: { tone: 'error', text: 'Currency not changed. Try again.' },
          });
        });
    },
    // A stuck session read can only be retried by starting the page again.
    retry: () => (sessionStuck ? recheckSession.current() : void load(true)),
    dismissNotice: () => setActivity((a) => ({ ...a, notice: null })),
  };

  return {
    view: deriveView({
      configured: isConfigured && !!supabase,
      user,
      data,
      loading,
      failed,
      offline,
      sessionStuck,
      selectedInbox,
    }),
    activity,
    actions,
  };
}
