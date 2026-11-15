/// <reference types="chrome" />
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  cancelKind,
  confirm,
  fetchAutomation,
  fetchOverview,
  newIdempotencyKey,
  prepare,
  recordRun,
  reportFinished,
  stop,
  type Overview,
  type Route,
} from '../api/cancellation';
import { browserName, chromeDriver, currentEnvironment, extensionVersion, requestMerchantAccess } from '../cancel/chromeDriver';
import type { RunOutcome } from '../cancel/contract';
import { decideButton, type ButtonDecision } from '../cancel/decide';
import { MERCHANT_SCRIPTS } from '../cancel/registry';
import { runScript } from '../cancel/runner';
import { trackLater } from '../api/analytics';

export type CancelPhase =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  /** Nothing started: the Cancel or Review button. */
  | { kind: 'ready' }
  /** Prepared: what will happen, before the user's confirmation. */
  | { kind: 'confirm' }
  /** Automated run in the visible tab. */
  | { kind: 'running'; progress: string; signIn: boolean }
  /** The run reached the final button and waits for the user. */
  | { kind: 'final' }
  /** The run ended; `outcome` says how. */
  | { kind: 'ran'; outcome: RunOutcome };

export type CancellationState = {
  overview: Overview | null;
  decision: ButtonDecision | null;
  phase: CancelPhase;
  busy: boolean;
};

/** Opens a page in a normal, visible tab (merchant sites can't be shown inside the panel). */
function openTab(url: string) {
  if (typeof chrome !== 'undefined' && chrome.tabs) void chrome.tabs.create({ url, active: true });
  else window.open(url, '_blank', 'noopener');
}

/** What kind of page Trace opened, for the owner dashboard: a verified page, a help page or a search. */
export function pageKind(route: Pick<Route, 'method' | 'official' | 'urlIsDirect' | 'verifiedAt'>, now = new Date()): 'verified' | 'official' | 'search' {
  if (cancelKind(route, now) === 'cancel') return 'verified';
  if (route.official && route.method !== 'unsupported') return 'official';
  return 'search';
}

/**
 * `startWith`: the card's Cancel was tapped: open this verified page at once (in a new tab: merchant
 * sites can't be shown inside the panel) and record the cancellation, so the panel keeps its context.
 */
