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

// Dev-only design preview: renders one surface in one state, chosen by the URL. Buttons do nothing.
const params = new URLSearchParams(location.search);
const name = (params.get('state') ?? 'signed-out') as SampleName;
const state = sampleStates[name] ?? sampleStates['signed-out'];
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
