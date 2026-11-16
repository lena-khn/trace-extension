/**
 * The automatic-cancel run, as a pure state machine: what the Cancel window shows, and what it records
 * (codes only), for each message the in-page engine sends. No Chrome APIs here, so every rule is
 * unit-tested (tests/autoCancel.test.ts).
 *
 * The one rule that matters most: the final cancel click happens only when the user taps Confirm in
 * Trace. Nothing in onEngine() ever produces the engine's "confirm" message; only userConfirms() does.
 */
import type { AppMessage, CancelScript, EngineMessage, FailCode } from '../engine/core';

export type Phase =
  /** Opening the merchant's page / clicking through. */
  | { kind: 'running' }
  /** The merchant wants the user to sign in, in the tab. */
  | { kind: 'login' }
  /** A 2-step check or captcha: always the user's, in the tab. */
  | { kind: 'challenge' }
  /** The tab left the merchant's own site (e.g. Google sign-in): Trace waits until it's back. */
  | { kind: 'away' }
  /** At the final button: Trace's Confirm cancel / Keep subscription. */
  | { kind: 'confirm'; stepId: string; summary: string; fee: string | null }
  /** Confirm tapped; Trace clicked the merchant's final button; waiting for its success screen. */
  | { kind: 'confirming' }
  /** The merchant showed its success screen: submitted, waiting for its email. */
  | { kind: 'submitted' }
  /** Ended without a success screen we recognise: the user says whether it worked. */
  | { kind: 'unknown' }
  /** The script couldn't go on: the user finishes in the tab with the official steps. */
  | { kind: 'failed'; code: FailCode | 'tab_closed' }
  /** The user chose Keep subscription. */
  | { kind: 'kept' };

export type RunState = {
  phase: Phase;
  /** Steps the engine finished, so a new page load resumes at the next one. */
  done: string[];
  /** Fee or termination text the page showed (on this device only, never uploaded). */
  fee: string | null;
  confirmed: boolean;
};

/** Attempt events and run outcomes (mark_cancel_attempt / record_inapp_outcome). Codes only. */
export type Effect =
  | { kind: 'event'; event: string; stepId?: string; detail?: Record<string, string> }
  | { kind: 'outcome'; outcome: 'final_ready' | 'merchant_ack' | 'step_failed' | 'timeout'; stepId?: string }
  | { kind: 'send'; message: AppMessage }
  | { kind: 'focus'; target: 'window' | 'tab' };

export const initialRun = (): RunState => ({ phase: { kind: 'running' }, done: [], fee: null, confirmed: false });

/** The step to resume at after a page load: the first one not yet done. */
export function resumeStep(script: Pick<CancelScript, 'steps'>, done: readonly string[]): string | undefined {
  return script.steps.find((s) => !done.includes(s.id))?.id;
}

const ENDED = new Set<Phase['kind']>(['submitted', 'failed', 'kept']);

/**
 * Where the engine starts when the merchant's tab finishes loading a page, or null: don't start it.
 * Null once the user has confirmed, once every step is done, and once the run has ended. Restarting
 * would run the script from step 1 on a page the run already passed, and could press a button the
 * user never confirmed (e.g. when the final click opened a new page).
 */
export function resumeOnLoad(script: Pick<CancelScript, 'steps'>, state: RunState): string | null {
  if (state.confirmed || ENDED.has(state.phase.kind) || state.phase.kind === 'unknown') return null;
  return resumeStep(script, state.done) ?? null;
}

/**
 * A page loaded after Confirm (the final click opened a new page): the engine that pressed the button
 * is gone, so Trace can't see the merchant's answer here. The user checks the tab; only the merchant's
 * email confirms the cancellation.
 */
export function pageLoadedAfterConfirm(state: RunState): { state: RunState; effects: Effect[] } {
  if (!state.confirmed || state.phase.kind !== 'confirming') return { state, effects: [] };
  return { state: { ...state, phase: { kind: 'unknown' } }, effects: [{ kind: 'focus', target: 'window' }] };
}

