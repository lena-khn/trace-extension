// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* The popup and side panel's loading: the saved copy first, never a blank or endless "Loading…". */

const session = { user: { id: 'user-1', email: 'me@example.com', user_metadata: { full_name: 'Sam Lee' } } };
const api = vi.hoisted(() => ({
  getSession: vi.fn(),
  fetchAccounts: vi.fn(),
  fetchExtensionInbox: vi.fn(),
  storage: new Map<string, unknown>(),
}));

vi.stubGlobal('chrome', {
  storage: {
    local: {
      get: async (key: string | null) =>
        key == null ? Object.fromEntries(api.storage) : api.storage.has(key) ? { [key]: api.storage.get(key) } : {},
      set: async (items: Record<string, unknown>) => {
        for (const [k, v] of Object.entries(items)) api.storage.set(k, v);
      },
      remove: async (keys: string | string[]) => {
        for (const k of Array.isArray(keys) ? keys : [keys]) api.storage.delete(k);
      },
    },
  },
  runtime: { sendMessage: async () => undefined, getManifest: () => ({ version: 'test' }) },
});

vi.mock('../src/lib/config', async (original) => ({
  ...(await original<typeof import('../src/lib/config')>()),
  isConfigured: true,
  supabaseUrl: 'https://abcd.supabase.co',
  supabaseAnonKey: 'anon',
}));
vi.mock('../src/api/supabase', () => {
  const channel = { on: () => channel, subscribe: () => channel };
  return {
    MISSING_FUNCTION: 'PGRST202',
    supabase: {
      auth: {
        getSession: api.getSession,
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
      },
      channel: () => channel,
      removeChannel: async () => undefined,
      rpc: async () => ({ data: null, error: null }),
    },
  };
});
vi.mock('../src/api/data', async (original) => ({
  ...(await original<typeof import('../src/api/data')>()),
  fetchAccounts: api.fetchAccounts,
  fetchExtensionInbox: api.fetchExtensionInbox,
  fetchSpending: async () => null,
  fetchSubscriptions: async () => [],
  fetchSubscriptionSources: async () => new Map(),
  fetchRates: async () => null,
  fetchSavings: async () => null,
  fetchPriceIncreases: async () => [],
  refreshRates: async () => false,
}));
vi.mock('../src/api/cancellation', async (original) => ({
  ...(await original<typeof import('../src/api/cancellation')>()),
  fetchCardRoutes: async () => ({}),
  fetchAwaitingProof: async () => [],
}));
vi.mock('../src/api/trials', async (original) => ({
  ...(await original<typeof import('../src/api/trials')>()),
  fetchActiveTrials: async () => [],
}));
vi.mock('../src/api/admin', () => ({ isAdmin: async () => false }));
vi.mock('../src/api/notifications', async (original) => ({
  ...(await original<typeof import('../src/api/notifications')>()),
  requestCheck: () => undefined,
}));
vi.mock('../src/api/analytics', async (original) => ({
  ...(await original<typeof import('../src/api/analytics')>()),
  trackLater: vi.fn(),
}));

const { useTrace } = await import('../src/sync/useTrace');
const { LOAD_TIMEOUT_MS } = await import('../src/lib/timeout');
const { cacheKey, readCache, savedSessionUser } = await import('../src/sync/cache');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Result = ReturnType<typeof useTrace>;
let root: Root | null = null;
function mountHook(): { current: () => Result } {
  let latest: Result | null = null;
  function Probe() {
    latest = useTrace();
    return null;
  }
  root = createRoot(document.createElement('div'));
  act(() => root!.render(createElement(Probe)));
  return { current: () => latest! };
}
const flush = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });

const inboxA = { id: 'a1', email: 'me@example.com', status: 'connected', scanning: false, lastSyncedAt: null, label: null, emailsProcessed: null, pendingEmails: null, firstScanDone: true, olderScanDone: true };
const inboxB = { ...inboxA, id: 'b2', email: 'work@example.com' };
const never = () => new Promise<never>(() => undefined);
const saveSession = () =>
  api.storage.set('sb-abcd-auth-token', JSON.stringify({ refresh_token: 'r', user: session.user }));

beforeEach(() => {
  vi.useFakeTimers();
  api.storage.clear();
  api.getSession.mockResolvedValue({ data: { session } });
  api.fetchAccounts.mockResolvedValue([inboxA]);
  api.fetchExtensionInbox.mockResolvedValue('a1');
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('extension loading', () => {
  it('shows the saved copy while the session check and the fresh load are still running', async () => {
    saveSession();
    api.storage.set(cacheKey('user-1'), { at: new Date().toISOString(), accounts: [inboxA], subscriptions: [], spending: null });
    api.getSession.mockImplementation(never);
    const hook = mountHook();
    await flush();
    expect(hook.current().view.kind).toBe('empty');
    expect('sync' in hook.current().view && hook.current().view).toMatchObject({ sync: { state: 'syncing' } });
  });

  it('saves the copy for a user with several inboxes too', async () => {
    api.fetchAccounts.mockResolvedValue([inboxA, inboxB]);
    mountHook();
    await flush();
    const saved = await readCache('user-1');
    expect(saved?.accounts.map((a) => a.id)).toEqual(['a1']);
  });

  it('a session read that never finishes, with nothing saved, ends in Try again', async () => {
    api.getSession.mockImplementation(never);
    const hook = mountHook();
    await flush();
    expect(hook.current().view.kind).toBe('loading');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LOAD_TIMEOUT_MS + 10);
    });
    expect(hook.current().view).toMatchObject({ kind: 'error', user: null });
  });

  it('a stalled load ends in Try again, and Try again recovers', async () => {
    api.fetchAccounts.mockImplementationOnce(never);
    const hook = mountHook();
    await flush();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LOAD_TIMEOUT_MS + 10);
    });
    expect(hook.current().view.kind).toBe('error');
    act(() => hook.current().actions.retry());
    await flush();
    expect(hook.current().view.kind).toBe('empty');
  });

  it('several reload signals at once make one load', async () => {
    mountHook();
    await flush();
    expect(api.fetchAccounts).toHaveBeenCalledTimes(1);
    api.fetchAccounts.mockImplementation(never);
    act(() => {
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('online'));
    });
    await flush();
    expect(api.fetchAccounts).toHaveBeenCalledTimes(2);
  });

  it('reads the saved account only when a refresh token is there', async () => {
    expect(await savedSessionUser()).toBeNull();
    saveSession();
    expect(await savedSessionUser()).toEqual({ id: 'user-1', user: { email: 'me@example.com', name: 'Sam' } });
    api.storage.set('sb-abcd-auth-token', JSON.stringify({ user: session.user }));
    expect(await savedSessionUser()).toBeNull();
  });
});
