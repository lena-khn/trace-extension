import { mount } from '../components/mount';
import { Glow } from '../components/ui';
import { Popup } from '../popup/Popup';
import { DetailView } from '../sidepanel/Detail';
import { SidePanel } from '../sidepanel/SidePanel';
import type { SettingsApi } from '../sidepanel/NotificationSettings';
import { ALL_ON, type Prefs } from '../notify/feed';
import type { Actions, Activity } from '../types';
import { sampleControls } from './cancelSamples';
import { sampleStates, type SampleName } from './samples';
import { isAlertFeature } from '../api/featureAlerts';
import { toDiscovery } from '../api/discovery';

// Dev-only design preview: renders one surface in one state, chosen by the URL. Buttons do nothing.
const params = new URLSearchParams(location.search);
const name = (params.get('state') ?? 'signed-out') as SampleName;
const picked = sampleStates[name] ?? sampleStates['signed-out'];
// ?discovery=free|pro: SAMPLE monthly and yearly figures (the real ones come from get_discovery_summary);
// ?moment=1 also shows the one-time summary card.
const discovery = params.get('discovery');
const state =
  discovery && picked.kind === 'ready'
    ? {
        ...picked,
        discovery: toDiscovery({
          tier: discovery === 'pro' ? 'paid' : 'free',
          currency: picked.spending?.monthly.currency ?? 'USD',
          today: new Date().toISOString().slice(0, 10),
          ready: true,
          show_moment: params.get('moment') === '1',
          monthly: { count: 7, amount: 86, unconverted: 0 },
          yearly: { count: 3, amount: 420, monthly_equivalent: 35, unconverted: 0 },
          other: { count: 0, monthly_amount: 0 },
          total: { count: 10, monthly: 121, annual: 1452, unconverted: 0 },
          upcoming_yearly: { window_days: 60, count: 1, amount: 79 },
          renewing_soon: { window_days: 30, count: 4 },
          needs_review: 0,
          forgotten_yearly: {
            rows: [
              { id: 'y1', name: 'Pixelgrove Pro', price: 79, currency: 'USD', converted: 79, last_payment: '2025-12-04', next_renewal: '2026-12-04', basis: 'estimated', days_until: 15, status: 'active' },
              ...(discovery === 'pro'
                ? [{ id: 'y2', name: 'NameWharf Privacy Plus', price: 14.99, currency: 'USD', converted: 14.99, last_payment: '2026-01-22', next_renewal: '2027-01-22', basis: 'stated', days_until: 65, status: 'active' }]
                : []),
            ],
            total_count: discovery === 'pro' ? 2 : 3,
            hidden_count: discovery === 'pro' ? 0 : 2,
            hidden_amount: discovery === 'pro' ? null : 341,
          },
        }),
      }
    : picked;
const detail = params.get('detail');

const noop = () => {};
const actions: Actions = {
  signIn: noop,
  signOut: noop,
  connectGmail: noop,
  disconnectGmail: noop,
  setCurrency: noop,
  retry: noop,
  dismissNotice: noop,
};
const activity: Activity = {
  busy: null,
  notice:
    params.get('notice') === 'error'
      ? {
          tone: 'error',
          text: 'Trace needs permission to read Gmail. Tick the Gmail box on Google’s screen and try again.',
        }
      : null,
};

// Notification switches kept in memory (the preview never talks to Trace). ?blocked=1 shows Chrome blocking them.
let prefs: Prefs = { ...ALL_ON };
const settingsPreview: SettingsApi = {
  load: async () => prefs,
  save: async (change) => (prefs = { ...prefs, ...change }),
  permission: async () => (params.get('blocked') ? 'denied' : 'granted'),
  checkNow: noop,
};

const ready = sampleStates.ready;
const netflix =
  ready.kind === 'ready' ? ready.subscriptions.find((s) => s.provider === 'Netflix')! : null;

mount(
  params.get('surface') === 'popup' ? (
    <Popup
      state={state}
      appUrl={params.get('app') ? 'about:blank' : null}
      featureAlert={(() => {
        // ?alert=<feature>: a Premium feature alert in the popup (preview only).
        const f = params.get('alert');
        return isAlertFeature(f) ? { alert: { id: 'preview', feature: f }, onClose: noop, onUpgrade: noop } : null;
      })()}
    />
  ) : detail && netflix ? (
    <div className="surface surface--panel">
      <Glow />
      <main className="content">
        <DetailView sub={netflix} onBack={noop} c={sampleControls(detail)} />
      </main>
    </div>
  ) : (
    <SidePanel
      state={state}
      activity={activity}
      actions={actions}
      appUrl={params.get('app') ? 'about:blank' : null}
      renderDetail={(sub, back) => (
        <DetailView sub={sub} onBack={back} c={sampleControls('review')} />
      )}
      settingsApi={settingsPreview}
    />
  ),
);
