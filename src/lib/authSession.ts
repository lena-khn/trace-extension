/**
 * How the popup and side panel read Trace's own sign-in (the Supabase session in chrome.storage.local).
 * Pure, tested in tests/authSession.test.ts. The same rules as the Web App (trace-web src/authSession.ts).
 */

export type SessionOutcome = 'signed-in' | 'signed-out' | 'unreachable';

type SessionCheck = {
  data: { session: unknown | null };
  error?: { name?: string; status?: number } | null;
};

/**
 * supabase-js answers getSession() with no session AND an error when renewing an expired session
 * failed on the network (AuthRetryableFetchError): the session is still saved and is renewed once the
 * network is back. That is "unreachable", never "signed out".
 */
export function sessionOutcome(check: SessionCheck): SessionOutcome {
  if (check.data.session) return 'signed-in';
  return isNetworkError(check.error) ? 'unreachable' : 'signed-out';
}

export function isNetworkError(error: { name?: string; status?: number } | null | undefined): boolean {
  if (!error) return false;
  if (error.name === 'AuthRetryableFetchError') return true;
  const status = error.status ?? -1;
  return status === 0 || status === 408 || status === 429 || status >= 500;
}

/** After a check that couldn't reach Trace, the next tries wait this long (then 30 s apart). */
export const SESSION_RETRY_MS = [2_000, 5_000, 10_000, 20_000, 30_000];

export function sessionRetryDelay(attempt: number): number {
  return SESSION_RETRY_MS[Math.min(attempt, SESSION_RETRY_MS.length - 1)] ?? 30_000;
}

/** A reason code safe to log: a-z, 0-9 and _ only, 40 characters at most; anything else is 'other'. */
export function reasonCode(value: unknown): string {
  if (typeof value !== 'string') return 'unknown';
  const code = value.trim().toLowerCase().replace(/[\s-]+/g, '_');
  return /^[a-z0-9_]{1,40}$/.test(code) ? code : 'other';
}
