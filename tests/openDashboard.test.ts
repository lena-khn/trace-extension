import { describe, expect, it } from 'vitest';
import {
  DASHBOARD_PATH,
  PENDING_OPEN_MS,
  asWebAppMessage,
  dashboardUrl,
  livePending,
  takePending,
  type PendingOpen,
} from '../src/lib/webApp';

const WEB = 'https://tracemoney.app';
const now = 1_000_000;
const open = (tabId: number, at = now - 1_000, userId = 'user-1'): PendingOpen => ({ tabId, userId, path: '/overview', at });
const fromTab = (tabId: number, url = `${WEB}/overview`) => ({ tabId, url, origin: new URL(url).origin });

describe('Open Full Dashboard: where it goes', () => {
  it('always the Web App origin plus /overview, never a path or query from the configured address', () => {
    expect(DASHBOARD_PATH).toBe('/overview');
    expect(dashboardUrl('https://tracemoney.app')).toBe('https://tracemoney.app/overview');
    expect(dashboardUrl('https://tracemoney.app/somewhere?x=1')).toBe('https://tracemoney.app/overview');
    expect(dashboardUrl('http://localhost:8082')).toBe('http://localhost:8082/overview');
    expect(dashboardUrl('http://tracemoney.app')).toBeNull();
    expect(dashboardUrl('')).toBeNull();
  });

  it('accepts trace:open from the Web App alongside who / handoff', () => {
    expect(asWebAppMessage({ type: 'trace:open' })).toEqual({ type: 'trace:open', signedInAs: null });
    const id = '0e6fc2aa-1111-4222-8333-444455556666';
    expect(asWebAppMessage({ type: 'trace:open', signedInAs: id })).toEqual({ type: 'trace:open', signedInAs: id });
    // Anything but a user id is dropped (never an email or a token).
    for (const bad of ['me@example.com', 'eyJhbGciOi.x.y', 42, '../x'])
      expect(asWebAppMessage({ type: 'trace:open', signedInAs: bad })).toEqual({ type: 'trace:open', signedInAs: null });
    expect(asWebAppMessage({ type: 'trace:switch', code: 'x' })).toEqual({ type: 'trace:switch' });
    expect(asWebAppMessage({ type: 'trace:open-dashboard' })).toBeNull();
  });
});

describe('Open Full Dashboard: the pending open', () => {
  it('is used by the tab it created, once', () => {
    const saved = [open(7), open(9)];
    const first = takePending(saved, fromTab(7), WEB, now);
    expect(first.open?.tabId).toBe(7);
    expect(first.rest.map((p) => p.tabId)).toEqual([9]);
    // Asked again (a reload, a second script): nothing left.
    expect(takePending(first.rest, fromTab(7), WEB, now).open).toBeNull();
  });

  it('is never given to another tab, even on the Web App', () => {
    const r = takePending([open(7)], fromTab(8), WEB, now);
    expect(r.open).toBeNull();
    expect(r.rest.map((p) => p.tabId)).toEqual([7]);
  });

  it('is refused from another origin or page, and is used up by that try', () => {
    expect(takePending([open(7)], { tabId: 7, url: 'https://evil.example/overview', origin: 'https://evil.example' }, WEB, now)).toEqual({
      open: null,
      rest: [open(7)],
    });
    const otherPage = takePending([open(7)], fromTab(7, `${WEB}/plans`), WEB, now);
    expect(otherPage.open).toBeNull();
    expect(otherPage.rest).toEqual([]);
    // Query or fragment added by the Web App itself is fine: only the path is compared.
    expect(takePending([open(7)], fromTab(7, `${WEB}/overview?x=1#y`), WEB, now).open?.tabId).toBe(7);
  });

  it('expires after a minute', () => {
    expect(takePending([open(7, now - PENDING_OPEN_MS)], fromTab(7), WEB, now).open).toBeNull();
    expect(takePending([open(7, now - PENDING_OPEN_MS + 1)], fromTab(7), WEB, now).open?.tabId).toBe(7);
    // A clock that went backwards doesn't keep an open alive.
    expect(livePending([open(7, now + 5_000)], now)).toEqual([]);
  });

  it('ignores junk in storage and keeps at most 5', () => {
    expect(livePending(null, now)).toEqual([]);
    expect(livePending([{ tabId: '7' }, null, 3], now)).toEqual([]);
    expect(livePending([1, 2, 3, 4, 5, 6, 7].map((t) => open(t)), now).map((p) => p.tabId)).toEqual([3, 4, 5, 6, 7]);
  });

  it('needs a tab id', () => {
    expect(takePending([open(7)], { url: `${WEB}/overview`, origin: WEB }, WEB, now).open).toBeNull();
  });
});
