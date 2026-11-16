// @vitest-environment jsdom
// Phase 3 safety checks for the two recorded scripts (Spotify, Claude) and the run around them:
// signatures (test key made here, never the real one), page loads after Confirm, duplicate confirms,
// fees, changed pages. Pages are rebuilt from the recording with no personal data.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import * as ed from '@noble/ed25519';
import { sha256 } from '@noble/hashes/sha2.js';
import { canonicalize, toHex, type CancelScript, type EngineMessage } from '../src/cancel/engine/core';
import { install, type PageWindow } from '../src/cancel/engine/engine';
import {
  initialRun,
  onEngine,
  pageLoadedAfterConfirm,
  resumeOnLoad,
  tabLeft,
  userConfirms,
  type RunState,
} from '../src/cancel/auto/flow';
import { nobleCrypto, verifyScripts } from '../src/cancel/auto/verify';
import { startRun } from '../src/cancel/auto/driver';

const load = (key: string): CancelScript =>
  JSON.parse(readFileSync(`${process.cwd()}/tests/fixtures/scripts/${key}.v2.json`, 'utf8')) as CancelScript;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function harness(href: string) {
  const posted: EngineMessage[] = [];
  const location = { href, origin: new URL(href).origin, assign: (u: string) => { location.href = u; } };
  const win: PageWindow = {
    document,
    location,
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  };
  return { posted, receive: install(win, (m) => posted.push(m)) };
}

const SPOTIFY = 'https://www.spotify.com/pk-en/account/subscription/manage/';
const SPOTIFY_MANAGE = `<main><h1>Manage your subscription</h1><button id="open">Cancel subscription</button></main>`;
const SPOTIFY_CANCEL = `<main><h1>How you listen will change</h1>
  <p>If you cancel, you'll switch over to our free service on 01/01/2027.</p>
  <button id="final">Continue to cancel</button><button id="back">Back to account</button></main>`;
const CLAUDE = 'https://claude.ai/new#settings/billing';
const CLAUDE_BILLING = `<main><section><h3>Cancellation</h3><div>Cancel plan</div><button id="open">Cancel</button></section></main>`;
const CLAUDE_DIALOG = `<div role="dialog"><h2>You're just getting started</h2>
  <button id="keep">Keep your Pro plan</button><button id="final">Cancel plan</button></div>`;

const clicks = (id: string) => {
  const counter = { n: 0 };
  document.getElementById(id)!.addEventListener('click', () => counter.n++);
  return counter;
};

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('recorded scripts: signatures (test key only)', () => {
  const key = ed.utils.randomSecretKey();
  async function signed(body: CancelScript, over: Record<string, unknown> = {}) {
    const digest = toHex(sha256(new TextEncoder().encode(canonicalize(body))));
    const signature = Buffer.from(await ed.signAsync(new TextEncoder().encode(digest), key)).toString('base64');
    return { guide_key: body.guide_key, version: body.version, body, sha256: digest, signature, key_id: 'test-key', min_engine_version: 1, ...over };
  }
  const keys = async () => ({ 'test-key': Buffer.from(await ed.getPublicKeyAsync(key)).toString('base64') });

  it('both verify when signed, and canonical JSON is the same whatever the key order', async () => {
    for (const name of ['spotify', 'claude']) {
      const body = load(name);
      const reordered = Object.fromEntries(Object.entries(body).reverse()) as CancelScript;
      expect(canonicalize(reordered)).toBe(canonicalize(body));
      const v = await verifyScripts([await signed(body)], await keys(), nobleCrypto);
      expect(Object.keys(v.scripts)).toEqual([name]);
    }
  });

  it('fails closed: tampered, unknown key, newer engine, unsigned, wrong identity', async () => {
    const body = load('claude');
    const good = await signed(body);
    const k = await keys();
    const reason = async (entry: unknown) => (await verifyScripts([entry], k, nobleCrypto)).rejected[0]?.reason;
    // The final button text changed after signing.
    const steps = body.steps.map((s) => (s.kind === 'final' ? { ...s, find: { role: 'button' as const, text_any: ['Keep your Pro plan'] } } : s));
    expect(await reason({ ...good, body: { ...body, steps } })).toBe('hash_mismatch');
    expect(await reason({ ...good, body: { ...body, allowed_origins: ['https://claude.ai', 'https://evil.example'] } })).toBe('hash_mismatch');
    expect(await reason({ ...good, key_id: 'someone-else' })).toBe('key_unknown');
    expect(await reason({ ...good, min_engine_version: 2 })).toBe('engine_too_old');
    expect(await reason(await signed({ ...body, engine: 2 }))).toBe('engine_too_old');
    expect(await reason({ ...good, signature: null, sha256: null, key_id: null })).toBe('malformed');
    expect(await reason({ ...good, signature: Buffer.alloc(64).toString('base64') })).toBe('signature_invalid');
    expect(await reason({ ...good, guide_key: 'spotify' })).toBe('identity_mismatch');
  });

  it('the shipped extension has no key, so even a correctly signed script is refused', async () => {
    const v = await verifyScripts([await signed(load('spotify'))]);
    expect(v.scripts).toEqual({});
    expect(v.rejected[0]?.reason).toBe('key_unknown');
  });
});

