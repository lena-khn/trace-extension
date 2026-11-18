import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { Button, Section } from '../components/ui';
import { PREF_KEYS, PREF_LABELS, type PrefKey, type Prefs } from '../notify/feed';
import { fromTimeInput, REMINDER_DAY_CHOICES, toTimeInput, type ReminderTime } from '../api/push';
import { fetchProInfo, priceLine, type ProInfo } from '../api/plan';
import { ProLock, type ExtensionProFeature } from '../components/ProLock';
import { fetchAlertsEnabled, saveAlertsEnabled } from '../api/featureAlerts';

/** Switches whose notifications only Pro gets (the server holds them back on Free: 20261116120000). */
export const PRO_PREFS: Partial<Record<PrefKey, ExtensionProFeature>> = {
  renewals: 'renewal_alerts',
  trials: 'trial_alerts',
  price_changes: 'price_hike_alerts',
};

// This Chrome's notification switches. They belong to this install only: the Trace app keeps its own.

export type SettingsApi = {
  load: () => Promise<Prefs>;
  save: (change: Partial<Prefs>) => Promise<Prefs>;
  permission: () => Promise<'granted' | 'denied'>;
  checkNow: () => void;
  /** Reminder time and days, shared with the app (absent in the design preview). */
  loadTime?: () => Promise<ReminderTime>;
  saveTime?: (time: ReminderTime) => Promise<void>;
};

const DAY_LABEL = (d: number) => (d === 0 ? 'On the day' : d === 1 ? '1 day before' : `${d} days before`);

/** When renewal and trial reminders arrive: a time of day and which days before. */
function ReminderTimeSettings({ load, save }: { load: () => Promise<ReminderTime>; save: (time: ReminderTime) => Promise<void> }) {
  const [time, setTime] = useState<ReminderTime | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  useEffect(() => {
    load().then(setTime, () => setStatus('Couldn’t load your reminder time.'));
  }, [load]);
  const update = async (next: ReminderTime) => {
    const before = time;
    setTime(next);
    setStatus(null);
    try {
      await save(next);
      setStatus('Saved');
    } catch {
      setTime(before);
      setStatus('Not saved. Try again.');
    }
  };
  if (!time) return status ? <p className="body settings__problem">{status}</p> : null;
  return (
    <div className="settings glass">
      <label className="settings__row">
        <span className="settings__text">
          <span className="settings__title">Reminder time</span>
          <span className="settings__hint">Your local time. The app uses it too.</span>
        </span>
        <input
          type="time"
          className="field__input"
          value={toTimeInput(time)}
          onChange={(e) => {
            const t = fromTimeInput(e.target.value);
            if (t) void update({ ...time, ...t });
          }}
        />
      </label>
      <div className="chips" role="group" aria-label="Remind me">
        {REMINDER_DAY_CHOICES.map((d) => {
          const on = time.days.includes(d);
          return (
            <button
              key={d}
              type="button"
              className={`chip ${on ? 'chip--on' : ''}`}
              aria-pressed={on}
              onClick={() => {
                const days = on ? time.days.filter((x) => x !== d) : [...time.days, d];
                if (days.length) void update({ ...time, days });
              }}
            >
              {DAY_LABEL(d)}
            </button>
          );
        })}
      </div>
      {status && <p className="note">{status}</p>}
    </div>
  );
}

