/// <reference types="chrome" />
import { MISSING_FUNCTION, supabase } from './supabase';

// Product events the backend can't see on its own (installs, opens, clicks, errors), sent to Trace's
// own database (log_analytics_event, 20261115100000). No third-party analytics. Never an address,
// email text or token: only the event name, short codes and Trace ids. Fire and forget: a failed
// event never affects what the user is doing.

export type ExtensionEvent =
  | 'extension_installed'
  | 'extension_updated'
  | 'extension_activated'
  | 'extension_opened'
  | 'extension_error'
  | 'extension_gmail_connected'
  | 'cancellation_clicked'
  | 'review_clicked'
  /** A provider's cancel or help page (or a search) was opened. Never a cancellation by itself. */
  | 'cancellation_page_opened'
  /** The Pro lock popup (migration 20261116150000): shown, dismissed, Upgrade clicked. */
  | 'pro_prompt_shown'
  | 'pro_prompt_dismissed'
  | 'pro_upgrade_clicked'
  /** Load timings once per open, and load failures (migration 20261118150000). */
  | 'dashboard_loaded'
  | 'dashboard_error';

export type EventMetadata = Partial<{
  reason: string;
  previous_version: string;
  surface: string;
  route_kind: string;
  error_code: string;
  step: string;
  inboxes: number;
  subscription_id: string;
  account_id: string;
  /** A Pro feature key and the popup kind ('lock'): short codes only. */
  feature: string;
  kind: string;
  /** Load timings in milliseconds since the page opened (-1: that step didn't happen). */
  ms_session: number;
  ms_cached: number;
  ms_fresh: number;
  ms_load: number;
  failed_count: number;
  /** A short random id tying a load's console lines to its event. */
  request_id: string;
}>;

const INSTALL_KEY = 'trace.installId';

function version(): string | null {
  return typeof chrome !== 'undefined' && chrome.runtime?.getManifest ? chrome.runtime.getManifest().version : null;
}

/** A random id made once per install (not tied to a person), so installs before sign-in count. */
export async function installId(): Promise<string | null> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return null;
  const stored = (await chrome.storage.local.get(INSTALL_KEY))[INSTALL_KEY];
  if (typeof stored === 'string' && stored) return stored;
  const id = crypto.randomUUID();
  await chrome.storage.local.set({ [INSTALL_KEY]: id });
  return id;
}

/**
 * Error codes are short identifiers, never a message that could carry user data: only the part
 * before the first colon ("subscriptions: …" → "subscriptions"), and nothing that holds an address.
 */
export function errorCode(value: string): string {
  const head = (value.split(':')[0] ?? '').trim();
  if (!head || head.includes('@')) return 'unknown';
  return head.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || 'unknown';
}

export async function track(name: ExtensionEvent, metadata: EventMetadata = {}): Promise<void> {
  if (!supabase) return;
  try {
    const { error } = await supabase.rpc('log_analytics_event', {
      p_id: crypto.randomUUID(),
      p_name: name,
      p_platform: 'extension',
      p_app_version: version(),
      p_install_id: await installId(),
      p_occurred_at: new Date().toISOString(),
      p_metadata: metadata,
    });
    // Before the backend has analytics (or signed out for a signed-in-only event): nothing to do.
    if (error && error.code !== MISSING_FUNCTION && error.code !== '42501') console.warn('[analytics]', error.code);
  } catch {
    // Offline or the backend is unreachable: the event is dropped, nothing else changes.
  }
}

/** For click handlers: sends without waiting. */
export function trackLater(name: ExtensionEvent, metadata: EventMetadata = {}): void {
  void track(name, metadata);
}
