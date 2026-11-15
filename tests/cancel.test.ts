import { describe, expect, it } from 'vitest';
import type { MerchantScript, PageCheck } from '../src/cancel/contract';
import { compareVersions, decideButton, type Automation } from '../src/cancel/decide';
import type { ProbeRequest, ProbeResult } from '../src/cancel/probe';
import { MERCHANT_SCRIPTS, validateScript } from '../src/cancel/registry';
import { runScript, type TabDriver } from '../src/cancel/runner';

// A made-up merchant for tests only. Real merchant scripts live in src/cancel/merchants/.
const script: MerchantScript = {
  key: 'mockflix',
  version: '1.0.0',
  name: 'Mockflix',
  domains: ['www.mockflix.test'],
  accountUrl: 'https://www.mockflix.test/account',
  loginUrl: 'https://www.mockflix.test/login',
  environments: ['chrome'],
  timeouts: { pageMs: 5000, loginMs: 20000, confirmationMs: 5000 },
  states: {
    signedIn: { anyOf: [{ css: '#account' }] },
    signedOut: { anyOf: [{ css: '#login-form' }] },
    mfa: { anyOf: [{ css: '#otp' }] },
    captcha: { anyOf: [{ css: '.captcha' }] },
  },
  plan: { css: '#plan' },
  steps: [
    { id: 'open_cancel', describe: 'Opening cancel', page: { anyOf: [{ css: '#account' }] }, click: { css: 'a', text: 'Cancel membership' } },
    { id: 'finish', describe: 'Finishing', page: { urlIncludes: '/cancel', anyOf: [{ css: '#cancel-page' }] }, click: { css: 'button', text: 'Finish cancellation' }, final: true },
  ],
  success: { anyOf: [{ css: '#cancelled' }] },
};

const automation = (over: Partial<Automation> = {}): Automation => ({
  guideKey: 'mockflix',
  available: true,
  reason: null,
  scriptId: 's1',
  scriptVersion: '1.0.0',
  minExtensionVersion: '0.2.0',
  environments: ['chrome'],
  ...over,
});

describe('Cancel or Review', () => {
  const scripts = { mockflix: script };

  it('Cancel only when the backend, this build and this browser all agree', () => {
    expect(decideButton(automation(), scripts, '0.2.0', 'chrome').kind).toBe('cancel');
  });

  it('anything else is Review, with the reason', () => {
    const review = (a: Automation | null, s: Record<string, MerchantScript> = scripts, v = '0.2.0', env: 'chrome' | 'edge' = 'chrome') => {
      const d = decideButton(a, s, v, env);
      return d.kind === 'review' ? d.reason : 'cancel';
    };
    expect(review(null)).toBe('unknown');
    expect(review(automation({ available: false, reason: 'no_script' }))).toBe('no_script');
    expect(review(automation({ available: false, reason: 'suspended' }))).toBe('suspended');
    expect(review(automation({ available: false, reason: 'tests_stale' }))).toBe('tests_stale');
    expect(review(automation({ available: false, reason: 'something new' }))).toBe('unknown');
    expect(review(automation(), {})).toBe('not_in_this_build');
    expect(review(automation({ scriptVersion: '1.1.0' }))).toBe('not_in_this_build');
    expect(review(automation({ minExtensionVersion: '0.3.0' }))).toBe('update_extension');
    expect(review(automation(), scripts, '0.2.0', 'edge')).toBe('unsupported_browser');
    const broken = { mockflix: { ...script, steps: script.steps.map((s) => ({ ...s, final: false })) } };
    expect(review(automation(), broken)).toBe('invalid_script');
  });

  it('a cancellation URL alone never earns Cancel: no script ships in this build yet', () => {
    expect(Object.keys(MERCHANT_SCRIPTS)).toEqual([]);
    expect(decideButton(automation({ guideKey: 'netflix' }), MERCHANT_SCRIPTS, '9.9.9', 'chrome').kind).toBe('review');
  });

  it('compares versions numerically', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
  });
});

