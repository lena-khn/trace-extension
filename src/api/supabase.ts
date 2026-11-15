/// <reference types="chrome" />
import { createClient, type SupportedStorage } from '@supabase/supabase-js';
import { isConfigured, supabaseAnonKey, supabaseUrl } from '../lib/config';

/**
 * The Trace session lives in chrome.storage.local, which the popup and side panel share.
 * It holds Trace's own session only: Google refresh tokens stay on the backend.
 */
const chromeStorage: SupportedStorage = {
  async getItem(key) {
    const items = await chrome.storage.local.get(key);
    const value = items[key];
    return typeof value === 'string' ? value : null;
  },
  async setItem(key, value) {
    await chrome.storage.local.set({ [key]: value });
  },
  async removeItem(key) {
    await chrome.storage.local.remove(key);
  },
};

function hasChromeStorage(): boolean {
  return typeof chrome !== 'undefined' && !!chrome.storage?.local;
}

export const supabase =
  isConfigured && hasChromeStorage()
    ? createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          flowType: 'pkce',
          storage: chromeStorage,
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
        },
      })
    : null;

/** Postgres "function does not exist": the backend is older than this call. */
export const MISSING_FUNCTION = 'PGRST202';