export function useCancellation(subscriptionId: string, onChanged: () => void, startWith?: string) {
  const [state, setState] = useState<CancellationState>({ overview: null, decision: null, phase: { kind: 'loading' }, busy: false });
  const finalAnswer = useRef<((ok: boolean) => void) | null>(null);

  const set = (patch: Partial<CancellationState>) => setState((s) => ({ ...s, ...patch }));
  const fail = (caught: unknown) => {
    console.error('[cancel]', caught instanceof Error ? caught.message : 'unknown');
    set({ busy: false, phase: { kind: 'error', message: 'Trace couldn’t update this cancellation. Try again.' } });
  };

  const load = useCallback(async () => {
    try {
      const [overview, automation] = await Promise.all([fetchOverview(subscriptionId), fetchAutomation(subscriptionId)]);
      const decision = decideButton(automation, MERCHANT_SCRIPTS, extensionVersion(), currentEnvironment());
      setState((s) => ({
        ...s,
        overview,
        decision,
        busy: false,
        phase: s.phase.kind === 'running' || s.phase.kind === 'final' ? s.phase : { kind: 'ready' },
      }));
    } catch (caught) {
      fail(caught);
    }
  }, [subscriptionId]);

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * Cancel (a verified direct route): open the official page now, then record what is being
   * cancelled and the user's go-ahead. Nothing is marked cancelled; the panel then asks the user to
   * finish on the page, and only proof confirms it.
   */
  const opened = (kind: string) =>
    trackLater('cancellation_page_opened', { subscription_id: subscriptionId, surface: 'detail', route_kind: kind });

  const openVerified = async (url: string) => {
    openTab(url);
    opened('verified');
    set({ busy: true });
    try {
      const prepared = await prepare(subscriptionId, newIdempotencyKey());
      const started = prepared.operation && prepared.operation.status === 'not_started' ? await confirm(prepared.operation) : prepared;
      set({ overview: started, busy: false, phase: { kind: 'ready' } });
      onChanged();
    } catch (caught) {
      // Already in progress, for example: the page is open either way, so show where it stands.
      console.error('[cancel] not recorded', caught instanceof Error ? caught.message : 'unknown');
      await load();
    }
  };

  // The card's Cancel: start once, as soon as the screen opens.
  const started = useRef(false);
  useEffect(() => {
    if (startWith && !started.current) {
      started.current = true;
      void openVerified(startWith);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startWith]);

  /** Review, step 1: record what will be cancelled. */
  const startReview = async () => {
    set({ busy: true });
    try {
      set({ overview: await prepare(subscriptionId, newIdempotencyKey()), busy: false, phase: { kind: 'confirm' } });
    } catch (caught) {
      fail(caught);
    }
  };

  /** Review, step 2: the user's confirmation, then the merchant's official page in a tab. */
  const continueReview = async () => {
    trackLater('review_clicked', { subscription_id: subscriptionId, surface: 'detail' });
    const op = state.overview?.operation;
    if (!op || !state.overview) return;
    set({ busy: true });
    try {
      const overview = await confirm(op);
      openTab(overview.route.url);
      opened(pageKind(overview.route));
      set({ overview, busy: false, phase: { kind: 'ready' } });
      onChanged();
    } catch (caught) {
      fail(caught);
    }
  };

  const openRoute = () => {
    if (!state.overview) return;
    openTab(state.overview.route.url);
    opened(pageKind(state.overview.route));
  };

  const finished = async () => {
    const op = state.overview?.operation;
    if (!op) return;
    set({ busy: true });
    try {
      set({ overview: await reportFinished(op.id), busy: false });
      onChanged();
    } catch (caught) {
      fail(caught);
    }
  };

  const keep = async () => {
    const op = state.overview?.operation;
    if (!op) return;
    set({ busy: true });
    try {
      set({ overview: await stop(op.id), busy: false, phase: { kind: 'ready' } });
      onChanged();
    } catch (caught) {
      fail(caught);
    }
  };

  /** Automated Cancel. Only offered when decideButton said so. */
  const startCancel = () => {
    const decision = state.decision;
    if (decision?.kind !== 'cancel') return;
    // Chrome grants a merchant's domains only straight from this click.
    const granted = requestMerchantAccess(decision.script);
    void (async () => {
      if (!(await granted)) {
        set({ phase: { kind: 'ran', outcome: 'user_stopped' } });
        return;
      }
      set({ busy: true });
      let operationId: string | null = null;
      try {
        const prepared = await prepare(subscriptionId, newIdempotencyKey());
        const started = prepared.operation ? await confirm(prepared.operation) : prepared;
        operationId = started.operation?.id ?? null;
        set({ overview: started, busy: false, phase: { kind: 'running', progress: 'Starting', signIn: false } });
        onChanged();
      } catch (caught) {
        fail(caught);
        return;
      }

      const run = await runScript(
        decision.script,
        chromeDriver(),
        {
          progress: (text) =>
            setState((s) => (s.phase.kind === 'running' ? { ...s, phase: { ...s.phase, progress: text } } : s)),
          signInNeeded: () =>
            setState((s) => (s.phase.kind === 'running' ? { ...s, phase: { ...s.phase, signIn: true } } : s)),
          confirmFinal: () =>
            new Promise<boolean>((resolve) => {
              finalAnswer.current = resolve;
              set({ phase: { kind: 'final' } });
            }),
        },
        { plan: state.overview?.plan ?? null },
      );
      await recordRun(decision.scriptId, operationId, run, extensionVersion(), browserName());
      // The merchant's success screen is not proof on its own: the confirmation email is.
      if (run.outcome === 'merchant_confirmed' && operationId) {
        try {
          set({ overview: await reportFinished(operationId) });
        } catch (caught) {
          fail(caught);
          return;
        }
      }
      set({ phase: { kind: 'ran', outcome: run.outcome } });
      onChanged();
    })();
  };

  const answerFinal = (ok: boolean) => {
    finalAnswer.current?.(ok);
    finalAnswer.current = null;
    if (ok) set({ phase: { kind: 'running', progress: 'Confirming with the merchant', signIn: false } });
  };

  return { state, load, startReview, continueReview, openRoute, openVerified, finished, keep, startCancel, answerFinal };
}
