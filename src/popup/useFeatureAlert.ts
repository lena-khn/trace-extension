import { useEffect, useRef, useState } from 'react';
import { fetchProInfo } from '../api/plan';
import {
  alertPlansUrl,
  canAskInPopup,
  claimAlert,
  fetchAlertsEnabled,
  lastAskedAt,
  markAsked,
  recordAlert,
  signedInAt,
  type ClaimedAlert,
} from '../api/featureAlerts';
import { traceAppUrl } from '../lib/config';
import type { ViewState } from '../types';

/** A moment after the popup has its figures, so the alert never appears before the summary. */
const SETTLE_MS = 800;

export type PopupAlert = { alert: ClaimedAlert; onClose: () => void; onUpgrade: () => void };

/** Asks the Trace server once per popup opening (when polite) whether a Premium feature alert is due. */
export function useFeatureAlert(view: ViewState, appUrl: string | null = traceAppUrl): PopupAlert | null {
  const [alert, setAlert] = useState<ClaimedAlert | null>(null);
  const asked = useRef(false);
  const viewRef = useRef(view);
  viewRef.current = view;
  const ready = view.kind === 'ready' && view.sync.state !== 'syncing';

  useEffect(() => {
    if (!ready || asked.current || !appUrl) return;
    asked.current = true;
    let live = true;
    const timer = window.setTimeout(() => {
      void (async () => {
        const [info, enabled, signedIn] = await Promise.all([
          fetchProInfo().catch(() => null),
          fetchAlertsEnabled(),
          signedInAt(),
        ]);
        const now = Date.now();
        const gate = {
          view: viewRef.current,
          tier: info?.tier ?? null,
          enabled,
          now,
          signedInAt: signedIn,
          lastAskedAt: lastAskedAt(),
        };
        if (!live || !canAskInPopup(gate)) return;
        markAsked(now);
        const claimed = await claimAlert();
        if (live && claimed) setAlert(claimed);
      })();
    }, SETTLE_MS);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [ready, appUrl]);

  if (!alert || !appUrl) return null;
  return {
    alert,
    onClose: () => {
      recordAlert(alert.id, 'dismissed');
      setAlert(null);
    },
    onUpgrade: () => {
      recordAlert(alert.id, 'clicked');
      setAlert(null);
      const url = alertPlansUrl(appUrl, alert.feature);
      if (typeof chrome !== 'undefined' && chrome.tabs?.create) void chrome.tabs.create({ url, active: true });
      else window.open(url, '_blank', 'noopener');
    },
  };
}
