/// <reference types="chrome" />
import { isUserCancel, type ActionResult } from './auth';
import { supabase } from './supabase';

/**
 * Where the backend's Gmail callback returns to. Must be listed in the gmail-oauth-start
 * function's GMAIL_APP_RETURN_URLS secret.
 */
export function gmailReturnUrl(): string {
  return chrome.identity.getRedirectURL('gmail');
}

export type GmailReturn =
  | { status: 'connected'; accountId: string }
  | { status: 'cancelled' }
  | { status: 'error'; reason: string };

/** Reads the status the backend's gmail-oauth-callback added to the return URL. */
export function parseGmailReturn(url: string): GmailReturn {
  const params = new URL(url).searchParams;
  const status = params.get('status');
  const account = params.get('account');
  if (status === 'connected' && account) return { status: 'connected', accountId: account };
  if (status === 'cancelled') return { status: 'cancelled' };
  return { status: 'error', reason: params.get('reason') ?? 'unknown' };
}

/** What to tell the user for each reason the callback can report. */
export function gmailErrorMessage(reason: string): string {
  switch (reason) {
    case 'scope_not_granted':
      return 'Trace needs permission to read Gmail. Tick the Gmail box on Google’s screen and try again.';
    case 'inbox_limit':
      return 'This Trace login already has its one Gmail account connected. Choose that account here, or disconnect it first.';
    case 'extension_one_inbox':
      return 'The extension reads one Gmail account. Add more Gmail accounts in the full dashboard.';
    case 'expired':
      return 'The Google page was open too long. Try again.';
    case 'no_refresh_token':
      return 'Google didn’t give Trace lasting access. Remove Trace in your Google account’s security settings, then try again.';
    default:
      return 'Gmail could not be connected. Try again.';
  }
}

/**
 * A fixed code for why Chrome's Google window failed, safe to count in analytics (Chrome's own
 * message is never sent). Messages are Chrome's launchWebAuthFlow errors.
 */
export function windowFailureReason(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/could not be loaded/i.test(message)) return 'window_page_not_loaded';
  if (/interaction required/i.test(message)) return 'window_interaction_required';
  if (/timed? ?out/i.test(message)) return 'window_timed_out';
  if (/redirect/i.test(message)) return 'window_redirect';
  if (/another|in progress|already/i.test(message)) return 'window_already_open';
  return 'window_other';
}

/** The callback's reason as a short code (letters, digits, underscores), for analytics. */
export function callbackReasonCode(reason: string): string {
  const code = reason.toLowerCase().replace(/[^a-z0-9_]+/g, '_').slice(0, 40);
  return `callback_${code || 'unknown'}`;
}

/**
 * Connects a Gmail account through the backend. Google tokens are exchanged and stored on the
 * backend; the extension only learns whether it worked.
 * `loginHint`: the address to connect (reconnecting). `chooseAccount`: adding another inbox.
 * On error, `reason` is a fixed code for analytics (never an address, URL or Chrome's text).
 */
export async function connectGmail(options: { loginHint?: string; chooseAccount?: boolean } = {}): Promise<
  ActionResult & { accountId?: string; reason?: string }
> {
  if (!supabase) return { status: 'error', message: 'Trace is not set up in this build.', reason: 'not_configured' };

  const { data, error } = await supabase.functions.invoke<{ url: string }>('gmail-oauth-start', {
    body: { returnUrl: gmailReturnUrl(), loginHint: options.loginHint, chooseAccount: options.chooseAccount === true },
  });
  if (error || !data?.url) {
    return { status: 'error', message: 'Could not start the Gmail connection. Try again.', reason: 'start_failed' };
  }

  let returned: string | undefined;
  try {
    returned = await chrome.identity.launchWebAuthFlow({ url: data.url, interactive: true });
  } catch (caught) {
    if (isUserCancel(caught)) return { status: 'cancelled' };
    console.error('[gmail] Google window failed:', caught instanceof Error ? caught.message : String(caught));
    return {
      status: 'error',
      message: 'The Gmail connection did not finish. Try again.',
      reason: windowFailureReason(caught),
    };
  }
  if (!returned) return { status: 'cancelled' };

  const result = parseGmailReturn(returned);
  if (result.status === 'cancelled') return result;
  if (result.status === 'error') {
    console.error('[gmail] connection failed', result.reason);
    return { status: 'error', message: gmailErrorMessage(result.reason), reason: callbackReasonCode(result.reason) };
  }

  // Start reading the new inbox now, the same call the app makes.
  const scan = await supabase.functions.invoke('scan-start', { body: { accountIds: [result.accountId] } });
  if (scan.error) console.error('[gmail] scan did not start', scan.error.name);
  return { status: 'done', accountId: result.accountId };
}

/**
 * Stops reading one inbox, the app's "Disconnect": the backend deletes the stored Google token
 * (revoking it unless another Trace login uses that Google account). keepData true: the inbox stays
 * listed as disconnected with what Trace found. false: its emails, evidence, payments and
 * subscriptions are deleted too (subscriptions also found in another inbox stay), in one database
 * transaction. Other inboxes are untouched.
 */
export async function disconnectGmail(accountId: string, keepData: boolean): Promise<ActionResult> {
  if (!supabase) return { status: 'error', message: 'Trace is not set up in this build.' };
  const { error } = await supabase.functions.invoke('gmail-account', {
    body: { action: 'disconnect', accountId, keepData },
  });
  if (error) {
    console.error('[gmail] disconnect failed', error.name);
    return { status: 'error', message: 'The inbox could not be disconnected. Try again.' };
  }
  return { status: 'done' };
}
