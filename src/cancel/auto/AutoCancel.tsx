/// <reference types="chrome" />
import { useEffect, useRef, useState } from 'react';
import type { CancelScript } from '../engine/core';
import {
  acceptConsent,
  fetchAutoPlan,
  fetchServedScripts,
  finishAttempt,
  hasConsent,
  record,
  signedInEmail,
  startAutoAttempt,
  type AutoPlan,
} from './api';
import { requestSiteAccess, showSelf, startRun, type Run } from './driver';
import {
  initialRun,
  onEngine,
  pageLoadedAfterConfirm,
  resumeOnLoad,
  tabClosed,
  tabLeft,
  userConfirms,
  userKeeps,
  type Effect,
  type RunState,
} from './flow';
import { verifyScripts } from './verify';

// The automatic-cancel window (spec §7A/§8 v2, Chrome). Opened by the Trace Web App's
// "Cancel automatically" (background/index.ts, trace:cancel). Trace clicks through the merchant's own
// pages in a normal tab; the final cancel click happens only after "Confirm cancel" here.
// [CONFIRM-FIGMA] No design frame yet: built from the extension's existing classes.

export type Setup =
  | { kind: 'loading' }
  | { kind: 'signed_out' }
  | { kind: 'not_found' }
  | { kind: 'manual'; plan: AutoPlan; why: string }
  | { kind: 'consent'; plan: AutoPlan; script: CancelScript }
  | { kind: 'ready'; plan: AutoPlan; script: CancelScript }
  | { kind: 'run'; plan: AutoPlan; script: CancelScript; attemptId: string };

const code = (e: unknown) => (e instanceof Error ? e.message.split(':')[0] : 'unknown');
const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