describe('recorded scripts: the engine fails safely', () => {
  it('an unknown resume step is refused, never a restart from step 1', async () => {
    document.body.innerHTML = SPOTIFY_MANAGE;
    const open = clicks('open');
    const { posted, receive } = harness(SPOTIFY);
    receive({ t: 'run', script: load('spotify'), resume: 'not_a_step' });
    await wait(600);
    expect(posted).toEqual([{ t: 'step_failed', id: 'script', code: 'invalid_script' }]);
    expect(open.n).toBe(0);
  });

  it('Spotify: duplicate confirm messages press Continue to cancel once', async () => {
    document.body.innerHTML = SPOTIFY_CANCEL;
    const final = clicks('final');
    const back = clicks('back');
    const { posted, receive } = harness('https://www.spotify.com/pk-en/account/cancel/');
    receive({ t: 'run', script: load('spotify'), resume: 'continue' });
    await wait(500);
    expect(posted.some((m) => m.t === 'final_ready')).toBe(true);
    receive({ t: 'confirm', stepId: 'continue' });
    receive({ t: 'confirm', stepId: 'continue' });
    await wait(50);
    receive({ t: 'confirm', stepId: 'continue' });
    await wait(50);
    expect(final.n).toBe(1);
    expect(back.n).toBe(0);
  });

  it('a confirm for another step, or before the final button is ready, presses nothing', async () => {
    document.body.innerHTML = SPOTIFY_CANCEL;
    const final = clicks('final');
    const { receive } = harness('https://www.spotify.com/pk-en/account/cancel/');
    receive({ t: 'confirm', stepId: 'continue' });
    receive({ t: 'run', script: load('spotify'), resume: 'continue' });
    receive({ t: 'confirm', stepId: 'open_cancel' });
    await wait(500);
    expect(final.n).toBe(0);
  });

  it('Spotify: fee text that appears after the Confirm screen stops the run, nothing pressed', async () => {
    document.body.innerHTML = SPOTIFY_CANCEL;
    const final = clicks('final');
    const { posted, receive } = harness('https://www.spotify.com/pk-en/account/cancel/');
    receive({ t: 'run', script: load('spotify'), resume: 'continue' });
    await wait(500);
    document.querySelector('main')!.insertAdjacentHTML('beforeend', '<p>An early termination charge of Rs 500 applies.</p>');
    receive({ t: 'confirm', stepId: 'continue' });
    await wait(50);
    expect(final.n).toBe(0);
    expect(posted.some((m) => m.t === 'fee_shown')).toBe(true);
    expect(posted).toContainEqual({ t: 'step_failed', id: 'continue', code: 'fee_screen' });
  });

  it('Claude: fee text on the billing page stops before Cancel is pressed', async () => {
    document.body.innerHTML = CLAUDE_BILLING + '<p>A cancellation fee applies to annual plans.</p>';
    const open = clicks('open');
    const { posted, receive } = harness(CLAUDE);
    receive({ t: 'run', script: load('claude') });
    await wait(900);
    expect(open.n).toBe(0);
    expect(posted.some((m) => m.t === 'fee_shown')).toBe(true);
    expect(posted).toContainEqual({ t: 'step_failed', id: 'open_cancel', code: 'fee_screen' });
  });

  it('Claude: a changed dialog (two Cancel plan buttons) fails, nothing pressed', async () => {
    document.body.innerHTML = CLAUDE_BILLING + CLAUDE_DIALOG + '<div role="dialog"><button id="other">Cancel plan</button></div>';
    const final = clicks('final');
    const keep = clicks('keep');
    const { posted, receive } = harness(CLAUDE);
    receive({ t: 'run', script: load('claude'), resume: 'cancel_plan' });
    await wait(500);
    expect(posted).toContainEqual({ t: 'step_failed', id: 'cancel_plan', code: 'ambiguous' });
    receive({ t: 'confirm', stepId: 'cancel_plan' });
    await wait(50);
    expect(final.n + keep.n).toBe(0);
  });

  it('Claude: the button text changed between Confirm screen and Confirm: nothing pressed', async () => {
    document.body.innerHTML = CLAUDE_DIALOG;
    const { posted, receive } = harness(CLAUDE);
    receive({ t: 'run', script: load('claude'), resume: 'cancel_plan' });
    await wait(500);
    document.getElementById('final')!.textContent = 'Cancel plan and delete data';
    const final = clicks('final');
    receive({ t: 'confirm', stepId: 'cancel_plan' });
    await wait(50);
    expect(final.n).toBe(0);
    expect(posted).toContainEqual({ t: 'step_failed', id: 'cancel_plan', code: 'not_found' });
  });

  it('Spotify: a page without the recorded button times out to the user, nothing pressed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    document.body.innerHTML = '<main><h1>Something new</h1><button id="x">Continue</button></main>';
    const other = clicks('x');
    const { posted, receive } = harness(SPOTIFY);
    receive({ t: 'run', script: load('spotify') });
    await vi.advanceTimersByTimeAsync(16_000);
    expect(posted).toContainEqual({ t: 'step_failed', id: 'open_cancel', code: 'not_found' });
    expect(other.n).toBe(0);
  });

  it('Spotify: a page on another origin is refused (never run off the allow list)', async () => {
    document.body.innerHTML = SPOTIFY_CANCEL;
    const final = clicks('final');
    const { posted, receive } = harness('https://open.spotify.com/account/cancel/');
    receive({ t: 'run', script: load('spotify'), resume: 'continue' });
    await wait(300);
    expect(posted).toEqual([{ t: 'step_failed', id: 'continue', code: 'origin' }]);
    expect(final.n).toBe(0);
  });
});

