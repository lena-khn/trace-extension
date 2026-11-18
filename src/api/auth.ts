/// <reference types="chrome" />
import { googleClientId } from '../lib/config';
import { continueWithGoogle } from './oneStep';
import { supabase } from './supabase';

/** reason: a short code for the diagnosis log (never a token or a message). */
export type ActionResult =
  | { status: 'done' }
  | { status: 'cancelled' }
  | { status: 'error'; message: string; reason?: string };

/** Where Google sign-in returns to. Must be in Supabase → Auth → URL Configuration → Redirect URLs. */
export function authRedirectUrl(): string {
  return chrome.identity.getRedirectURL('auth');
}

/** The PKCE code from Supabase's redirect, or the error it reported. */
export function parseAuthRedirect(url: string): { code: string } | { error: string } {
  const parsed = new URL(url);
  // Supabase puts errors in the query or, for some providers, in the fragment.
  const params = new URLSearchParams(parsed.search);
  new URLSearchParams(parsed.hash.replace(/^#/, '')).forEach((v, k) => params.set(k, v));
  const code = params.get('code');
  if (code) return { code };
  return { error: params.get('error_description') ?? params.get('error') ?? 'no_code' };
}

/** chrome.identity reports a closed window as an error; that is the user cancelling, not a failure. */
export function isUserCancel(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /did not approve|user cancel|closed/i.test(message);
}

/** Signs in to Trace with Google, the same account system as the app. */
export async function signInWithGoogle(): Promise<ActionResult> {
  if (!supabase) return { status: 'error', message: 'Trace is not set up in this build.' };
  // One Google window: sign in and connect the Gmail account signed in with.
  if (googleClientId) return continueWithGoogle(googleClientId);

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: authRedirectUrl(), skipBrowserRedirect: true },
  });
  if (error || !data.url) {
    return { status: 'error', message: 'Could not start Google sign-in. Try again.' };
  }

  let returned: string | undefined;
  try {
    returned = await chrome.identity.launchWebAuthFlow({ url: data.url, interactive: true });
  } catch (caught) {
    if (isUserCancel(caught)) return { status: 'cancelled' };
    // Chrome's reason (e.g. "Authorization page could not be loaded"); it holds no tokens.
    console.error('[auth] sign-in window failed:', caught instanceof Error ? caught.message : String(caught));
    return { status: 'error', message: 'Google sign-in did not finish. Try again.' };
  }
  if (!returned) return { status: 'cancelled' };

  const result = parseAuthRedirect(returned);
  if ('error' in result) {
    // Reasons only: never log codes or URLs that carry them.
    console.error('[auth] sign-in failed', result.error);
    return { status: 'error', message: 'Google sign-in failed. Try again.' };
  }

  const exchange = await supabase.auth.exchangeCodeForSession(result.code);
  if (exchange.error) {
    console.error('[auth] code exchange failed', exchange.error.status);
    return { status: 'error', message: 'Could not finish signing in. Try again.' };
  }
  return { status: 'done' };
}

/** Signs out of the extension only. The app and Gmail connections are not touched. */
export async function signOut(): Promise<void> {
  await supabase?.auth.signOut({ scope: 'local' });
}
