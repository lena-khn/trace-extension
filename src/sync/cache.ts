/// <reference types="chrome" />
import type { TraceUser } from '../types';
import { supabaseUrl } from '../lib/config';
import type { Loaded } from './view';

// The last dashboard this Chrome loaded for the signed-in user, kept in chrome.storage.local (where
// the Trace session already lives) so the popup and side panel show it at once instead of
// "Loading…" while the fresh numbers are fetched. It is only ever a copy of what the backend sent
// to this user: shown as "syncing" until the refresh lands, replaced by it, removed on sign-out,
// and never shown to a different account (the key holds the user id).

const PREFIX = 'trace.dashboard.';
/** Older than this, a copy is not shown: better a short wait than week-old numbers. */
export const CACHE_MAX_AGE_MS = 7 * 24 * 3_600_000;
const REGION_KEY = 'trace.regionApplied';

export const cacheKey = (userId: string) => `${PREFIX}${userId}`;

/** A stored copy that is safe to show: the right shape, and recent enough. */
export function usableCache(value: unknown, now = Date.now()): Loaded | null {
  const v = value as Partial<Loaded> | null;
  if (!v || typeof v !== 'object' || typeof v.at !== 'string') return null;
  if (!Array.isArray(v.accounts) || !Array.isArray(v.subscriptions)) return null;
  const age = now - Date.parse(v.at);
  if (!Number.isFinite(age) || age < 0 || age > CACHE_MAX_AGE_MS) return null;
  return v as Loaded;
}

function store(): chrome.storage.LocalStorageArea | null {
  return typeof chrome !== 'undefined' && chrome.storage?.local ? chrome.storage.local : null;
}

export async function readCache(userId: string): Promise<Loaded | null> {
  const s = store();
  if (!s) return null;
  try {
    const key = cacheKey(userId);
    return usableCache((await s.get(key))[key]);
  } catch {
    return null;
  }
}

/** Saved after a load of every inbox (a filtered view is never the copy shown at start). */
export async function writeCache(userId: string, data: Loaded): Promise<void> {
  const s = store();
  if (!s) return;
  try {
    await s.set({ [cacheKey(userId)]: data });
  } catch {
    // Storage full or unavailable: the next open simply loads as before.
  }
}

/** Sign-out: no copy of anyone's dashboard stays in this Chrome. */
export async function clearCache(): Promise<void> {
  const s = store();
  if (!s) return;
  try {
    const all = await s.get(null);
    const keys = Object.keys(all).filter((k) => k.startsWith(PREFIX) || k === REGION_KEY);
    if (keys.length) await s.remove(keys);
  } catch {
    // Nothing to clear.
  }
}

/**
 * Who this Chrome was signed in as, read straight from the saved session (supabase-js's
 * sb-<project>-auth-token) without waiting for supabase-js, which may first renew an expired token
 * over the network. Only used to show that account's saved copy at once; the real session check
 * still decides signed in or out.
 */
export async function savedSessionUser(): Promise<{ id: string; user: TraceUser } | null> {
  const s = store();
  if (!s) return null;
  try {
    const key = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
    const raw = (await s.get(key))[key];
    if (typeof raw !== 'string') return null;
    const saved = JSON.parse(raw) as {
      refresh_token?: unknown;
      user?: { id?: unknown; email?: unknown; user_metadata?: { full_name?: unknown; name?: unknown } };
    };
    const u = saved?.user;
    if (typeof saved?.refresh_token !== 'string' || typeof u?.id !== 'string') return null;
    const meta = u.user_metadata ?? {};
    const name =
      typeof meta.full_name === 'string' ? meta.full_name : typeof meta.name === 'string' ? meta.name : null;
    return {
      id: u.id,
      user: { email: typeof u.email === 'string' ? u.email : '', name: name?.split(' ')[0] ?? null },
    };
  } catch {
    return null;
  }
}

/** Whether the region's currency was already offered to this user from this Chrome (one request saved per open). */
export async function regionApplied(userId: string): Promise<boolean> {
  const s = store();
  if (!s) return false;
  try {
    return (await s.get(REGION_KEY))[REGION_KEY] === userId;
  } catch {
    return false;
  }
}

export async function markRegionApplied(userId: string): Promise<void> {
  try {
    await store()?.set({ [REGION_KEY]: userId });
  } catch {
    // Asked again next time.
  }
}