describe('the run after Confirm', () => {
  const confirmed = (): RunState => {
    let s = initialRun();
    s = onEngine(s, { t: 'step_ok', id: 'open_cancel' }).state;
    s = onEngine(s, { t: 'final_ready', id: 'continue', summary: 'free service' }).state;
    return userConfirms(s).state;
  };

  it('a page load never starts the script again once the user confirmed', () => {
    const script = load('spotify');
    expect(resumeOnLoad(script, initialRun())).toBe('open_cancel');
    let s = confirmed();
    expect(resumeOnLoad(script, s)).toBeNull();
    s = onEngine(s, { t: 'step_ok', id: 'continue' }).state;
    expect(resumeOnLoad(script, s)).toBeNull();
    const after = pageLoadedAfterConfirm(s);
    expect(after.state.phase.kind).toBe('unknown');
    expect(after.effects.some((e) => e.kind === 'outcome')).toBe(false);
  });

  it('leaving the merchant site after Confirm asks the user, never waits to resume', () => {
    expect(tabLeft(confirmed()).phase.kind).toBe('unknown');
    expect(tabLeft(initialRun()).phase.kind).toBe('away');
  });

  it('the merchant’s own screen is recorded as merchant_ack (awaiting email), never as cancelled', () => {
    const r = onEngine(confirmed(), { t: 'merchant_ack' });
    expect(r.state.phase.kind).toBe('submitted');
    expect(r.effects).toContainEqual({ kind: 'outcome', outcome: 'merchant_ack' });
    expect(JSON.stringify(r.effects)).not.toMatch(/confirmed_by_email|cancelled/);
  });
});

describe('driver: page loads after Confirm', () => {
  it('does not inject the engine or send run once resumeAt() says null', async () => {
    const listeners: { updated: ((id: number, info: { status?: string }, tab: { url?: string }) => void)[] } = { updated: [] };
    const executeScript = vi.fn(async () => []);
    const sendMessage = vi.fn(async () => undefined);
    const noop = { addListener: () => {}, removeListener: () => {} };
    vi.stubGlobal('chrome', {
      windows: { getAll: async () => [{ id: 1, focused: true }] },
      tabs: {
        create: async () => ({ id: 7 }),
        sendMessage,
        onUpdated: { addListener: (f: (typeof listeners.updated)[number]) => listeners.updated.push(f), removeListener: () => {} },
        onRemoved: noop,
      },
      scripting: { executeScript },
      runtime: { onMessage: noop },
    });
    let resume: string | null = 'open_cancel';
    let withoutRun = 0;
    await startRun(load('spotify'), {
      resumeAt: () => resume,
      onLoadedWithoutRun: () => withoutRun++,
      onEngine: () => {},
      onLeft: () => {},
      onClosed: () => {},
    });
    const load1 = listeners.updated[0]!;
    load1(7, { status: 'complete' }, { url: SPOTIFY });
    await wait(10);
    expect(executeScript).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith(7, { traceEngineIn: expect.objectContaining({ t: 'run', resume: 'open_cancel' }) });

    resume = null; // the user confirmed
    load1(7, { status: 'complete' }, { url: 'https://www.spotify.com/pk-en/account/overview/' });
    await wait(10);
    expect(executeScript).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(withoutRun).toBe(1);
    vi.unstubAllGlobals();
  });
});
