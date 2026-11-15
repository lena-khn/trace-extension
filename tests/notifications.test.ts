import { describe, expect, it } from 'vitest';
import {
  ALL_ON,
  checkNotifications,
  chromeOptions,
  freshRoute,
  parseRoute,
  routeFromHash,
  routeToHash,
  toPrefs,
  type CheckDeps,
  type Pending,
} from '../src/notify/feed';

const SUB = '4eb44949-f7c4-428f-aa73-fa01acf942ae';
const item = (id: string, over: Partial<Pending> = {}): Pending => ({
  id, kind: 'renewal_reminder', title: 'Canva renews in 3 days', body: 'US$12.99 on 18 Nov.', priority: 'normal', route: 'section:renewals', event_date: '2026-11-18', ...over,
});

function deps(over: Partial<CheckDeps> = {}) {
  const calls = { shown: [] as string[], marked: [] as string[][], registered: 0, routes: {} as Record<string, string> };
  const d: CheckDeps = {
    signedIn: async () => true,
    installId: async () => 'install-abc-123',
    permission: async () => 'granted',
    version: () => '0.2.0',
    timezone: () => 'Asia/Karachi',
    register: async () => {
      calls.registered++;
      return ALL_ON;
    },
    pending: async () => [item('n1'), item('n2', { kind: 'gmail_access_lost', priority: 'critical', route: 'section:inboxes' })],
    show: async (id) => {
      calls.shown.push(id);
      return true;
    },
    rememberRoute: async (id, route) => {
      calls.routes[id] = route;
    },
    markShown: async (_install, ids) => {
      calls.marked.push(ids);
    },
    iconUrl: 'chrome-extension://x/icons/icon128.png',
    ...over,
  };
  return { d, calls };
}

describe('checking for notifications', () => {
  it('shows each pending one, remembers where its click goes, and marks only those shown', async () => {
    const { d, calls } = deps();
    expect(await checkNotifications(d)).toEqual({ status: 'done', shown: 2, failed: 0 });
    expect(calls.shown).toEqual(['trace:n1', 'trace:n2']);
    expect(calls.routes['trace:n2']).toBe('section:inboxes');
    expect(calls.marked).toEqual([['n1', 'n2']]);
  });

  it('a notification Chrome refused is not marked, so the next check retries it', async () => {
    const { d, calls } = deps({ show: async (id) => id !== 'trace:n1' });
    expect(await checkNotifications(d)).toEqual({ status: 'done', shown: 1, failed: 1 });
    expect(calls.marked).toEqual([['n2']]);
  });

  it('signed out (or an ended session): nothing is registered or shown', async () => {
    const { d, calls } = deps({ signedIn: async () => false });
    expect((await checkNotifications(d)).status).toBe('signed_out');
    expect([calls.registered, calls.shown.length]).toEqual([0, 0]);
  });

  it('Chrome blocking notifications: the install still reports it, nothing is fetched or marked', async () => {
    let fetched = false;
    const { d, calls } = deps({ permission: async () => 'denied', pending: async () => ((fetched = true), []) });
    expect((await checkNotifications(d)).status).toBe('blocked');
    expect([calls.registered, fetched, calls.marked.length]).toEqual([1, false, 0]);
  });

  it('offline: the failure surfaces to the caller and nothing is marked', async () => {
    const { d, calls } = deps({ pending: async () => Promise.reject(new Error('fetch failed')) });
    await expect(checkNotifications(d)).rejects.toThrow('fetch failed');
    expect(calls.marked).toEqual([]);
  });
});

describe('what Chrome shows', () => {
  it('the backend’s own title and text, the Trace logo, never a priority Chrome drops', () => {
    const o = chromeOptions(item('n1', { priority: 'low' }), 'icon.png');
    expect(o).toMatchObject({ type: 'basic', iconUrl: 'icon.png', title: 'Canva renews in 3 days', message: 'US$12.99 on 18 Nov.', contextMessage: 'Trace', priority: 0 });
    expect(chromeOptions(item('n1', { priority: 'critical' }), 'i').requireInteraction).toBe(true);
    expect(chromeOptions(item('n1'), 'i').priority).toBe(1);
  });
});

describe('where a click goes', () => {
  it('only known routes are followed', () => {
    expect(parseRoute(`subscription:${SUB}`)).toEqual({ view: 'subscription', id: SUB });
    expect(parseRoute('section:trials')).toEqual({ view: 'section', section: 'trials' });
    expect(parseRoute('section:nowhere')).toBeNull();
    expect(parseRoute('subscription:not-an-id')).toBeNull();
    expect(parseRoute('https://evil.example')).toBeNull();
  });

  it('round-trips through the page address (the tab fallback)', () => {
    for (const r of [parseRoute(`subscription:${SUB}`)!, parseRoute('section:inboxes')!, { view: 'settings' as const }]) {
      expect(routeFromHash(routeToHash(r))).toEqual(r);
    }
    expect(routeFromHash('')).toBeNull();
  });

  it('a saved route is followed only while fresh', () => {
    const route = { view: 'section' as const, section: 'renewals' as const };
    expect(freshRoute({ route, at: 1_000 }, 60_000)).toEqual(route);
    expect(freshRoute({ route, at: 1_000 }, 1_000 + 3 * 60_000)).toBeNull();
    expect(freshRoute(null)).toBeNull();
  });
});

describe('switches', () => {
  it('missing means on; only known switches', () => {
    expect(toPrefs({ renewals: false, extra: false })).toEqual({ ...ALL_ON, renewals: false });
    expect(toPrefs(null)).toEqual(ALL_ON);
  });
});
