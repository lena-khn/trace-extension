import type { User } from '@supabase/supabase-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { signInWithGoogle, signOut } from '../api/auth';
import {
  applyLocalCurrency,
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
} from '../api/data';
import { fetchAwaitingProof, fetchCardRoutes } from '../api/cancellation';
import { fetchActiveTrials } from '../api/trials';
import { connectGmail, disconnectGmail } from '../api/gmail';
import { requestCheck, unregisterInstall } from '../api/notifications';
import { errorCode, trackLater } from '../api/analytics';
import { isAdmin } from '../api/admin';
import { supabase } from '../api/supabase';
import { isConfigured } from '../lib/config';
import { localCurrency } from '../lib/localCurrency';
import { LOAD_TIMEOUT_MS, withTimeout } from '../lib/timeout';
import { clearCache, markRegionApplied, readCache, regionApplied as regionAlreadyApplied, writeCache } from './cache';
import type { Actions, Activity, TraceUser, ViewState } from '../types';
import { deriveView, type Loaded } from './view';

/** While an inbox is being read, check for new results this often. */
/** A burst of changes (a scan saving many rows) becomes one reload. */
const LIVE_DEBOUNCE_MS = 800;
const SCANNING_REFRESH_MS = 15_000;
/** Otherwise refresh this often while the page is open (and whenever it comes back into view). */
const IDLE_REFRESH_MS = 5 * 60_000;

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

  // Session: read once, then follow sign-in, sign-out and token refreshes.
  useEffect(() => {
    if (!supabase) return;
    withTimeout(supabase.auth.getSession(), LOAD_TIMEOUT_MS, 'session')
      .then(({ data: s }) => {
        setUser(s.session ? toUser(s.session.user) : null);
        setUserId(s.session?.user.id ?? null);
      })
      .catch((caught: unknown) => {
        console.error(
          '[trace] session not read',
          caught instanceof Error ? caught.message : 'unknown',
        );
        setSessionStuck(true);
      });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session ? toUser(session.user) : null);
      setUserId(session?.user.id ?? null);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  // Once per sign-in: the region's currency becomes the display currency if none was ever chosen.
  const regionApplied = useRef<string | null>(null);

  const load = useCallback(async () => {
    const id = ++loadId.current;
    setLoading(true);
    try {
      const uid = (await supabase?.auth.getSession())?.data.session?.user.id ?? null;
      // Asked once per account from this Chrome (remembered across opens), not on every open.
      if (uid && regionApplied.current !== uid) {
        regionApplied.current = uid;
        if (!(await regionAlreadyApplied(uid))) {
          const applied = await applyLocalCurrency(localCurrency()).then(() => true, () => false);
          if (applied) void markRegionApplied(uid);
        }
      }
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
        otherInboxes: scope.otherInboxes,
        at: new Date().toISOString(),
      };
      setData(fresh);
      setFailed(false);
      // Kept for the next open (every inbox only: a filtered view is never the copy shown at start).
      if (uid && !inbox) void writeCache(uid, fresh);
    } catch (caught) {
      if (id !== loadId.current) return;
      console.error('[trace] load failed', caught instanceof Error ? caught.message : 'unknown');
      trackLater('extension_error', {
        step: 'load',
        error_code: errorCode(caught instanceof Error ? caught.message : 'unknown'),
      });
      setFailed(true);
    } finally {
      if (id === loadId.current) setLoading(false);
    }
  }, []);

  // A different account (or signing out) never shows the previous account's data.
  useEffect(() => {
    loadId.current++;
    setSelectedInbox(null);
    setData(null);
    setFailed(false);
    if (userId) {
      // The last dashboard this Chrome loaded for this account shows at once; the load replaces it.
      const forUser = userId;
      const at = loadId.current;
      void readCache(forUser).then((cached) => {
        if (cached && loadId.current === at + 1) setData((current) => current ?? cached);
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
      void signInWithGoogle().then((r) => {
        if (r.status === 'done') trackLater('extension_activated');
        // Attach this Chrome to the account now, so its notifications start without waiting for the alarm.
        if (r.status === 'done') requestCheck();
        if (r.status === 'error')
          trackLater('extension_error', { step: 'sign_in', error_code: 'sign_in_failed' });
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
        if (r.status === 'done') await load();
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
        if (r.status === 'done') await load();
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
        .then(() => load())
        .catch(() => {
          if (before) setData(before);
          setActivity({
            busy: null,
            notice: { tone: 'error', text: 'Currency not changed. Try again.' },
          });
        });
    },
    // A stuck session read can only be retried by starting the page again.
    retry: () => (sessionStuck ? window.location.reload() : void load()),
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
