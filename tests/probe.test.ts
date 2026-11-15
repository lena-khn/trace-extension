// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { probePage } from '../src/cancel/probe';

describe('probePage (runs inside the merchant page)', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <div id="account">
        <span id="plan">  Standard   with ads </span>
        <a class="action" href="#">Cancel membership</a>
        <a class="action" href="#">Change plan</a>
        <button class="b">Finish cancellation</button>
        <button class="b">Finish cancellation</button>
        <button class="hidden" style="display:none">Secret</button>
        <input id="password" value="hunter2" />
      </div>`;
  });

  it('answers page checks with true/false only', () => {
    const r = probePage({
      checks: { signedIn: { anyOf: [{ css: '#account' }] }, signedOut: { anyOf: [{ css: '#login' }] }, hidden: { anyOf: [{ css: '.hidden' }] } },
    });
    expect(r.matched).toEqual({ signedIn: true, signedOut: false, hidden: false });
  });

  it('reads only the one element asked for, normalized and capped', () => {
    expect(probePage({ checks: {}, read: { css: '#plan' } }).read).toBe('standard with ads');
    expect(JSON.stringify(probePage({ checks: { a: { anyOf: [{ css: '#plan' }] } } }))).not.toContain('hunter2');
  });

  it('clicks only when exactly one visible element matches', () => {
    let clicks = 0;
    document.querySelector('a.action')!.addEventListener('click', () => clicks++);
    expect(probePage({ checks: {}, click: { css: 'a.action', text: 'cancel membership' } }).click).toBe('clicked');
    expect(clicks).toBe(1);
    expect(probePage({ checks: {}, click: { css: 'button.b', text: 'Finish cancellation' } }).click).toBe('ambiguous');
    expect(probePage({ checks: {}, click: { css: 'button', text: 'Secret' } }).click).toBe('not_found');
    expect(probePage({ checks: {}, click: { css: '<<bad' } }).click).toBe('not_found');
  });
});