export function NotificationSettings({ api, onBack }: { api: SettingsApi; onBack: () => void }) {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [permission, setPermission] = useState<'granted' | 'denied' | null>(null);
  const [saving, setSaving] = useState<PrefKey | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [pro, setPro] = useState<ProInfo | null>(null);
  const [lock, setLock] = useState<ExtensionProFeature | null>(null);
  // Pro feature tips: one setting on the Trace server for the extension and the Web App (Free only).
  const [tips, setTips] = useState<boolean | null>(null);
  const [savingTips, setSavingTips] = useState(false);
  useEffect(() => {
    if (pro?.tier !== 'free') return;
    let live = true;
    void fetchAlertsEnabled().then((on) => live && setTips(on));
    return () => {
      live = false;
    };
  }, [pro?.tier]);

  useEffect(() => {
    let live = true;
    fetchProInfo().then(
      (info) => live && setPro(info),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    void api.permission().then(setPermission);
    api.load().then(setPrefs, () => setProblem('Your notification settings couldn’t be loaded. Try again in a moment.'));
  }, [api]);

  const toggle = async (key: PrefKey) => {
    if (!prefs) return;
    const next = !prefs[key];
    setSaving(key);
    setProblem(null);
    setPrefs({ ...prefs, [key]: next });
    try {
      setPrefs(await api.save({ [key]: next }));
    } catch {
      setPrefs(prefs);
      setProblem('That change wasn’t saved. Try again.');
    } finally {
      setSaving(null);
    }
  };

  return (
    <>
      <button type="button" className="back" onClick={onBack}>
        <Icon name="arrowLeft" size={16} />
        Subscriptions
      </button>
      <Section title="Notifications" subtitle="What this Chrome tells you about. The Trace app has its own settings.">
        {permission === 'denied' && (
          <div className="panel glass">
            <p className="panel__title panel__title--warn">Chrome is blocking Trace’s notifications</p>
            <p className="body">Allow notifications for Trace in Chrome’s settings, then come back. Your switches below are kept.</p>
          </div>
        )}
        {problem && <p className="body settings__problem">{problem}</p>}
        {!prefs && !problem && <p className="body">Loading…</p>}
        {prefs && (
          <div className="settings glass">
            {PREF_KEYS.map((key) => {
              // Free: a Pro alert's switch shows off and opens the Pro popup; the saved choice is kept.
              const locked = pro?.tier === 'free' ? PRO_PREFS[key] : undefined;
              const on = locked ? false : prefs[key];
              return (
                <label key={key} className="settings__row">
                  <span className="settings__text">
                    <span className="settings__title">
                      {PREF_LABELS[key].title}
                      {locked && <span className="tag pro-dialog__tag settings__pro">Pro</span>}
                    </span>
                    <span className="settings__hint">{PREF_LABELS[key].text}</span>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    className="switch"
                    checked={on}
                    disabled={saving === key}
                    aria-checked={on}
                    onChange={() => (locked ? setLock(locked) : void toggle(key))}
                  />
                </label>
              );
            })}
          </div>
        )}
        {api.loadTime && api.saveTime && <ReminderTimeSettings load={api.loadTime} save={api.saveTime} />}
        {pro?.tier === 'free' && tips != null && (
          <div className="settings glass">
            <label className="settings__row">
              <span className="settings__text">
                <span className="settings__title">Pro feature tips</span>
                <span className="settings__hint">A short note now and then about a Pro feature, here and in the Web App.</span>
              </span>
              <input
                type="checkbox"
                role="switch"
                className="switch"
                checked={tips}
                aria-checked={tips}
                disabled={savingTips}
                onChange={() => {
                  const next = !tips;
                  setSavingTips(true);
                  void saveAlertsEnabled(next).then((ok) => {
                    setSavingTips(false);
                    if (ok) setTips(next);
                    else setProblem('That change wasn’t saved. Try again.');
                  });
                }}
              />
            </label>
          </div>
        )}
        <p className="body">Reminders arrive at your time while Chrome is running. Windows and macOS must allow Chrome’s notifications.</p>
        <Button
          variant="ghost"
          small
          onClick={() => {
            api.checkNow();
            setChecked(true);
          }}
        >
          {checked ? 'Checked just now' : 'Check now'}
        </Button>
      </Section>
      {lock && <ProLock feature={lock} price={pro ? priceLine(pro.prices) : null} onClose={() => setLock(null)} />}
    </>
  );
}