export function AutoCancel({ subscriptionId }: { subscriptionId: string | null }) {
  const [setup, setSetup] = useState<Setup>({ kind: 'loading' });
  const [run, setRun] = useState<RunState>(initialRun());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const runRef = useRef<Run | null>(null);
  const stateRef = useRef<RunState>(run);
  const attemptRef = useRef<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        if (!subscriptionId) return setSetup({ kind: 'not_found' });
        if ((await signedInEmail()) === null) return setSetup({ kind: 'signed_out' });
        const plan = await fetchAutoPlan(subscriptionId);
        if (!plan) return setSetup({ kind: 'not_found' });
        if (plan.billedVia === 'apple' || plan.billedVia === 'google')
          return setSetup({ kind: 'manual', plan, why: `${plan.name} is billed by ${plan.billedVia === 'apple' ? 'Apple' : 'Google Play'}, so it’s cancelled in that store.` });
        if (!plan.assisted || !plan.guideKey)
          return setSetup({ kind: 'manual', plan, why: `Automatic cancel isn’t available for ${plan.name} yet.` });
        const verified = await verifyScripts(await fetchServedScripts());
        const script = verified.scripts[plan.guideKey];
        if (!script) return setSetup({ kind: 'manual', plan, why: `Trace couldn’t check ${plan.name}’s cancel steps, so it won’t run them.` });
        setSetup({ kind: (await hasConsent()) ? 'ready' : 'consent', plan, script });
      } catch (e) {
        console.error('[auto-cancel] setup', code(e));
        setError('Trace couldn’t load this cancellation. Try again from the Trace Web App.');
      }
    })();
  }, [subscriptionId]);

  // Closing this window stops the run; nothing is clicked after that.
  useEffect(() => {
    const leave = () => runRef.current?.stop();
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, []);

  const apply = (next: { state: RunState; effects: Effect[] }) => {
    stateRef.current = next.state;
    setRun(next.state);
    for (const effect of next.effects) {
      if (effect.kind === 'send') runRef.current?.send(effect.message);
      else if (effect.kind === 'focus') effect.target === 'tab' ? runRef.current?.showTab() : showSelf();
      else if (attemptRef.current) void record(attemptRef.current, effect);
    }
  };

  const consent = async () => {
    if (setup.kind !== 'consent') return;
    setBusy(true);
    try {
      await acceptConsent();
      setSetup({ ...setup, kind: 'ready' });
    } catch (e) {
      console.error('[auto-cancel] consent', code(e));
      setError('Couldn’t save that. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const begin = async () => {
    if (setup.kind !== 'ready') return;
    // Chrome asks for site access only from the click itself, so this comes first.
    const allowed = await requestSiteAccess(setup.script);
    if (!allowed) {
      setError(`Trace needs access to ${host(setup.script.start_url)} to click through for you.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const attemptId = await startAutoAttempt(subscriptionId!);
      attemptRef.current = attemptId;
      await record(attemptId, { kind: 'event', event: 'inapp_started' });
      stateRef.current = initialRun();
      setRun(stateRef.current);
      setSetup({ ...setup, kind: 'run', attemptId });
      runRef.current = await startRun(setup.script, {
        resumeAt: () => resumeOnLoad(setup.script, stateRef.current),
        onLoadedWithoutRun: () => apply(pageLoadedAfterConfirm(stateRef.current)),
        onEngine: (m) => apply(onEngine(stateRef.current, m)),
        onLeft: () => {
          stateRef.current = tabLeft(stateRef.current);
          setRun(stateRef.current);
        },
        onClosed: () => apply(tabClosed(stateRef.current)),
      });
    } catch (e) {
      console.error('[auto-cancel] start', code(e));
      setError('Trace couldn’t start. Use the cancel page below instead.');
    } finally {
      setBusy(false);
    }
  };

  const iCancelled = async () => {
    if (!attemptRef.current) return;
    setBusy(true);
    try {
      await finishAttempt(attemptRef.current);
      apply({ state: { ...stateRef.current, phase: { kind: 'submitted' } }, effects: [] });
    } catch (e) {
      console.error('[auto-cancel] finish', code(e));
      setError('Couldn’t save that. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AutoCancelView
      setup={setup}
      run={run}
      error={error}
      busy={busy}
      on={{
        consent: () => void consent(),
        begin: () => void begin(),
        keep: () => apply(userKeeps(stateRef.current)),
        confirm: () => apply(userConfirms(stateRef.current)),
        cancelled: () => void iCancelled(),
      }}
    />
  );
}

export type ViewActions = { consent(): void; begin(): void; keep(): void; confirm(): void; cancelled(): void };

/**
 * What the Cancel window shows for one setup step or run phase. No Chrome or Trace calls: the design
 * preview (src/preview) renders it with sample data.
 */
export function AutoCancelView({
  setup,
  run,
  error,
  busy,
  on,
}: {
  setup: Setup;
  run: RunState;
  error: string | null;
  busy: boolean;
  on: ViewActions;
}) {
  const shell = (title: string, body: React.ReactNode) => (
    <div className="surface surface--panel">
      <div className="glow" aria-hidden="true" />
      <main className="content" aria-live="polite">
        <div className="hero">
          <h1 className="display">{title}</h1>
        </div>
        {body}
        {error && <p className="note" role="alert">{error}</p>}
      </main>
    </div>
  );

  const pageLink = (plan: AutoPlan) => (
    <>
      {plan.steps.length > 0 && (
        <ol className="body">
          {plan.steps.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
      )}
      {plan.url && (
        <a className="button button--ghost button--block" href={plan.url} target="_blank" rel="noopener noreferrer">
          Open {plan.name}’s cancel page
        </a>
      )}
      {plan.helpUrl && plan.helpUrl !== plan.url && (
        <a className="note" href={plan.helpUrl} target="_blank" rel="noopener noreferrer">
          {plan.name}’s official cancel steps
        </a>
      )}
    </>
  );

  if (setup.kind === 'loading') return shell('Cancel', error ? null : <p className="body">Getting things ready…</p>);
  if (setup.kind === 'signed_out')
    return shell('Sign in to Trace', <p className="body">Open the Trace extension and sign in with the same account as the Web App, then try again.</p>);
  if (setup.kind === 'not_found')
    return shell('Not found', <p className="body">This subscription isn’t in the Trace account signed in to this extension.</p>);
  if (setup.kind === 'manual') return shell(`Cancel ${setup.plan.name}`, <><p className="body">{setup.why}</p>{pageLink(setup.plan)}</>);

  const { plan, script } = setup;
  const site = host(script.start_url);

  if (setup.kind === 'consent')
    return shell(
      'Cancel inside Trace',
      <>
        <ul className="body">
          <li>Trace opens {plan.name}’s own website in a new tab and clicks through to its cancel page for you.</li>
          <li>You sign in to {plan.name} yourself. Trace never sees or stores your password.</li>
          <li>Nothing is cancelled until you tap Confirm cancel here.</li>
          <li>If {plan.name} asks to check it’s you, finish that in the tab.</li>
          <li>We record only whether each step worked, never what’s on the page.</li>
        </ul>
        <button type="button" className="button button--light button--block" disabled={busy} onClick={on.consent}>
          Continue
        </button>
        {plan.url && (
          <a className="button button--ghost button--block" href={plan.url} target="_blank" rel="noopener noreferrer">
            Use {plan.name}’s website instead
          </a>
        )}
      </>,
    );

  if (setup.kind === 'ready')
    return shell(
      `Cancel ${plan.name}`,
      <>
        <p className="body">
          Trace opens {site} in a new tab and clicks through to the cancel button. Chrome will ask once to let Trace
          use {site}.
        </p>
        <button type="button" className="button button--light button--block" disabled={busy} onClick={on.begin}>
          Start
        </button>
        {pageLink(plan)}
      </>,
    );

  // The run.
  const phase = run.phase;
  switch (phase.kind) {
    case 'running':
      return shell(`Cancelling ${plan.name}…`, <p className="body">Trace is clicking through {site} in the other tab. Nothing is cancelled until you confirm here.</p>);
    case 'login':
      return shell(`Sign in to ${plan.name}`, <p className="body">Sign in on {site} in the tab. Trace never sees your password. It continues once you’re in.</p>);
    case 'challenge':
      return shell(`${plan.name} needs to check it’s you`, <p className="body">Finish this step in the tab, then Trace continues.</p>);
    case 'away':
      return shell('Waiting', <p className="body">The tab left {site} (for example to sign in with Google). Trace continues when it’s back on {site}.</p>);
    case 'confirm':
      return shell(
        `Cancel ${plan.name}?`,
        <>
          {phase.summary && <p className="body">{plan.name} says: “{phase.summary}”</p>}
          {phase.fee && (
            <p className="body" role="alert">
              {plan.name} shows a fee or charge: “{phase.fee}”. Check it before you confirm.
            </p>
          )}
          {/* Keep subscription has the focus: confirming is always a deliberate tap. */}
          <button type="button" className="button button--ghost button--block" autoFocus onClick={on.keep}>
            Keep subscription
          </button>
          <button type="button" className="button button--danger button--block" onClick={on.confirm}>
            Confirm cancel
          </button>
        </>,
      );
    case 'confirming':
      return shell(`Cancelling ${plan.name}…`, <p className="body">Trace pressed {plan.name}’s cancel button. Waiting for its confirmation screen.</p>);
    case 'submitted':
      return shell(
        'Cancellation submitted',
        <p className="body">Waiting for {plan.name}’s confirmation email. Trace marks it cancelled when it arrives. You can close this window.</p>,
      );
    case 'kept':
      return shell('Nothing was cancelled', <p className="body">You kept your {plan.name} subscription. You can close this window.</p>);
    case 'unknown':
    case 'failed':
      return shell(
        phase.kind === 'unknown' ? `Did ${plan.name} cancel it?` : 'Finish in the tab',
        <>
          <p className="body">
            {phase.kind === 'unknown'
              ? `Trace couldn’t see ${plan.name}’s confirmation screen. Check the tab.`
              : phase.code === 'fee_screen'
                ? `${plan.name} shows a fee or charge, so Trace stopped. Read it in the tab and decide yourself.`
                : `Trace couldn’t finish automatically. You can finish in the tab with ${plan.name}’s official steps.`}
          </p>
          {pageLink(plan)}
          <button type="button" className="button button--light button--block" disabled={busy} onClick={on.cancelled}>
            I’ve cancelled
          </button>
        </>,
      );
  }
}
