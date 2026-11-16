// COPIED from the trace repo: packages/cancel-engine/src/engine.ts (one-click-cancel-v2). Keep identical;
// tests/autoCancel.test.ts checks the copy against that file when it is present.
/**
 * The in-page interpreter (docs/one-click-cancel-spec.md §7A.3). Bundled into the app binary as a
 * string (scripts/build-cancel-engine.mjs) and injected into the merchant's page; never downloaded.
 *
 * What it does: reads the page's structure and visible text, clicks non-final buttons and retention
 * "no thanks" buttons the script names, and reports step codes. The final cancel button is clicked
 * ONLY after a {t:"confirm"} message, which the app sends only when the user taps Trace's own
 * "Confirm cancel" — and only if the same button (same accessible name) is still there.
 *
 * Never, anywhere in this file: setting or reading input/textarea values, cookies, local or session
 * storage, network calls, opening windows, or evaluating strings. CI greps for these
 * (scripts/check-cancel-engine.mjs) and ESLint forbids them.
 */
import {
  ENGINE_VERSION,
  MAX_TEXT,
  parseAppMessage,
  urlMatches,
  validateScript,
  type CancelScript,
  type Condition,
  type EngineMessage,
  type FailCode,
  type Find,
  type Step,
} from './core';

/** The page APIs the engine uses (a real window, or jsdom in tests). */
export type PageWindow = {
  document: Document;
  location: { href: string; origin: string; assign(url: string): void };
  setTimeout(handler: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  getComputedStyle?(element: Element): { display: string; visibility: string };
};

type Post = (message: EngineMessage) => void;

const ROLE_SELECTORS: Record<string, string> = {
  button: 'button, [role="button"], input[type="submit"], input[type="button"]',
  link: 'a[href], [role="link"]',
  radio: 'input[type="radio"], [role="radio"]',
  checkbox: 'input[type="checkbox"], [role="checkbox"]',
  menuitem: '[role="menuitem"]',
  tab: '[role="tab"]',
};

const POLL_MS = 250;

export const normalizeText = (text: string | null | undefined) =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** Visible text of a node: innerText where the browser has it, textContent otherwise (jsdom). */
function visibleText(node: Element | null): string {
  if (!node) return '';
  const inner = (node as HTMLElement).innerText;
  return typeof inner === 'string' ? inner : (node.textContent ?? '');
}

function isVisible(win: PageWindow, element: Element): boolean {
  if (element.closest('[hidden], [aria-hidden="true"]')) return false;
  if ((element as HTMLButtonElement).disabled === true) return false;
  if (element.getAttribute('aria-disabled') === 'true') return false;
  const style = win.getComputedStyle?.(element);
  if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
  return true;
}

/**
 * Accessible name, enough for buttons, links and radios: aria-label, aria-labelledby, an associated
 * <label>, then the element's own text. Never an input's value.
 */
export function accessibleName(doc: Document, element: Element): string {
  const label = element.getAttribute('aria-label');
  if (label) return normalizeText(label);
  const labelledBy = element.getAttribute('aria-labelledby');
  if (labelledBy) {
    const text = labelledBy
      .split(/\s+/)
      .map((id) => visibleText(doc.getElementById(id)))
      .join(' ');
    if (normalizeText(text)) return normalizeText(text);
  }
  const id = element.getAttribute('id');
  if (id) {
    for (const candidate of Array.from(doc.querySelectorAll('label[for]'))) {
      if (candidate.getAttribute('for') === id) return normalizeText(visibleText(candidate));
    }
  }
  const wrapping = element.closest('label');
  if (wrapping && wrapping !== element) return normalizeText(visibleText(wrapping));
  const title = element.getAttribute('title');
  return normalizeText(visibleText(element) || title || '');
}

export type Resolved = { ok: true; element: Element; name: string } | { ok: false; code: 'not_found' | 'ambiguous' };

/** ARIA role + accessible name first, then css_fallback. More than one match is a failure. */
export function resolve(win: PageWindow, find: Find): Resolved {
  const doc = win.document;
  const wanted = (find.text_any ?? []).map(normalizeText).filter(Boolean);
  if (find.role && wanted.length) {
    const hits = Array.from(doc.querySelectorAll(ROLE_SELECTORS[find.role] ?? '')).filter(
      (element) => isVisible(win, element) && wanted.includes(accessibleName(doc, element)),
    );
    if (hits.length > 1) return { ok: false, code: 'ambiguous' };
    const only = hits[0];
    if (hits.length === 1 && only) return { ok: true, element: only, name: accessibleName(doc, only) };
  }
  if (find.css_fallback) {
    let hits: Element[] = [];
    try {
      hits = Array.from(doc.querySelectorAll(find.css_fallback)).filter((element) => isVisible(win, element));
    } catch {
      return { ok: false, code: 'not_found' };
    }
    if (hits.length > 1) return { ok: false, code: 'ambiguous' };
    const only = hits[0];
    if (hits.length === 1 && only) return { ok: true, element: only, name: accessibleName(doc, only) };
  }
  return { ok: false, code: 'not_found' };
}

const pageText = (win: PageWindow) => normalizeText(visibleText(win.document.body));

export function textPresent(win: PageWindow, terms: readonly string[] | undefined): string | null {
  if (!terms?.length) return null;
  const text = pageText(win);
  return terms.find((term) => text.includes(normalizeText(term))) ?? null;
}

export function conditionHolds(win: PageWindow, condition: Condition | undefined): boolean {
  if (!condition) return false;
  if (urlMatches(win.location.href, condition.url_match)) return true;
  if (textPresent(win, condition.text_any)) return true;
  for (const selector of condition.selector_any ?? []) {
    try {
      if (win.document.querySelector(selector)) return true;
    } catch {
      // An invalid selector never matches.
    }
  }
  return false;
}

const cap = (text: string) => normalizeText(text).slice(0, MAX_TEXT);

/** The sentence around a fee/termination term, capped, for the user to read on the device. */
function snippetAround(win: PageWindow, term: string): string {
  const text = normalizeText(visibleText(win.document.body));
  const at = Math.max(0, text.indexOf(normalizeText(term)) - 60);
  return cap(text.slice(at, at + MAX_TEXT));
}

/** Text around the final button: its nearest section/dialog/form, else its parent. */
function summaryNear(element: Element, maxChars: number): string {
  const container = element.closest('[role="dialog"], dialog, section, form, main') ?? element.parentElement ?? element;
  return normalizeText(visibleText(container)).slice(0, Math.min(maxChars, MAX_TEXT));
}

/**
 * One run of a script on the current page. The page may navigate (the engine is injected again on
 * each load); the app then sends `run` again with `resume` = the next step id.
 */
export class Engine {
  private script: CancelScript | null = null;
  private stepIndex = 0;
  private stopped = false;
  private timer: unknown = null;
  private startedAt = 0;
  private pendingFinal: { step: Step; name: string } | null = null;
  private feeReported = false;
  private waitingFor: 'login' | 'challenge' | null = null;
  /** Each retention skip is clicked at most once per page. */
  private skipped = new Set<string>();

  constructor(
    private readonly win: PageWindow,
    private readonly post: Post,
    private readonly engineVersion: number = ENGINE_VERSION,
  ) {}

  /** Every message from the app comes through here, validated. Unknown messages are dropped. */
  receive(raw: unknown): void {
    const message = parseAppMessage(raw);
    if (!message) return;
    if (message.t === 'abort') {
      this.stop();
    } else if (message.t === 'confirm') {
      this.confirm(message.stepId);
    } else {
      this.run(message.script, message.resume);
    }
  }

  private fail(id: string, code: FailCode) {
    this.stop();
    this.post({ t: 'step_failed', id, code });
  }

  private stop() {
    this.stopped = true;
    if (this.timer != null) this.win.clearTimeout(this.timer);
    this.timer = null;
  }

  private later(ms: number, next: () => void) {
    if (this.stopped) return;
    this.timer = this.win.setTimeout(() => {
      this.timer = null;
      if (!this.stopped) next();
    }, ms);
  }

  run(script: CancelScript, resume?: string): void {
    const checked = validateScript(script);
    if (!checked.ok) return this.fail('script', 'invalid_script');
    if (!checked.runnable) return this.fail('script', 'unverified_script');
    if (checked.script.engine > this.engineVersion) return this.fail('script', 'engine_too_old');
    this.script = checked.script;
    this.stopped = false;
    this.pendingFinal = null;
    this.waitingFor = null;
    this.skipped = new Set();
    this.startedAt = Date.now();
    // A resume id that isn't a step of this script is refused: restarting at step 1 could press a
    // button again on a page the run already passed (e.g. after the final click navigated).
    const index = resume ? this.script.steps.findIndex((step) => step.id === resume) : 0;
    if (index < 0) return this.fail('script', 'invalid_script');
    this.stepIndex = index;
    if (!this.script.allowed_origins.includes(this.win.location.origin)) {
      return this.fail(this.script.steps[this.stepIndex]?.id ?? 'start', 'origin');
    }
    this.tick(Date.now());
  }

  /** One pass of the loop for the current step; reschedules itself until done, failed or stopped. */
  private tick(stepStarted: number): void {
    const script = this.script;
    if (!script || this.stopped || this.pendingFinal) return;
    const step = script.steps[this.stepIndex];
    if (!step) return;
    const now = Date.now();
    if (now - this.startedAt > script.timeouts_ms.total) return this.fail(step.id, 'timeout');

    // The merchant's sign-in: show the page, wait for the user. Never touches the form.
    if (script.login && conditionHolds(this.win, script.login.detect) && !conditionHolds(this.win, script.login.done)) {
      if (this.waitingFor !== 'login') {
        this.waitingFor = 'login';
        this.post({ t: 'login_required' });
      }
      return this.later(POLL_MS * 2, () => this.tick(Date.now()));
    }
    // 2FA, captcha, "is this you?": always the user's.
    if (script.challenge_detect && conditionHolds(this.win, script.challenge_detect)) {
      if (this.waitingFor !== 'challenge') {
        this.waitingFor = 'challenge';
        this.post({ t: 'challenge' });
      }
      return this.later(POLL_MS * 2, () => this.tick(Date.now()));
    }
    if (this.waitingFor) {
      this.waitingFor = null;
      stepStarted = now;
    }

    // Fee or early-termination text: shown to the user, never clicked through.
    const fee = textPresent(this.win, script.stop_if_text_present);
    if (fee && !this.feeReported) {
      this.feeReported = true;
      this.post({ t: 'fee_shown', text: snippetAround(this.win, fee) });
    }

    // Retention offers: "no thanks" only where the offer text is on the page, and never on a fee screen.
    if (!fee) {
      for (const skip of script.retention_skips) {
        if (this.skipped.has(skip.id) || !textPresent(this.win, skip.only_if_text_present)) continue;
        const hit = resolve(this.win, skip.find);
        if (hit.ok) {
          this.skipped.add(skip.id);
          (hit.element as HTMLElement).click();
          this.post({ t: 'retention_skipped', id: skip.id });
          return this.later(POLL_MS * 2, () => this.tick(Date.now()));
        }
      }
    }

    const timeout = step.timeout_ms ?? script.timeouts_ms.step;
    const expired = now - stepStarted > timeout;
    switch (step.kind) {
      case 'wait': {
        if (conditionHolds(this.win, step.until)) return this.next(step);
        if (expired) return this.fail(step.id, 'timeout');
        return this.later(POLL_MS, () => this.tick(stepStarted));
      }
      case 'navigate': {
        const target = new URL(step.url!);
        if (!script.allowed_origins.includes(target.origin)) return this.fail(step.id, 'navigate_blocked');
        this.post({ t: 'step_ok', id: step.id });
        this.stepIndex++;
        this.stop();
        this.win.location.assign(target.href);
        return;
      }
      case 'final': {
        const hit = resolve(this.win, step.find!);
        if (!hit.ok) {
          if (hit.code === 'ambiguous') return this.fail(step.id, 'ambiguous');
          if (expired) return this.fail(step.id, 'not_found');
          return this.later(POLL_MS, () => this.tick(stepStarted));
        }
        // Stop here. Nothing is clicked until the user confirms in Trace.
        this.pendingFinal = { step, name: hit.name };
        hit.element.scrollIntoView?.({ block: 'center' });
        const max = step.summary?.max_chars ?? MAX_TEXT;
        this.post({ t: 'final_ready', id: step.id, summary: summaryNear(hit.element, max) });
        return;
      }
      default: {
        // click, select_reason, scroll_into_view
        if (fee && step.kind !== 'scroll_into_view') return this.fail(step.id, 'fee_screen');
        const hit = resolve(this.win, step.find!);
        if (!hit.ok) {
          if (hit.code === 'ambiguous') return this.fail(step.id, 'ambiguous');
          if (step.kind === 'select_reason' && step.optional && expired) return this.next(step);
          if (expired) return this.fail(step.id, 'not_found');
          return this.later(POLL_MS, () => this.tick(stepStarted));
        }
        if (step.kind === 'scroll_into_view') hit.element.scrollIntoView?.({ block: 'center' });
        else (hit.element as HTMLElement).click();
        return this.next(step);
      }
    }
  }

  private next(step: Step) {
    this.post({ t: 'step_ok', id: step.id });
    this.stepIndex++;
    this.later(POLL_MS, () => this.tick(Date.now()));
  }

  /** The user tapped Confirm cancel in Trace. Re-resolve the same button, click it once. */
  private confirm(stepId: string): void {
    const pending = this.pendingFinal;
    if (!pending || pending.step.id !== stepId || this.stopped) return;
    this.pendingFinal = null;
    // Fee or termination text that appeared after the Confirm screen was shown: the user hasn't seen
    // it, so nothing is pressed. (Text shown before final_ready was already in the Confirm screen.)
    const lateFee = this.feeReported
      ? null
      : textPresent(this.win, this.script?.stop_if_text_present);
    if (lateFee) {
      this.feeReported = true;
      this.post({ t: 'fee_shown', text: snippetAround(this.win, lateFee) });
      return this.fail(stepId, 'fee_screen');
    }
    const hit = resolve(this.win, pending.step.find!);
    if (!hit.ok) return this.fail(stepId, hit.code);
    if (hit.name !== pending.name) return this.fail(stepId, 'name_changed');
    (hit.element as HTMLElement).click();
    this.post({ t: 'step_ok', id: stepId });
    this.watchSuccess(Date.now());
  }

  private watchSuccess(since: number): void {
    const script = this.script;
    if (!script || this.stopped) return;
    if (script.success && conditionHolds(this.win, script.success)) {
      this.stop();
      this.post({ t: 'merchant_ack' });
      return;
    }
    if (Date.now() - since > script.timeouts_ms.step) {
      this.stop();
      this.post({ t: 'done_unknown' });
      return;
    }
    this.later(POLL_MS, () => this.watchSuccess(since));
  }
}

/**
 * Installs the engine in a page. `post` sends to the app (ReactNativeWebView.postMessage in the app,
 * chrome.runtime in the extension). Returns the receiver the app calls with its messages.
 */
export function install(win: PageWindow, post: Post): (raw: unknown) => void {
  const engine = new Engine(win, post);
  return (raw: unknown) => engine.receive(raw);
}
