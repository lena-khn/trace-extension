// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import * as ed from '@noble/ed25519';
import { sha256 } from '@noble/hashes/sha2.js';
import { canonicalize, toHex, type CancelScript, type EngineMessage } from '../src/cancel/engine/core';
import { install, type PageWindow } from '../src/cancel/engine/engine';
import { initialRun, onEngine, resumeStep, tabClosed, userConfirms, userKeeps, type RunState } from '../src/cancel/auto/flow';
import { nobleCrypto, originPatterns, verifyScripts } from '../src/cancel/auto/verify';
import { asWebAppMessage, cancelWindowPath } from '../src/lib/webApp';
import manifest from '../public/manifest.json';

const script = (over: Partial<CancelScript> = {}): CancelScript => ({
  guide_key: 'testflix',
  version: 1,
  engine: 1,
  verified_at: '2026-11-17',
  platforms: ['chrome_ext'],
  start_url: 'https://www.testflix.com/cancel',
  allowed_origins: ['https://www.testflix.com'],
  steps: [
    { id: 'open', kind: 'click', find: { role: 'button', text_any: ['Manage plan'] } },
    { id: 'finish', kind: 'final', find: { role: 'button', text_any: ['Finish cancellation'] }, summary: { read_text_near: 'finish', max_chars: 160 } },
  ],
  retention_skips: [],
  stop_if_text_present: ['termination fee'],
  timeouts_ms: { step: 2000, total: 10000 },
  ...over,
});

const ENGINE_MESSAGES: EngineMessage[] = [
  { t: 'step_ok', id: 'open' },
  { t: 'retention_skipped', id: 'offer' },
  { t: 'login_required' },
  { t: 'challenge' },
  { t: 'fee_shown', text: 'A termination fee applies' },
  { t: 'final_ready', id: 'finish', summary: 'Your plan ends Dec 14' },
  { t: 'merchant_ack' },
  { t: 'step_failed', id: 'open', code: 'not_found' },
  { t: 'done_unknown' },
];

describe('the run: the final click needs the user’s Confirm', () => {
  it('no engine message, in any order, ever tells the engine to confirm', () => {
    for (const first of ENGINE_MESSAGES) {
      let state: RunState = initialRun();
      for (const m of [first, ...ENGINE_MESSAGES]) {
        const next = onEngine(state, m);
        expect(next.effects.some((e) => e.kind === 'send')).toBe(false);
        state = next.state;
      }
    }
  });

  it('Confirm sends exactly one confirm for the final step, and records it', () => {
    const ready = onEngine(initialRun(), { t: 'final_ready', id: 'finish', summary: 'Ends Dec 14' }).state;
    expect(ready.phase).toEqual({ kind: 'confirm', stepId: 'finish', summary: 'Ends Dec 14', fee: null });
    const confirmed = userConfirms(ready);
    expect(confirmed.effects).toContainEqual({ kind: 'send', message: { t: 'confirm', stepId: 'finish' } });
    expect(confirmed.effects).toContainEqual({ kind: 'event', event: 'inapp_user_confirmed', stepId: 'finish' });
    // Tapping again does nothing more.
    expect(userConfirms(confirmed.state).effects).toEqual([]);
  });

  it('a success screen counts only after Confirm', () => {
    expect(onEngine(initialRun(), { t: 'merchant_ack' }).effects).toEqual([]);
    const ready = onEngine(initialRun(), { t: 'final_ready', id: 'finish', summary: '' }).state;
    const after = onEngine(userConfirms(ready).state, { t: 'merchant_ack' });
    expect(after.state.phase.kind).toBe('submitted');
    expect(after.effects).toContainEqual({ kind: 'outcome', outcome: 'merchant_ack' });
  });

  it('fee text is shown at Confirm, and Keep records that the fee was declined', () => {
    let s = onEngine(initialRun(), { t: 'fee_shown', text: 'A termination fee of $50 applies' }).state;
    s = onEngine(s, { t: 'final_ready', id: 'finish', summary: '' }).state;
    expect(s.phase.kind === 'confirm' && s.phase.fee).toBe('A termination fee of $50 applies');
    const kept = userKeeps(s);
    expect(kept.state.phase.kind).toBe('kept');
    expect(kept.effects).toContainEqual({ kind: 'send', message: { t: 'abort' } });
    expect(kept.effects).toContainEqual({ kind: 'event', event: 'inapp_user_declined', detail: { reason: 'fee_shown_user_declined' } });
  });

  it('sign-in and checks bring the tab forward; failures fall back to the user in the tab', () => {
    expect(onEngine(initialRun(), { t: 'login_required' }).effects).toContainEqual({ kind: 'focus', target: 'tab' });
    const failed = onEngine(initialRun(), { t: 'step_failed', id: 'open', code: 'ambiguous' });
    expect(failed.state.phase).toEqual({ kind: 'failed', code: 'ambiguous' });
    expect(failed.effects).toContainEqual({ kind: 'outcome', outcome: 'step_failed', stepId: 'open' });
  });

  it('resumes at the first unfinished step after a page load', () => {
    expect(resumeStep(script(), [])).toBe('open');
    expect(resumeStep(script(), ['open'])).toBe('finish');
  });

  it('closing the tab before Confirm abandons the attempt; after Confirm the email decides', () => {
    expect(tabClosed(initialRun()).effects).toContainEqual({ kind: 'event', event: 'abandoned', detail: { reason: 'user_cancelled_flow' } });
    const ready = onEngine(initialRun(), { t: 'final_ready', id: 'finish', summary: '' }).state;
    const closed = tabClosed(userConfirms(ready).state);
    expect(closed.state.phase.kind).toBe('unknown');
    expect(closed.effects).toEqual([]);
  });
});

