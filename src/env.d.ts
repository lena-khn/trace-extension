// The build settings the extension reads (from .env, see .env.example). Declared here rather than
// through vite/client so its "*.svg" module type stays out of the project.
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_TRACE_APP_URL?: string;
  /** Web App only: the Trace extension's ID, for "Continue as" (the Web App's src/extension.ts). */
  readonly VITE_TRACE_EXTENSION_ID?: string;
  /** Trace's Web Push public key (VAPID), the same as the notify function's WEB_PUSH_PUBLIC_KEY. */
  readonly VITE_WEB_PUSH_PUBLIC_KEY?: string;
  /** Trace's Gmail Connector OAuth client ID, for one-window "Continue with Google". Public. */
  readonly VITE_GOOGLE_CLIENT_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

// Vite bundles the stylesheet; this tells TypeScript the import is intended.
declare module '*.css';
