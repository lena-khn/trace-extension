// @vitest-environment jsdom
// The scripts recorded on real accounts on 2026-11-17 (copies of the trace repo's
// supabase/cancel-scripts/recorded/*.v2.json), run against pages rebuilt from what was recorded:
// the same buttons and wording, no personal data. Checks each flow reaches its final button and
// presses it only after Confirm, and never presses "keep" buttons.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { validateScript, type CancelScript, type EngineMessage } from '../src/cancel/engine/core';
import { install, type PageWindow } from '../src/cancel/engine/engine';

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

const SPOTIFY_MANAGE = `<main><h1>Manage your subscription</h1><p>Premium Individual</p>
  <button>Change plan</button><button id="open">Cancel subscription</button>
  <p>Payment</p><p>Your next bill is for Rs 000 on 01/01/2027.</p><button>Update</button></main>
  <button id="filter-cancel-handler" hidden>Cancel</button>`;
const SPOTIFY_CANCEL = `<main><h1>How you listen will change</h1>
  <p>If you cancel, you'll switch over to our free service on 01/01/2027.</p>
  <button id="final">Continue to cancel</button><button id="back">Back to account</button></main>`;

const CLAUDE_BILLING = `<main><section><h2>Pro plan</h2><p>Your subscription will auto renew on Jan 1, 2027.</p>
  <a href="/upgrade?from=billing">Adjust plan</a></section>
  <section><h3>Cancellation</h3><div>Cancel plan</div><button id="open">Cancel</button></section></main>`;
const CLAUDE_DIALOG = `<div role="dialog"><h2>You're just getting started</h2>
  <p>You haven't used Claude Pro much in the last 4 weeks — here's where you are so far.</p>
  <button id="keep">Keep your Pro plan</button><button id="final">Cancel plan</button></div>`;

describe('recorded scripts', () => {
  it('are valid, runnable, Chrome-only, and still match the trace repo copies', () => {
    for (const key of ['spotify', 'claude']) {
      const checked = validateScript(load(key));
      expect(checked.ok && checked.runnable).toBe(true);
      expect(load(key).platforms).toEqual(['chrome_ext']);
      const source = `${process.env.TRACE_REPO ?? 'C:/trace-oneclick'}/supabase/cancel-scripts/recorded/${key}.v2.json`;
      if (existsSync(source)) expect(load(key)).toEqual(JSON.parse(readFileSync(source, 'utf8')));
    }
  });

  it('Spotify: Cancel subscription → Continue to cancel, pressed only after Confirm', async () => {
    document.body.innerHTML = SPOTIFY_MANAGE;
    let finalClicks = 0;
    document.getElementById('open')!.addEventListener('click', () => {
      document.body.innerHTML = SPOTIFY_CANCEL;
      document.getElementById('final')!.addEventListener('click', () => finalClicks++);
    });
    const { posted, receive } = harness('https://www.spotify.com/pk-en/account/subscription/manage/');
    receive({ t: 'run', script: load('spotify') });
    await wait(1500);
    expect(posted).toContainEqual({ t: 'step_ok', id: 'open_cancel' });
    const ready = posted.find((m) => m.t === 'final_ready');
    expect(ready && ready.t === 'final_ready' && ready.summary).toContain('free service');
    expect(posted.some((m) => m.t === 'fee_shown')).toBe(false);
    expect(finalClicks).toBe(0);
    receive({ t: 'confirm', stepId: 'continue' });
    await wait(50);
    expect(finalClicks).toBe(1);
  });

  it('Spotify: the sign-in page asks the user to sign in and touches nothing', async () => {
    document.body.innerHTML = '<main><h1>Welcome back</h1><label for="e">Email</label><input id="e"><button>Continue</button></main>';
    let clicks = 0;
    document.querySelector('button')!.addEventListener('click', () => clicks++);
    const { posted, receive } = harness('https://accounts.spotify.com/en/login?continue=https%3A%2F%2Fwww.spotify.com%2Fpk-en%2Faccount%2Fsubscription%2Fmanage%2F');
    receive({ t: 'run', script: load('spotify') });
    await wait(600);
    expect(posted).toContainEqual({ t: 'login_required' });
    expect(clicks).toBe(0);
  });

  it('Claude: Cancel → Cancel plan in the dialog, after Confirm; Keep your Pro plan is never pressed', async () => {
    document.body.innerHTML = CLAUDE_BILLING;
    let finalClicks = 0;
    let keepClicks = 0;
    document.getElementById('open')!.addEventListener('click', () => {
      document.body.insertAdjacentHTML('beforeend', CLAUDE_DIALOG);
      document.getElementById('final')!.addEventListener('click', () => finalClicks++);
      document.getElementById('keep')!.addEventListener('click', () => keepClicks++);
    });
    const { posted, receive } = harness('https://claude.ai/new#settings/billing');
    receive({ t: 'run', script: load('claude') });
    await wait(1800);
    expect(posted).toContainEqual({ t: 'step_ok', id: 'billing' });
    expect(posted).toContainEqual({ t: 'step_ok', id: 'open_cancel' });
    expect(posted.some((m) => m.t === 'final_ready')).toBe(true);
    expect(finalClicks).toBe(0);
    receive({ t: 'confirm', stepId: 'cancel_plan' });
    await wait(50);
    expect(finalClicks).toBe(1);
    expect(keepClicks).toBe(0);
  });

  it('Claude: Keep subscription in Trace (abort) means nothing is pressed', async () => {
    document.body.innerHTML = CLAUDE_BILLING + CLAUDE_DIALOG;
    let finalClicks = 0;
    document.getElementById('final')!.addEventListener('click', () => finalClicks++);
    const { receive } = harness('https://claude.ai/new#settings/billing');
    receive({ t: 'run', script: load('claude'), resume: 'cancel_plan' });
    await wait(500);
    receive({ t: 'abort' });
    receive({ t: 'confirm', stepId: 'cancel_plan' });
    await wait(50);
    expect(finalClicks).toBe(0);
  });
});
