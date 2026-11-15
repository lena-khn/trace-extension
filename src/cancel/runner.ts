import type { MerchantScript, PageCheck, RunOutcome, RunResult } from './contract';
import type { ProbeRequest, ProbeResult } from './probe';

/** What the runner needs from the browser. chromeDriver.ts implements it; tests use a fake page. */
export interface TabDriver {
  /** Opens a visible tab and returns its id. */
  open(url: string): Promise<number>;
  navigate(tabId: number, url: string): Promise<void>;
  /** Waits until the tab has loaded. */
  waitForLoad(tabId: number, timeoutMs: number): Promise<'loaded' | 'closed' | 'timeout'>;
  /** The tab's host, or null when it isn't one Trace has permission for (or is unknown). */
  host(tabId: number): Promise<string | null>;
  /** Null when the tab is gone. */
  probe(tabId: number, request: ProbeRequest): Promise<ProbeResult | null>;
  wait(ms: number): Promise<void>;
  now(): number;
}

export type RunHooks = {
  /** A line for the progress view. */
  progress(text: string): void;
  /** Called once when the merchant needs the user to sign in in the tab. */
  signInNeeded(): void;
  /** The last chance to stop. Resolves true only when the user confirms in Trace. */
  confirmFinal(): Promise<boolean>;
};

export type RunContext = {
  /** The plan Trace has for this subscription, when known. */
  plan: string | null;
};

const POLL_MS = 1000;
const LOGIN_POLL_MS = 2000;

class Stop extends Error {
  constructor(
    readonly outcome: RunOutcome,
    readonly step: string | null,
  ) {
    super(outcome);
  }
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Runs one merchant script in a visible tab. Stops at the first thing it doesn't expect; never
 * clicks the final step without the user's confirmation; reports exactly how it ended.
 */
export async function runScript(
  script: MerchantScript,
  driver: TabDriver,
  hooks: RunHooks,
  context: RunContext,
): Promise<RunResult> {
  const started = driver.now();
  let tab = -1;

  const result = (outcome: RunOutcome, failedStep: string | null): RunResult => ({
    outcome,
    failedStep,
    durationMs: Math.max(0, driver.now() - started),
  });

  const probe = async (request: ProbeRequest, step: string) => {
    const host = await driver.host(tab);
    if (host === null || !script.domains.includes(host)) throw new Stop('unexpected_redirect', step);
    const answer = await driver.probe(tab, request);
    if (!answer) throw new Stop('tab_closed', step);
    return answer;
  };

  /** Polls until `check` is true, or stops with `onTimeout`. */
  const waitFor = async (check: PageCheck, timeoutMs: number, step: string, onTimeout: RunOutcome) => {
    const until = driver.now() + timeoutMs;
    for (;;) {
      const answer = await probe({ checks: { c: check } }, step);
      if (answer.matched.c) return;
      if (driver.now() >= until) throw new Stop(onTimeout, step);
      await driver.wait(POLL_MS);
    }
  };

  const load = async (step: string) => {
    const state = await driver.waitForLoad(tab, script.timeouts.pageMs);
    if (state === 'closed') throw new Stop('tab_closed', step);
    if (state === 'timeout') throw new Stop('timeout', step);
  };

  try {
    hooks.progress(`Opening your ${script.name} account`);
    tab = await driver.open(script.accountUrl);
    await load('open_account');

    // Signed in? The merchant's own page says so; Trace reads no cookies.
    const states = script.states;
    const checks: Record<string, PageCheck> = { signedIn: states.signedIn, signedOut: states.signedOut };
    if (states.mfa) checks.mfa = states.mfa;
    if (states.captcha) checks.captcha = states.captcha;

    let asked = false;
    const loginUntil = driver.now() + script.timeouts.loginMs;
    for (;;) {
      const state = (await probe({ checks }, 'detect_login')).matched;
      if (state.captcha) throw new Stop('captcha_required', 'detect_login');
      if (state.mfa) throw new Stop('mfa_required', 'detect_login');
      if (state.signedIn) break;
      if (!state.signedOut) {
        if (!asked) throw new Stop('unexpected_page', 'detect_login');
      } else if (!asked) {
        asked = true;
        hooks.signInNeeded();
        hooks.progress(`Sign in to ${script.name} in the tab that opened`);
      }
      if (driver.now() >= loginUntil) throw new Stop('login_required', 'detect_login');
      await driver.wait(LOGIN_POLL_MS);
    }
    if (asked) {
      // Back to the account page once, after signing in. Never a loop.
      await driver.navigate(tab, script.accountUrl);
      await load('open_account');
      const again = (await probe({ checks: { signedIn: states.signedIn } }, 'detect_login')).matched;
      if (!again.signedIn) throw new Stop('login_failed', 'detect_login');
    }

    // The right subscription: the plan on the page must be the one Trace is cancelling.
    hooks.progress('Checking it’s the right plan');
    const shown = (await probe({ checks: {}, read: script.plan }, 'find_plan')).read;
    if (shown === null) throw new Stop('subscription_not_found', 'find_plan');
    if (context.plan && !shown.includes(norm(context.plan))) throw new Stop('wrong_account', 'find_plan');

    for (const step of script.steps) {
      hooks.progress(step.describe);
      await waitFor(step.page, script.timeouts.pageMs, step.id, 'unexpected_page');
      if (step.final && !(await hooks.confirmFinal())) throw new Stop('user_stopped', step.id);
      if (step.click) {
        const answer = await probe({ checks: {}, click: step.click }, step.id);
        if (answer.click !== 'clicked') throw new Stop('selector_missing', step.id);
      }
    }

    hooks.progress(`Waiting for ${script.name} to confirm`);
    await waitFor(script.success, script.timeouts.confirmationMs, 'wait_confirmation', 'confirmation_missing');
    return result('merchant_confirmed', null);
  } catch (caught) {
    if (caught instanceof Stop) return result(caught.outcome, caught.step);
    return result('script_error', null);
  }
}
