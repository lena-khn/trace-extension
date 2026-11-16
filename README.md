# Trace Chrome Extension

Trace for Chrome (Manifest V3, TypeScript, React, Vite). It's a standalone project with its own
repository. It uses the **existing Trace Supabase backend**: the same Auth, database, Edge Functions,
Gmail scanning and plans as the Trace Web App (`https://tracemoney.app`) and the phone app. One Trace
login works everywhere.

## Features

- **Sign in with Google** to Trace (Supabase Auth, PKCE through `chrome.identity.launchWebAuthFlow`).
- **One Gmail account** in the extension. It connects through the backend's `gmail-oauth-start` /
  `gmail-oauth-callback`, and the backend chooses the inbox (`get_extension_inbox`). If the user has more inboxes, they're managed in the Web App.
- **Active subscriptions**: the verified monthly total, the list, free trials, charges in the next
  7 days, and price increases, all read from the backend under row-level security.
- **Smart alerts**: Chrome notifications from the backend's pending-notification feed (a 15-minute
  alarm), plus Web Push when `VITE_WEB_PUSH_PUBLIC_KEY` is set. Renewal, trial and price alerts are
  **Paid** features on the server. Gmail-connection alerts reach everyone. Settings are under
  **Notifications**.
- **Open Full Dashboard** (side panel bar and popup) opens `https://tracemoney.app/#/overview`.
- **Continue as** on the Web App's sign-in page: the build writes `externally_connectable` for the
  Web App's address (`VITE_TRACE_APP_URL`, else `https://tracemoney.app`) into `dist/manifest.json`.
  Only that site can ask which Trace account is signed in here, and request a single-use sign-in
  code from the backend's `web-handoff` function. No session or token is copied.
- Cancel opens the provider's verified cancellation page in a normal tab. Review records
  "I've cancelled it".
- Owner-only analytics page (`admin/index.html`), shown only to accounts in `analytics_admins`.

Gmail tokens never reach the extension. It stores only the Trace session (`chrome.storage.local`).

## Setup

Requirements: Node 22+, npm, and Chrome 121+.

```bash
npm ci
cp .env.example .env      # fill in the public values
npm run build             # → dist/
```

Load it: `chrome://extensions` → Developer mode → **Load unpacked** → pick `dist/`.

| Command | What it does |
| --- | --- |
| `npm run build` | Production build into `dist/` |
| `npm run dev` | Rebuilds `dist/` on every save |
| `npm run design` | Design preview with labelled SAMPLE DATA at http://localhost:5180/preview/ (dev only, never built) |
| `npm run typecheck` / `npm test` | TypeScript / Vitest |
| `npm run check` | typecheck + test + build |
| `npm run store` | Chrome Web Store zip in `release/` (manifest `key` removed) |

### Environment variables (`.env`, git-ignored)

| Name | Value | Secret? |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Supabase Project URL | No |
| `VITE_SUPABASE_ANON_KEY` | Supabase publishable / anon key | No |
| `VITE_WEB_PUSH_PUBLIC_KEY` | VAPID **public** key (same as the backend's `WEB_PUSH_PUBLIC_KEY`) | No |
| `VITE_TRACE_APP_URL` | Optional. Overrides the dashboard address and the site allowed to message the extension (e.g. `http://localhost:8082`). Unset = `https://tracemoney.app` | No |
| `VITE_GOOGLE_CLIENT_ID` | Trace's Gmail Connector OAuth client ID: **Continue with Google** in one window signs in and connects that Gmail (needs `https://<extension id>.chromiumapp.org/google` in the client's Authorized redirect URIs). Empty = two-step sign-in | No |

Everything here is built into the extension that users download. Never put the `service_role` key,
the Web Push private key, a Google client secret or tokens here.

## Manifest V3 and permissions

| Permission | Why |
| --- | --- |
| `storage` | Trace session, cached dashboard, settings |
| `sidePanel` | The main view |
| `identity` | Google sign-in and Gmail connect (`launchWebAuthFlow`) |
| `notifications`, `alarms` | Smart alerts and the 15-minute check |
| `scripting` | Cancellation help on a provider's page. It only works on sites the user grants through the optional `https://*/*` host permission, which is asked for when needed and never at install |

## Extension ID and OAuth redirects

`public/manifest.json` has a public `key`, so the unpacked build always gets the ID
`bdmdbdgnidbjhfleaiaaihdbpgjhpedn`. Its private half (`keys/*.pem`) is git-ignored and must stay out
of the repository. The backend allows these addresses:

- Supabase Redirect URLs: `https://bdmdbdgnidbjhfleaiaaihdbpgjhpedn.chromiumapp.org/**`
- `GMAIL_APP_RETURN_URLS`: `https://bdmdbdgnidbjhfleaiaaihdbpgjhpedn.chromiumapp.org/gmail`

## Publishing to the Chrome Web Store

1. `npm run check`, then `npm run store` → `release/trace-extension-<version>.zip` (no `key`).
2. Chrome Web Store Developer Dashboard → **New item** → upload the zip. Fill in the listing,
   privacy practices (single purpose, data use: Gmail billing emails are read by the Trace backend,
   Limited Use), the privacy policy URL, and a justification for each permission above.
3. The store assigns a **new extension ID**. Before publishing:
   - add `https://<store-id>.chromiumapp.org/**` to Supabase Redirect URLs, and
     `https://<store-id>.chromiumapp.org/gmail` to `GMAIL_APP_RETURN_URLS` (keep existing entries);
   - optionally copy the store item's public key into `public/manifest.json` `key`, so local
     builds use the store ID.
4. Public Gmail access (restricted scope) needs Google OAuth app verification and a CASA security
   assessment before people outside the test-user list can connect Gmail.
5. For each update, bump `version` in `public/manifest.json` and `package.json`, run `npm run store`,
   and upload the new zip.

## Layout

| Path | What it is |
| --- | --- |
| `public/manifest.json` | Manifest V3 |
| `src/popup/`, `src/sidepanel/`, `src/admin/` | Popup, side panel (main view), owner analytics |
| `src/background/` | Service worker (`dist/background.js`): alarms, notifications, Web Push |
| `src/api/` | Supabase client, sign-in, Gmail, data, notifications, push |
| `src/sync/` | Session and data → what the screen shows |
| `src/cancel/` | Cancellation contract, decisions, runner |
| `src/components/`, `src/styles/` | Trace design system (`tokens.css`, `app.css`, `ui.tsx`) |
| `src/appLib/` | Pure helpers copied from the Trace phone app (categories, currencies, region) |
| `src/preview/` | Dev-only design preview (sample data) |
| `scripts/store-package.mjs` | Store packaging |
| `tests/` | Vitest |
