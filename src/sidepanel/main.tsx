import { mount } from '../components/mount';
import { fetchSubscriptionById } from '../api/data';
import { chromePermission, loadPrefs, requestCheck, savePrefs } from '../api/notifications';
import { loadReminderTime, saveReminderTime } from '../api/push';
import { traceAppUrl } from '../lib/config';
import { useTrace } from '../sync/useTrace';
import { Detail } from './Detail';
import type { SettingsApi } from './NotificationSettings';
import { SidePanel } from './SidePanel';

const settingsApi: SettingsApi = {
  load: loadPrefs,
  save: savePrefs,
  permission: chromePermission,
  checkNow: requestCheck,
  loadTime: loadReminderTime,
  saveTime: saveReminderTime,
};

function App() {
  const { view, activity, actions } = useTrace();
  return <SidePanel
      state={view}
      activity={activity}
      actions={actions}
      appUrl={traceAppUrl}
      settingsApi={settingsApi}
      loadSubscription={fetchSubscriptionById}
      renderDetail={(sub, back, startWith) => (
        <Detail key={sub.id} sub={sub} onBack={back} onChanged={actions.retry} startWith={startWith} />
      )}
    />;
}

mount(<App />);
