# Chrome Web Store listing: Trace 0.5.0

Package: `release/trace-extension-0.5.0.zip` (`npm run store` with `VITE_TRACE_APP_URL=https://tracemoney.app`).
The package checks have passed: Manifest V3, no `key`, no source maps, no preview pages, Web App address https only.

## Store listing tab

- **Name:** Trace
- **Summary (132 characters max):** See what your subscriptions cost, what renews this week, and cancel the ones you no longer use.
- **Category:** Productivity → Tools (or "Workflow & planning")
- **Language:** English
- **Description:**

  > Trace finds the subscriptions in your Gmail and shows them in one place: what each costs, when it
  > renews, and which free trials are about to start charging.
  >
  > • A monthly total built only from subscriptions confirmed by your billing emails. Uncertain matches are kept apart and never added to the total.
  > • Upcoming renewals and trials ending soon.
  > • Alerts before a renewal or a trial charge (Trace Paid).
  > • Open Full Dashboard: the Trace Web App at tracemoney.app, signed in as the same account.
  >
  > Trace asks Google for read-only Gmail access. It reads billing emails to find subscriptions. It cannot send, delete or change your email.
  > The extension shows one Gmail inbox. The Web App's Paid plan supports more.

- **Icon:** `public/icons/icon128.png` (128×128).
- **Screenshots (1280×800):** `release/screenshots/trace-list.jpg`, `trace-cancel.jpg`, `trace-signin.jpg`
  (JPEG, no transparency). Made from `src/preview/store.html?shot=list|cancel|signin` on the design server
  with headless Chrome (`--window-size=1280,800 --force-prefers-reduced-motion`). Made-up accounts carry
  the SAMPLE DATA label, which stays visible.
- **Small promo tile (440×280):** optional.

## Privacy practices tab

**Single purpose:** Shows the user's subscriptions and upcoming charges, as found in billing emails in
the one Gmail inbox they connect to their Trace account, and links to the Trace Web App.

**Permission justifications**

| Permission | Why |
|---|---|
| `identity` | Google sign-in to the user's Trace account and the Gmail read-only connection, through `chrome.identity.launchWebAuthFlow`. |
| `storage` | Keeps the Trace sign-in session and the last loaded totals on this device so the popup opens instantly. |
| `sidePanel` | Trace's main view (subscription list, totals) opens in Chrome's side panel. |
| `notifications` | Renewal and trial-ending reminders the user turned on. |
| `alarms` | Checks for due reminders on a schedule while the browser runs. No website access. |
| Remote code | None. All code is in the package. Data comes from Trace's own API (Supabase). |
| Host permissions | None. |

**Data usage disclosures:** tick these:
- Personally identifiable information: the user's email address (the account's login).
- Authentication information: the Trace sign-in session, stored locally. Google tokens are kept on Trace's server, never in the extension.
- Personal communications: billing emails are read on Trace's server to find subscriptions.
- Financial and payment information: subscription prices and charge amounts taken from those emails.

Then tick all three certifications: no selling of data, use only for the single purpose, and no use for creditworthiness or lending.

**Privacy policy URL:** `https://tracemoney.app/privacy` (live since 2026-11-17).

**Homepage URL:** `https://tracemoney.app` · **Support URL:** `mailto:support@tracemoney.app` or `https://tracemoney.app/terms#contact`

## After the first upload (the item gets a new ID)

The store assigns its own extension ID, which is not the development ID `bdmdbdgnidbjhfleaiaaihdbpgjhpedn`. Once you have it:
1. Vercel → trace-web → `VITE_TRACE_EXTENSION_ID` = the store ID, then redeploy. Without this, "Continue as" stays hidden.
2. Supabase secret `GMAIL_APP_RETURN_URLS`: add `https://<store-id>.chromiumapp.org/gmail`. This sets the whole list, so keep the existing entries. Without it, connecting Gmail from the store extension fails.
3. Supabase → Auth → URL Configuration → Redirect URLs: add `https://<store-id>.chromiumapp.org/**` unless a wildcard entry already covers every ID. The current entry may name only the development ID.
4. Copy the store item's public key into `public/manifest.json` `key`, so local builds keep the same ID.
