import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import {
  Button,
  Glow,
  LogoMark,
  SpendingAmount,
  UnconvertedNote,
  DASHBOARD_SIGNED_OUT,
  openDashboard,
} from '../components/ui';
import { traceAppUrl } from '../lib/config';
import { currentWindowId, openSidePanel } from '../lib/chrome';
import { formatMoney } from '../lib/money';
import type { ViewState } from '../types';

/**
 * Compact summary: monthly spending, a button that opens the side panel, and Open Full Dashboard
 * (the Web App) once signed in. `appUrl`: the Web App's address; the preview passes its own.
 */
export function Popup({ state, appUrl = traceAppUrl }: { state: ViewState; appUrl?: string | null }) {
  const [windowId, setWindowId] = useState<number | null>(null);
  const [opening, setOpening] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  useEffect(() => {
    void currentWindowId().then(setWindowId);
  }, []);

  const newCount = state.kind === 'ready' ? (state.detections?.length ?? 0) : 0;

  if (state.kind === 'signed-out') return <SignedOut onStart={() => openSidePanel(windowId)} />;

  return (
    <div className="surface surface--popup">
      <Glow />
      <div className="popup rise">
        <div className="popup__top">
          <span className="popup__brand">
            <LogoMark size="popup" />
            <span className="popup__logo">Trace</span>
          </span>
          {newCount > 0 && <span className="tag">{newCount} new</span>}
        </div>
        <div className="popup__amount">{summary(state)}</div>
        <Button variant="light" block onClick={() => openSidePanel(windowId)}>
          Open Trace
          <Icon name="arrowRight" size={16} />
        </Button>
        {appUrl && (state.kind === 'ready' || state.kind === 'empty') && (
          <Button
            variant="ghost"
            block
            busy={opening}
            onClick={() => {
              if (opening) return;
              setOpening(true);
              setSignedOut(false);
              void openDashboard(appUrl).then((r) => {
                setOpening(false);
                setSignedOut(r === 'signed-out');
              });
            }}
          >
            Open Full Dashboard
          </Button>
        )}
        {signedOut && (
          <p className="popup__message" role="alert">
            {DASHBOARD_SIGNED_OUT}
          </p>
        )}
      </div>
    </div>
  );
}

const PERKS = [
  { icon: 'wallet', title: 'One monthly total', text: 'Every subscription, added up for you' },
  { icon: 'calendar', title: 'Free trials', text: 'See when each trial ends' },
  { icon: 'trendUp', title: 'Price rises', text: 'Spot it when a plan costs more' },
] as const;

/**
 * Signed out: a welcome card. Sign-in itself runs in the side panel (a popup closes when Google's
 * window takes focus), so the button opens the side panel.
 */
function SignedOut({ onStart }: { onStart: () => void }) {
  return (
    <div className="surface surface--popup">
      <Glow />
      <div className="popup popup--welcome">
        <span className="popup__brand rise">
          <LogoMark size="popup" />
          <span className="popup__logo">Trace</span>
        </span>
        <div className="welcome__hero rise" style={{ animationDelay: 'var(--stagger)' }}>
          <div className="welcome__orb" aria-hidden="true">
            <Icon name="sparkle" size={22} />
          </div>
          <h1 className="welcome__title">
            Find every subscription <span className="welcome__accent">in your inbox</span>
          </h1>
          <p className="welcome__sub">Trace reads your receipts and shows what you pay each month.</p>
        </div>
        <ul className="welcome__perks glass">
          {PERKS.map((p, i) => (
            <li
              key={p.title}
              className="welcome__perk rise"
              style={{ animationDelay: `calc(var(--stagger) * ${i + 2})` }}
            >
              <span className="welcome__icon">
                <Icon name={p.icon} size={18} />
              </span>
              <span className="welcome__text">
                <span className="welcome__perk-title">{p.title}</span>
                <span className="welcome__perk-sub">{p.text}</span>
              </span>
            </li>
          ))}
        </ul>
        <div className="welcome__cta rise" style={{ animationDelay: 'calc(var(--stagger) * 5)' }}>
          <Button variant="light" block onClick={onStart}>
            Get started
            <Icon name="arrowRight" size={16} />
          </Button>
          <p className="welcome__trust">
            <Icon name="lock" size={12} />
            Sign in with Google · read-only Gmail access
          </p>
        </div>
      </div>
    </div>
  );
}

function summary(state: ViewState) {
  switch (state.kind) {
    case 'loading':
      return <p className="body">Loading…</p>;
    case 'not-configured':
      return <p className="body">This build isn’t set up yet.</p>;
    case 'signed-out':
      return null;
    case 'error':
      return (
        <p className="body">{state.offline ? 'You’re offline.' : 'Couldn’t load Trace.'} Open Trace to try again.</p>
      );
    case 'no-gmail':
      return <p className="body">Connect Gmail to see your monthly subscription spending.</p>;
    case 'empty':
      return (
        <>
          <span className="label">Monthly subscription spending</span>
          <p className="body">
            {state.accounts.some((a) => a.scanning) ? 'Trace is reading your inbox.' : 'No subscriptions found yet.'}
          </p>
        </>
      );
    case 'ready':
      return (
        <>
          <span className="label">Monthly subscription spending</span>
          {state.spending ? (
            <SpendingAmount monthly={state.spending.monthly} />
          ) : (
            <p className="body">Total not available.</p>
          )}
          <p className="body">
            {activeLine(state.subscriptions.filter((s) => s.verification.state === 'verified').length, state.trials?.length ?? 0)}
            {state.spending && ` · ${formatMoney(state.spending.upcoming30)} in the next 30 days`}
          </p>
          {state.spending && <UnconvertedNote count={state.spending.unconvertedCount} />}
        </>
      );
  }
}

/** "3 active · 1 free trial", as in the side panel. */
export function activeLine(active: number, trials: number): string {
  const trialText = trials > 0 ? ` · ${trials} free ${trials === 1 ? 'trial' : 'trials'}` : '';
  return `${active} active${trialText}`;
}
