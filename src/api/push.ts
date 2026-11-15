/// <reference types="chrome" />
import { webPushPublicKey } from '../lib/config';
import { installId } from './analytics';
import { supabase } from './supabase';

// On-time reminders (migration 20261115160000). The extension subscribes to Web Push; Trace's notify
// job sends an EMPTY push the minute a reminder is due, which wakes this service worker to fetch and
// show it (extension_pending_notifications). No reminder text goes through the push service.

const SAVED_KEY = 'trace.pushSubscription';
const RESAVE_MS = 24 * 3_600_000;

function fromB64url(text: string): Uint8Array {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4);
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

const b64url = (buffer: ArrayBuffer | null) =>
  buffer
    ? btoa(String.fromCharCode(...new Uint8Array(buffer)))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '')
    : null;

type Saved = { endpoint: string; userId: string; at: number };

/**
 * Makes sure this install's push subscription exists and that Trace has it for the signed-in user.
 * Saved again when the endpoint or the user changes, or once a day. Quietly does nothing without a
 * key, a session, or Push support; the 15-minute check still shows reminders then.
 */
export async function ensurePushSubscription(
  registration: ServiceWorkerRegistration | undefined,
): Promise<'saved' | 'unchanged' | 'off'> {
  if (!webPushPublicKey || !registration?.pushManager || !supabase) return 'off';
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user.id;
  const id = await installId();
  if (!userId || !id) return 'off';
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: false,
      applicationServerKey: fromB64url(webPushPublicKey).buffer as ArrayBuffer,
    }));
  const saved = (await chrome.storage.local.get(SAVED_KEY))[SAVED_KEY] as Saved | undefined;
  if (
    saved &&
    saved.endpoint === subscription.endpoint &&
    saved.userId === userId &&
    Date.now() - saved.at < RESAVE_MS
  )
    return 'unchanged';
  const { error } = await supabase.rpc('set_extension_push_subscription', {
    p_install_id: id,
    p_endpoint: subscription.endpoint,
    p_p256dh: b64url(subscription.getKey('p256dh')),
    p_auth: b64url(subscription.getKey('auth')),
  });
  if (error) throw new Error(`push subscription: ${error.code ?? ''}`);
  await chrome.storage.local.set({
    [SAVED_KEY]: { endpoint: subscription.endpoint, userId, at: Date.now() } satisfies Saved,
  });
  return 'saved';
}

/** Reminder time and days, shared with the Trace app (notification_preferences). */
export type ReminderTime = { hour: number; minute: number; days: number[] };
export const DEFAULT_REMINDER_TIME: ReminderTime = { hour: 9, minute: 0, days: [7, 3, 1, 0] };
export const REMINDER_DAY_CHOICES = [7, 3, 1, 0] as const;

export async function loadReminderTime(): Promise<ReminderTime> {
  if (!supabase) throw new Error('not_configured');
  const { data, error } = await supabase
    .from('notification_preferences')
    .select('send_hour, send_minute, reminder_days')
    .maybeSingle();
  if (error) throw new Error(`reminder time: ${error.code ?? ''}`);
  if (!data) return DEFAULT_REMINDER_TIME;
  return {
    hour: Number(data.send_hour ?? 9),
    minute: Number(data.send_minute ?? 0),
    days:
      Array.isArray(data.reminder_days) && data.reminder_days.length
        ? (data.reminder_days as number[])
        : DEFAULT_REMINDER_TIME.days,
  };
}

/** Saves the time (and days) for every reminder, in the user's own time zone. */
export async function saveReminderTime(time: ReminderTime): Promise<void> {
  if (!supabase) throw new Error('not_configured');
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error('signed_out');
  const days = [...new Set(time.days)].filter((d) => d >= 0 && d <= 30).sort((a, b) => b - a);
  if (!days.length) throw new Error('no_days');
  const { error } = await supabase
    .from('notification_preferences')
    .upsert(
      {
        user_id: data.user.id,
        send_hour: time.hour,
        send_minute: time.minute,
        reminder_days: days,
      },
      { onConflict: 'user_id' },
    );
  if (error) throw new Error(`reminder time: ${error.code ?? ''}`);
}

/** "09:05" for a time input, and back. */
export const toTimeInput = (t: Pick<ReminderTime, 'hour' | 'minute'>) =>
  `${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')}`;
export function fromTimeInput(value: string): { hour: number; minute: number } | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  return hour <= 23 && minute <= 59 ? { hour, minute } : null;
}