describe('the engine on a page (jsdom)', () => {
  function page(html: string) {
    document.body.innerHTML = html;
    const posted: EngineMessage[] = [];
    const win: PageWindow = {
      document,
      location: { href: 'https://www.testflix.com/cancel', origin: 'https://www.testflix.com', assign: () => {} },
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
    };
    const receive = install(win, (m) => posted.push(m));
    return { posted, receive };
  }
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it('stops at the final button and clicks it only after confirm', async () => {
    let finishClicks = 0;
    const { posted, receive } = page('<button>Manage plan</button><p>Your plan ends Dec 14</p><button id="f">Finish cancellation</button>');
    document.getElementById('f')!.addEventListener('click', () => finishClicks++);
    receive({ t: 'run', script: script() });
    await wait(900);
    expect(posted.map((m) => m.t)).toContain('final_ready');
    expect(finishClicks).toBe(0);
    receive({ t: 'confirm', stepId: 'finish' });
    await wait(50);
    expect(finishClicks).toBe(1);
  });

  it('two matching buttons is a failure, never a guess', async () => {
    const { posted, receive } = page('<button>Manage plan</button><button>Manage plan</button>');
    receive({ t: 'run', script: script() });
    await wait(400);
    expect(posted).toContainEqual({ t: 'step_failed', id: 'open', code: 'ambiguous' });
  });

  it('ignores anything that isn’t the protocol', async () => {
    const { posted, receive } = page('<button>Manage plan</button>');
    receive({ t: 'confirm' });
    receive({ t: 'eval', code: 'alert(1)' });
    receive('run');
    await wait(50);
    expect(posted).toEqual([]);
  });
});