describe('script validation', () => {
  it('accepts a well-formed script', () => {
    expect(validateScript(script)).toEqual([]);
  });

  it('refuses unsafe ones', () => {
    expect(validateScript({ ...script, accountUrl: 'https://evil.test/account' })).toContain(
      'https://evil.test/account is not on the script’s domains'.replace('’', "'"),
    );
    expect(validateScript({ ...script, loginUrl: 'http://www.mockflix.test/login' }).length).toBeGreaterThan(0);
    const blind = { ...script, steps: [script.steps[0]!, { ...script.steps[1]!, click: { css: 'button' } }] };
    expect(validateScript(blind)).toContain('the final click must match the button text');
    const early = { ...script, steps: [script.steps[1]!, script.steps[0]!] };
    expect(validateScript(early)).toContain('the final step must be last');
    expect(validateScript({ ...script, version: '1.0' })).toContain('version must be x.y.z');
  });
});

/** A fake merchant site: pages are sets of element ids; clicks move between pages. */
type Page = { url: string; host?: string; ids: string[]; plan?: string; clicks?: Record<string, string> };

function fakeSite(pages: Record<string, Page>, start: string, options: { loginAfterPolls?: number; closeAt?: string } = {}) {
  let current = start;
  let open = true;
  let polls = 0;
  let clock = 0;
  const clicked: string[] = [];
  const matches = (check: PageCheck) => {
    const page = pages[current]!;
    if (check.urlIncludes && !page.url.includes(check.urlIncludes)) return false;
    return check.anyOf.some((sel) => {
      const id = sel.css.replace('#', '').replace('.', '');
      if (page.ids.includes(id)) return true;
      return !!sel.text && Object.keys(page.clicks ?? {}).some((label) => label.toLowerCase() === sel.text!.toLowerCase());
    });
  };
  const driver: TabDriver = {
    async open() {
      return 1;
    },
    async navigate() {
      current = pages.account ? 'account' : current;
    },
    async waitForLoad() {
      return open ? 'loaded' : 'closed';
    },
    async host() {
      return open ? (pages[current]!.host ?? 'www.mockflix.test') : null;
    },
    async probe(_tab, request: ProbeRequest): Promise<ProbeResult | null> {
      if (!open) return null;
      if (options.closeAt === current) {
        open = false;
        return null;
      }
      if (current === 'login' && options.loginAfterPolls !== undefined && ++polls > options.loginAfterPolls) current = 'account';
      const matched: Record<string, boolean> = {};
      for (const [k, c] of Object.entries(request.checks)) matched[k] = matches(c);
      let click: ProbeResult['click'] = null;
      if (request.click) {
        const target = Object.entries(pages[current]!.clicks ?? {}).find(([label]) => label.toLowerCase() === request.click!.text?.toLowerCase());
        if (target) {
          clicked.push(target[0]);
          current = target[1];
          click = 'clicked';
        } else click = 'not_found';
      }
      return { matched, read: request.read ? (pages[current]!.plan ?? null) : null, click };
    },
    async wait(ms) {
      clock += ms;
    },
    now: () => clock,
  };
  return { driver, clicked };
}

const site: Record<string, Page> = {
  account: { url: 'https://www.mockflix.test/account', ids: ['account'], plan: 'standard with ads', clicks: { 'Cancel membership': 'cancel' } },
  cancel: { url: 'https://www.mockflix.test/cancel', ids: ['cancel-page'], clicks: { 'Finish cancellation': 'done' } },
  done: { url: 'https://www.mockflix.test/cancel/done', ids: ['cancelled'] },
};

const hooks = (confirm = true) => {
  const log: string[] = [];
  return {
    log,
    hooks: {
      progress: (t: string) => log.push(t),
      signInNeeded: () => log.push('SIGN_IN'),
      confirmFinal: async () => {
        log.push('CONFIRM?');
        return confirm;
      },
    },
  };
};

