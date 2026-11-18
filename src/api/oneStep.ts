/// <reference types="chrome" />
import { withTimeout } from '../lib/timeout';
import { supabaseAnonKey, supabaseUrl } from '../lib/config';
import type { ActionResult } from './auth';
import { supabase } from './supabase';

/**
 * "Continue with Google" in one Google window: signs in to Trace AND connects that Gmail account
 * (read-only), like the Android app and the Web App. Free keeps that one inbox; more are added in the
 * Web App on Pro.
 *
 * Chrome's sign-in window opens Google's page for Trace's Gmail Connector client, which returns a
 * one-time code to this extension's own address (…chromiumapp.org/google). The backend's
 * google-signin function exchanges it: Google's ID token comes back (to sign in to Supabase) with a
 * single-use handle; Google's access and refresh tokens stay on the backend. gmail-account
 * { action: 'link_signin' } then connects the inbox and the scan starts.
 */
export const SIGN_IN_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/gmail.readonly',
].join(' ');

export function oneStepRedirectUrl(): string {
  return chrome.identity.getRedirectURL('google');
}

/** Google's authorization address for this sign-in (pure, tested). */
export function googleAuthUrl(clientId: string, redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SIGN_IN_SCOPES,
    access_type: 'offline',
    include_granted_scopes: 'true',
    prompt: 'select_account',
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

/** The code Google returned, 'cancelled' when the person said no, or 'failed' (pure, tested). */
export function parseGoogleReturn(url: string, state: string): { code: string } | 'cancelled' | 'failed' {
  const params = new URL(url).searchParams;
  if (params.get('state') !== state) return 'failed';
  if (params.get('error') === 'access_denied') return 'cancelled';
  const code = params.get('code');
  return code ? { code } : 'failed';
}

function randomState(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const FAILED = 'Could not sign in with Google. Try again.';
/** Each backend step after Google's window (code exchange, sign-in, Gmail link) gets this long. */
export const STEP_TIMEOUT_MS = 20_000;

export async function continueWithGoogle(clientId: string): Promise<ActionResult> {
  if (!supabase) return { status: 'error', message: 'Trace is not set up in this build.' };
  const redirectUri = oneStepRedirectUrl();
  const state = randomState();

  let returned: string | undefined;
  try {
    returned = await chrome.identity.launchWebAuthFlow({
      url: googleAuthUrl(clientId, redirectUri, state),
      interactive: true,
    });
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : String(caught);
    if (/did not approve|user cancel|closed/i.test(message)) return { status: 'cancelled' };
    console.error('[auth] Google window failed:', message);
    return { status: 'error', message: FAILED };
  }
  if (!returned) return { status: 'cancelled' };
  const got = parseGoogleReturn(returned, state);
  if (got === 'cancelled') return { status: 'cancelled' };
  if (got === 'failed') return { status: 'error', message: FAILED };

  let start: { idToken?: string; handle?: string | null; error?: string };
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), STEP_TIMEOUT_MS);
  try {
    const response = await fetch(`${supabaseUrl}/functions/v1/google-signin`, {
      signal: abort.signal,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${supabaseAnonKey}`,
      },
      body: JSON.stringify({ code: got.code, redirectUri }),
    });
    start = (await response.json()) as typeof start;
  } catch (caught) {
    const timedOut = caught instanceof Error && caught.name === 'AbortError';
    return { status: 'error', message: FAILED, reason: timedOut ? 'exchange_timeout' : 'exchange_network' };
  } finally {
    clearTimeout(timer);
  }
  if (!start.idToken) {
    console.error('[auth] google sign-in failed', start.error ?? 'unknown');
    return { status: 'error', message: FAILED, reason: `exchange_${typeof start.error === 'string' ? start.error : 'unknown'}` };
  }

  const client = supabase;
  const signedIn = await withTimeout(
    client.auth.signInWithIdToken({ provider: 'google', token: start.idToken }),
    STEP_TIMEOUT_MS,
    'id_token',
  ).catch(() => null);
  if (!signedIn || signedIn.error) {
    const code = signedIn?.error ? (signedIn.error.code ?? String(signedIn.error.status ?? 'unknown')) : 'timeout';
    console.error('[auth] sign-in with Google ID token failed', code);
    return { status: 'error', message: FAILED, reason: `id_token_${code}` };
  }
  if (!start.handle) return { status: 'done' };

  // Signed in from here on: a Gmail link that fails or is slow never undoes that.
  const linked = await withTimeout(
    client.functions.invoke('gmail-account', { body: { action: 'link_signin', handle: start.handle } }),
    STEP_TIMEOUT_MS,
    'link_signin',
  ).catch(() => ({ data: { status: 'link_timeout' } }));
  const result = (linked.data ?? {}) as { status?: string; accountId?: string; reason?: string };
  if (result.status === 'connected' && result.accountId) {
    // The scan starts in the background: signing in never waits for it.
    void client.functions
      .invoke('scan-start', { body: { accountIds: [result.accountId] } })
      .then((scan) => scan.error && console.error('[gmail] scan did not start', scan.error.name));
  } else {
    // Signed in either way; the panel offers Connect Gmail when nothing was linked.
    console.error('[auth] Gmail not linked at sign-in', result.reason ?? result.status ?? 'unknown');
  }
  return { status: 'done' };
}
