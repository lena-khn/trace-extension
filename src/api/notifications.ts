/// <reference types="chrome" />
import { installId } from './analytics';
import { supabase } from './supabase';
import { toPrefs, type Pending, type Prefs } from '../notify/feed';

// The extension's notification calls (migration 20261115118000). Every one acts for the signed-in
// user only; the backend checks that the install belongs to them.

function client() {
  if (!supabase) throw new Error('not_configured');
  return supabase;
}

export function browserTimezone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

export function extensionVersion(): string | null {
  return typeof chrome !== 'undefined' && chrome.runtime?.getManifest ? chrome.runtime.getManifest().version : null;
}

export async function chromePermission(): Promise<'granted' | 'denied'> {
  if (typeof chrome === 'undefined' || !chrome.notifications?.getPermissionLevel) return 'denied';
  return (await chrome.notifications.getPermissionLevel()) === 'granted' ? 'granted' : 'denied';
}

export async function registerInstall(id: string, version: string | null, permission: string, timezone: string | null): Promise<Prefs> {
  const { data, error } = await client().rpc('register_extension_installation', {
    p_install_id: id,
    p_version: version,
    p_permission: permission,
    p_timezone: timezone,
  });
  if (error) throw new Error(`register: ${error.code ?? ''}`);
  return toPrefs(data);
}

/** This install's switches (registering it first, which is harmless when already registered). */
export async function loadPrefs(): Promise<Prefs> {
  const id = await installId();
  if (!id) throw new Error('no_install');
  return registerInstall(id, extensionVersion(), await chromePermission(), browserTimezone());
}

export async function savePrefs(prefs: Partial<Prefs>): Promise<Prefs> {
  const id = await installId();
  if (!id) throw new Error('no_install');
  const { data, error } = await client().rpc('set_extension_notification_prefs', { p_install_id: id, p_prefs: prefs });
  if (error) throw new Error(`prefs: ${error.code ?? ''}`);
  return toPrefs(data);
}

export async function pendingFor(id: string): Promise<Pending[]> {
  const { data, error } = await client().rpc('extension_pending_notifications', { p_install_id: id, p_limit: 5 });
  if (error) throw new Error(`pending: ${error.code ?? ''}`);
  return (data ?? []) as Pending[];
}

export async function markShown(id: string, ids: string[]): Promise<void> {
  const { error } = await client().rpc('extension_notification_shown', { p_install_id: id, p_ids: ids });
  if (error) throw new Error(`shown: ${error.code ?? ''}`);
}

export async function markClicked(notificationId: string): Promise<void> {
  const id = await installId();
  if (!id || !supabase) return;
  await supabase.rpc('extension_notification_clicked', { p_install_id: id, p_id: notificationId });
}

/** Signing out: this Chrome stops showing this account's notifications (call before signing out). */
export async function unregisterInstall(): Promise<void> {
  const id = await installId();
  if (!id || !supabase) return;
  const { error } = await supabase.rpc('unregister_extension_installation', { p_install_id: id });
  if (error) console.warn('[notify] unregister failed', error.code);
}

/** Asks the background to check now (after signing in, or from Settings). */
export function requestCheck(): void {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
  chrome.runtime.sendMessage({ type: 'trace:check-notifications' }).catch(() => {});
}