describe('runner', () => {
  it('signed in: checks the plan, asks before the last click, waits for the merchant’s success page', async () => {
    const { driver, clicked } = fakeSite(site, 'account');
    const h = hooks();
    const result = await runScript(script, driver, h.hooks, { plan: 'Standard' });
    expect(result.outcome).toBe('merchant_confirmed');
    expect(clicked).toEqual(['Cancel membership', 'Finish cancellation']);
    expect(h.log.indexOf('CONFIRM?')).toBeLessThan(h.log.indexOf('Waiting for Mockflix to confirm'));
  });

  it('the user says no at the last step: nothing final is clicked', async () => {
    const { driver, clicked } = fakeSite(site, 'account');
    const result = await runScript(script, driver, hooks(false).hooks, { plan: null });
    expect(result).toMatchObject({ outcome: 'user_stopped', failedStep: 'finish' });
    expect(clicked).toEqual(['Cancel membership']);
  });

  it('signed out: waits for the user to sign in on the merchant page, once, then continues', async () => {
    const pages = { ...site, login: { url: 'https://www.mockflix.test/login', ids: ['login-form'] } };
    const { driver } = fakeSite(pages, 'login', { loginAfterPolls: 3 });
    const h = hooks();
    expect((await runScript(script, driver, h.hooks, { plan: null })).outcome).toBe('merchant_confirmed');
    expect(h.log.filter((l) => l === 'SIGN_IN')).toHaveLength(1);
  });

  it('never signs in: stops with login_required', async () => {
    const pages = { ...site, login: { url: 'https://www.mockflix.test/login', ids: ['login-form'] } };
    const { driver } = fakeSite(pages, 'login');
    expect((await runScript(script, driver, hooks().hooks, { plan: null })).outcome).toBe('login_required');
  });

  it('MFA or CAPTCHA: stops and leaves it to the user', async () => {
    for (const [id, outcome] of [['otp', 'mfa_required'], ['captcha', 'captcha_required']] as const) {
      const { driver, clicked } = fakeSite({ ...site, check: { url: 'https://www.mockflix.test/verify', ids: [id] } }, 'check');
      expect((await runScript(script, driver, hooks().hooks, { plan: null })).outcome).toBe(outcome);
      expect(clicked).toEqual([]);
    }
  });

  it('another plan on this account: wrong_account, nothing clicked', async () => {
    const { driver, clicked } = fakeSite(site, 'account');
    expect((await runScript(script, driver, hooks().hooks, { plan: 'Premium' })).outcome).toBe('wrong_account');
    expect(clicked).toEqual([]);
  });

  it('a redirect off the merchant’s domains stops the run', async () => {
    const { driver } = fakeSite({ ...site, account: { ...site.account!, host: 'phish.test' } }, 'account');
    expect((await runScript(script, driver, hooks().hooks, { plan: null })).outcome).toBe('unexpected_redirect');
  });

  it('a changed page: the expected button is missing', async () => {
    const changed = { ...site, account: { ...site.account!, clicks: { 'Manage plan': 'cancel' } } };
    const { driver } = fakeSite(changed, 'account');
    expect(await runScript(script, driver, hooks().hooks, { plan: null })).toMatchObject({ outcome: 'selector_missing', failedStep: 'open_cancel' });
  });

  it('a changed page: an unknown layout', async () => {
    const { driver } = fakeSite({ ...site, account: { url: 'https://www.mockflix.test/account', ids: ['redesign'] } }, 'account');
    expect((await runScript(script, driver, hooks().hooks, { plan: null })).outcome).toBe('unexpected_page');
  });

  it('no success page after the last click: confirmation_missing, never success', async () => {
    const { driver } = fakeSite({ ...site, done: { url: 'https://www.mockflix.test/cancel/oops', ids: ['error'] } }, 'account');
    expect(await runScript(script, driver, hooks().hooks, { plan: null })).toMatchObject({
      outcome: 'confirmation_missing',
      failedStep: 'wait_confirmation',
    });
  });

  it('the user closes the tab: tab_closed', async () => {
    const { driver } = fakeSite(site, 'account', { closeAt: 'cancel' });
    expect((await runScript(script, driver, hooks().hooks, { plan: null })).outcome).toBe('tab_closed');
  });
});