describe('signed scripts', () => {
  async function signed(body: CancelScript, privateKey: Uint8Array, keyId = 'k1') {
    const digest = toHex(sha256(new TextEncoder().encode(canonicalize(body))));
    const signature = Buffer.from(await ed.signAsync(new TextEncoder().encode(digest), privateKey)).toString('base64');
    return { guide_key: body.guide_key, version: body.version, body, sha256: digest, signature, key_id: keyId, min_engine_version: 1 };
  }
  const key = ed.utils.randomSecretKey();

  it('runs nothing without a known Trace key (the shipped state: no key yet)', async () => {
    const v = await verifyScripts([await signed(script(), key)]);
    expect(v.scripts).toEqual({});
    expect(v.rejected).toEqual([{ guideKey: 'testflix', reason: 'key_unknown' }]);
  });

  it('accepts a correctly signed Chrome script; rejects tampering, phone-only and drafts', async () => {
    const keys = { k1: Buffer.from(await ed.getPublicKeyAsync(key)).toString('base64') };
    const good = await signed(script(), key);
    expect(Object.keys((await verifyScripts([good], keys, nobleCrypto)).scripts)).toEqual(['testflix']);
    const tampered = { ...good, body: { ...good.body, start_url: 'https://evil.example/cancel' } };
    expect((await verifyScripts([tampered], keys)).rejected[0]?.reason).toBe('hash_mismatch');
    const phone = await signed(script({ platforms: ['ios', 'android'] }), key);
    expect((await verifyScripts([phone], keys)).scripts).toEqual({});
    const draft = await signed(script({ steps: [{ id: 'finish', kind: 'final', find: { role: 'button', text_any: ['[CONFIRM-SCRIPT] x'], unverified: true } }] }), key);
    expect((await verifyScripts([draft], keys)).rejected[0]?.reason).toBe('unverified_script');
    const otherKey = await signed(script(), ed.utils.randomSecretKey());
    expect((await verifyScripts([otherKey], keys)).rejected[0]?.reason).toBe('signature_invalid');
  });

  it('asks Chrome only for the script’s own https sites', () => {
    expect(originPatterns(script({ allowed_origins: ['https://www.testflix.com', 'http://insecure.test', 'https://a.test/path'] }))).toEqual([
      'https://www.testflix.com/*',
    ]);
  });
});

describe('engine copy and forbidden APIs', () => {
  const read = (f: string) => readFileSync(`${process.cwd()}/src/cancel/engine/${f}`, 'utf8');
  const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"])\/\/.*$/gm, '$1');

  it('never reads inputs, cookies or storage, makes network calls, opens windows or evaluates strings', () => {
    const FORBIDDEN = [/\beval\s*\(/, /\bnew\s+Function\b/, /\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /sendBeacon/, /\bimport\s*\(/,
      /\.cookie\b/, /localStorage/, /sessionStorage/, /indexedDB/, /\bopen\s*\(/, /\.value\b/, /\.(innerHTML|outerHTML)\s*=/, /\.(submit|requestSubmit)\s*\(/];
    for (const f of ['core.ts', 'engine.ts', 'content.ts']) {
      const code = strip(read(f));
      for (const re of FORBIDDEN) expect(re.test(code), `${f}: ${re}`).toBe(false);
    }
  });

  it('is the same engine as the trace repo’s packages/cancel-engine (when that checkout is here)', () => {
    const repo = process.env.TRACE_REPO ?? 'C:/trace-oneclick';
    for (const f of ['core.ts', 'engine.ts']) {
      const source = `${repo}/packages/cancel-engine/src/${f}`;
      if (!existsSync(source)) continue;
      const copy = read(f).split('\n').slice(2).join('\n').replace(/\r\n/g, '\n');
      expect(copy).toBe(readFileSync(source, 'utf8').replace(/\r\n/g, '\n').replace("from './core.ts'", "from './core'"));
    }
  });
});

describe('Web App → extension', () => {
  it('opens the Cancel window only for a well-formed subscription id', () => {
    const id = '0e6fc2aa-0000-4000-8000-000000000001';
    expect(asWebAppMessage({ type: 'trace:cancel', subscriptionId: id })).toEqual({ type: 'trace:cancel', subscriptionId: id });
    expect(asWebAppMessage({ type: 'trace:cancel', subscriptionId: '../popup' })).toBeNull();
    expect(asWebAppMessage({ type: 'trace:cancel' })).toBeNull();
    expect(cancelWindowPath(id)).toBe(`cancel/auto/index.html?sub=${id}`);
  });

  it('asks Chrome for merchant sites only when used, never broad access', () => {
    expect(manifest.permissions).toContain('scripting');
    expect(manifest).not.toHaveProperty('host_permissions');
    expect(manifest).not.toHaveProperty('content_scripts');
    for (const p of manifest.optional_host_permissions) expect(p).toMatch(/^https:\/\/\*\.[a-z0-9-]+\.[a-z]+\/\*$/);
    expect(manifest.optional_host_permissions).not.toContain('<all_urls>');
  });
});
