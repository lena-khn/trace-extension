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

/**
 * Trace's Gmail Connector OAuth client ID (public). Set: "Continue with Google" is one Google window
 * that also connects that Gmail (api/oneStep.ts). Empty: the two-step sign-in. Needs
 * https://<extension id>.chromiumapp.org/google in that client's Authorized redirect URIs.
 */
export const googleClientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '').trim() || null;

export const isConfigured = supabaseUrl !== '' && supabaseAnonKey !== '';
