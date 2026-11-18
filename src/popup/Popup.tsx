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
import type { Discovery } from '../api/discovery';
import type { Rates } from '../lib/money';
import { showMoney } from '../lib/currency';
import { FeatureAlertCard } from '../components/FeatureAlertCard';
import type { PopupAlert } from './useFeatureAlert';

/**
 * Compact summary: monthly spending, a button that opens the side panel, and Open Full Dashboard
 * (the Web App) once signed in. `appUrl`: the Web App's address; the preview passes its own.
 */
export function Popup({
  state,
  appUrl = traceAppUrl,
  featureAlert = null,
}: {
  state: ViewState;
  appUrl?: string | null;
  /** A Premium feature alert (Free only; the server decides when one is due). */
  featureAlert?: PopupAlert | null;
}) {
  const [windowId, setWindowId] = useState<number | null>(null);
  const [opening, setOpening] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  useEffect(() => {
    void currentWindowId().then(setWindowId);
  }, []);

  const newCount = state.kind === 'ready' ? (state.detections?.length ?? 0) : 0;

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
        {featureAlert && state.kind === 'ready' && (
          <FeatureAlertCard alert={featureAlert.alert} onClose={featureAlert.onClose} onUpgrade={featureAlert.onUpgrade} />
        )}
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

function summary(state: ViewState) {
  switch (state.kind) {
    case 'loading':
      return <p className="body">Loading…</p>;
    case 'not-configured':
      return <p className="body">This build isn’t set up yet.</p>;
    case 'signed-out':
      return <p className="body">Sign in to see what your subscriptions cost each month.</p>;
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
          </p>
          {/* The charges coming up: red and a size up, so it is seen first after the total. */}
          {state.spending && (
            <p className="popup__upcoming">{formatMoney(state.spending.upcoming30)} in the next 30 days</p>
          )}
          {state.spending && <UnconvertedNote count={state.spending.unconvertedCount} />}
          {state.discovery && state.discovery.total.count > 0 && <p className="body">{discoveryLine(state.discovery, state.rates ?? null)}</p>}
        </>
      );
  }
}

/** "3 active · 1 free trial", as in the side panel. */
export function activeLine(active: number, trials: number): string {
  const trialText = trials > 0 ? ` · ${trials} free ${trials === 1 ? 'trial' : 'trials'}` : '';
  return `${active} active${trialText}`;
}

/** "7 monthly · 3 yearly · $1,452 a year" from the server's summary (get_discovery_summary). */
export function discoveryLine(d: Discovery, rates: Rates | null, display: string | null = null): string {
  const year = showMoney({ amount: d.total.annual, currency: d.currency }, display ?? d.currency, rates);
  const total = year.state === 'unavailable' ? '' : ` · ${year.main} a year`;
  return `${d.monthly.count} monthly · ${d.yearly.count} yearly${total}`;
}