export function onEngine(state: RunState, message: EngineMessage): { state: RunState; effects: Effect[] } {
  // After the run has ended, late messages change nothing.
  if (ENDED.has(state.phase.kind)) return { state, effects: [] };
  const fromWaiting = state.phase.kind === 'login' || state.phase.kind === 'challenge';
  const back: Effect[] = state.phase.kind === 'login' ? [{ kind: 'event', event: 'inapp_login_done' }] : [];
  switch (message.t) {
    case 'step_ok':
      return {
        state: {
          ...state,
          done: state.done.includes(message.id) ? state.done : [...state.done, message.id],
          phase: fromWaiting || state.phase.kind === 'away' ? { kind: 'running' } : state.phase,
        },
        effects: [...back, { kind: 'event', event: 'inapp_step_ok', stepId: message.id }],
      };
    case 'retention_skipped':
      return { state, effects: [{ kind: 'event', event: 'inapp_retention_skipped', stepId: message.id }] };
    case 'login_required':
      if (state.phase.kind === 'login') return { state, effects: [] };
      return {
        state: { ...state, phase: { kind: 'login' } },
        effects: [{ kind: 'event', event: 'inapp_login_required' }, { kind: 'focus', target: 'tab' }],
      };
    case 'challenge':
      if (state.phase.kind === 'challenge') return { state, effects: [] };
      return {
        state: { ...state, phase: { kind: 'challenge' } },
        effects: [{ kind: 'event', event: 'inapp_challenge_shown' }, { kind: 'focus', target: 'tab' }],
      };
    case 'fee_shown':
      return { state: { ...state, fee: message.text }, effects: [{ kind: 'event', event: 'inapp_fee_shown' }] };
    case 'final_ready':
      if (state.confirmed) return { state, effects: [] };
      return {
        state: { ...state, phase: { kind: 'confirm', stepId: message.id, summary: message.summary, fee: state.fee } },
        effects: [
          ...back,
          // record_inapp_outcome also writes the inapp_final_ready attempt event.
          { kind: 'outcome', outcome: 'final_ready', stepId: message.id },
          { kind: 'focus', target: 'window' },
        ],
      };
    case 'merchant_ack':
      // A success screen counts only after the user's own Confirm in this run.
      if (!state.confirmed) return { state, effects: [] };
      return {
        state: { ...state, phase: { kind: 'submitted' } },
        effects: [{ kind: 'outcome', outcome: 'merchant_ack' }, { kind: 'focus', target: 'window' }],
      };
    case 'step_failed':
      return {
        state: { ...state, phase: { kind: 'failed', code: message.code } },
        effects: [
          { kind: 'outcome', outcome: message.code === 'timeout' ? 'timeout' : 'step_failed', stepId: message.id },
          { kind: 'event', event: 'inapp_fallback_visible', detail: { code: message.code } },
          { kind: 'focus', target: 'tab' },
        ],
      };
    case 'done_unknown':
      return { state: { ...state, phase: { kind: 'unknown' } }, effects: [{ kind: 'focus', target: 'window' }] };
  }
}

/** The user tapped Confirm cancel in Trace: the only way the engine is told to click the final button. */
export function userConfirms(state: RunState): { state: RunState; effects: Effect[] } {
  if (state.phase.kind !== 'confirm') return { state, effects: [] };
  return {
    state: { ...state, confirmed: true, phase: { kind: 'confirming' } },
    effects: [
      { kind: 'event', event: 'inapp_user_confirmed', stepId: state.phase.stepId },
      { kind: 'send', message: { t: 'confirm', stepId: state.phase.stepId } },
    ],
  };
}

/** The user chose Keep subscription (or closed the window): stop, nothing is clicked. */
export function userKeeps(state: RunState): { state: RunState; effects: Effect[] } {
  if (ENDED.has(state.phase.kind) || state.phase.kind === 'confirming') return { state, effects: [] };
  return {
    state: { ...state, phase: { kind: 'kept' } },
    effects: [
      { kind: 'send', message: { t: 'abort' } },
      {
        kind: 'event',
        event: 'inapp_user_declined',
        detail: { reason: state.fee ? 'fee_shown_user_declined' : 'user_cancelled_flow' },
      },
    ],
  };
}

/** The tab went to a page outside the script's own origins (or came back). */
export function tabLeft(state: RunState): RunState {
  if (ENDED.has(state.phase.kind) || state.phase.kind === 'confirm' || state.phase.kind === 'unknown') return state;
  // After Confirm the run never picks up again; the user checks the result in the tab.
  if (state.confirmed) return { ...state, phase: { kind: 'unknown' } };
  return { ...state, phase: { kind: 'away' } };
}

export function tabClosed(state: RunState): { state: RunState; effects: Effect[] } {
  if (ENDED.has(state.phase.kind)) return { state, effects: [] };
  // Closing the tab after Confirm leaves the outcome to the merchant's email.
  if (state.confirmed) return { state: { ...state, phase: { kind: 'unknown' } }, effects: [] };
  return {
    state: { ...state, phase: { kind: 'failed', code: 'tab_closed' } },
    effects: [{ kind: 'event', event: 'abandoned', detail: { reason: 'user_cancelled_flow' } }],
  };
}
