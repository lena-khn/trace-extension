/** Public settings, baked in at build time from .env (see .env.example). */
export const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
export const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

/** The production Trace Web App, opened by "Open Full Dashboard". */
export const PRODUCTION_APP_URL = 'https://tracemoney.app';

/**
 * Where "Open Full Dashboard" goes. VITE_TRACE_APP_URL overrides it (for example
 * http://localhost:8082 while developing the Web App); unset, it is the production Web App.
 */
export const traceAppUrl = (import.meta.env.VITE_TRACE_APP_URL ?? '').trim() || PRODUCTION_APP_URL;

/** Web Push public key (VAPID). Empty: no push; reminders come from the 15-minute check only. */
export const webPushPublicKey = (import.meta.env.VITE_WEB_PUSH_PUBLIC_KEY ?? '').trim();

export const isConfigured = supabaseUrl !== '' && supabaseAnonKey !== '';
