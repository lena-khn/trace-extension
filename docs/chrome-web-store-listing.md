# Chrome Web Store listing: Trace 0.5.1

Store item ID: **dafgildofhjpmkocmeoiofhdldnkdmpl** (publisher contact.tracesupport@gmail.com).
Package: `release/trace-extension-0.5.1.zip` (`npm run store`). Checks passed: Manifest V3, no `key`,
standard zip paths, `manifest.json` at the top, no source maps or preview pages, Web App address https.
Images: `release/store-assets/` (made by `src/preview/store.html` and `src/preview/promo.html` with
headless Chrome; frames with made-up accounts keep the SAMPLE DATA label).

How search works here (Chrome for Developers: "Creating a great listing page", "Discovery",
"Spam policy FAQ"): ranking uses the listing's words plus ratings, usage and image quality. The name
and the summary weigh most and the summary shows in search results. Keywords must read naturally: no
keyword more than 5 times, at most 5 brand names, name at most 75 characters.

## Package tab

Upload `release/trace-extension-0.5.1.zip` (replaces 0.5.0). It sets:
- **Name:** Trace — Subscription & Free Trial Tracker
- **Summary:** Finds every subscription and free trial in your Gmail. See monthly cost, upcoming
  renewals, trials ending soon and how to cancel. (129 of 132 characters)

## Store listing tab

**Description** (the summary is already shown above it, so it isn't repeated):

```
Trace reads the receipts, renewal notices and trial emails in your Gmail and turns them into one clear list of every subscription you pay for. No bank login, no typing.

WHAT TRACE DOES
• Finds subscriptions and recurring payments automatically from your billing emails.
• Shows your real monthly and yearly spend, counted only from charges your emails confirm. Uncertain matches are kept apart and never added.
• Lists every charge coming in the next 7 days, so a renewal never takes you by surprise.
• Tracks free trials: the day each one ends and the price it turns into.
• Flags price increases between one charge and the next.
• Helps you cancel: opens the provider's official cancellation page and confirms when their email arrives.
• Shows every amount in your own currency (60+ currencies), with the billed amount kept alongside.
• Open Full Dashboard: the Trace Web App at tracemoney.app, signed in to the same account.

PRIVATE BY DESIGN
• Read-only Gmail access. Trace can't send, delete or change your email.
• Your Google sign-in tokens stay on Trace's servers, never in your browser.
• No bank connection, no card numbers, no ads. Your data is never sold.

FREE AND PRO
The subscription tracker extension is free and tracks one Gmail inbox. Trace Pro, in the Web App, adds more inboxes, renewal and trial alerts, and your full savings history.

Works with the services you already pay for, like Netflix, Spotify, Adobe, ChatGPT and Amazon Prime.

Questions: support@tracemoney.app
```

- **Category:** Productivity → Tools
- **Language:** English (United States)

**Graphic assets** (all in `release/store-assets/`):

| Field | File | Size |
|---|---|---|
| Store icon | `store-icon-128.png` | 128×128 |
| Screenshot 1 | `screenshot-1-list.png` | 1280×800, no alpha |
| Screenshot 2 | `screenshot-2-trials.png` | 1280×800, no alpha |
| Screenshot 3 | `screenshot-3-popup.png` | 1280×800, no alpha |
| Screenshot 4 | `screenshot-4-cancel.png` | 1280×800, no alpha |
| Screenshot 5 | `screenshot-5-signin.png` | 1280×800, no alpha |
| Small promo tile | `promo-small-440x280.png` | 440×280, no alpha |
| Marquee promo tile | `promo-marquee-1400x560.png` | 1400×560, no alpha |

Global promo video: leave empty.

**Additional fields**
- **Official URL:** tracemoney.app. It appears only once contact.tracesupport@gmail.com is an owner
  of the tracemoney.app property in Google Search Console (the site already carries a verification
  tag). Skip it until then.
- **Homepage URL:** https://tracemoney.app
- **Support URL:** https://tracemoney.app/terms
- **Mature content:** off

## Privacy tab

**Single purpose:**
```
Trace shows the user's subscriptions, free trials and upcoming charges, as found in billing emails in the Gmail inbox they connect to their Trace account, and links to the Trace Web App for the full dashboard.
```

**Permission justifications**

| Permission | Justification |
|---|---|
| `identity` | Signs the user in to their Trace account with Google and connects read-only Gmail access, through chrome.identity.launchWebAuthFlow. |
| `storage` | Keeps the Trace sign-in session and the last loaded totals on this device so the popup and side panel open instantly. |
| `sidePanel` | Trace's main view (subscription list, totals, trials) opens in Chrome's side panel. |
| `notifications` | Shows renewal and trial-ending reminders the user turned on. |
| `alarms` | Checks for due reminders on a schedule while Chrome runs. No website access. |

**Remote code:** No, I am not using remote code. All code is in the package. Data comes from Trace's own API.

**Data usage** (tick these):
- Personally identifiable information: the email address of the Trace account.
- Authentication information: the Trace sign-in session, stored on the device. Google tokens stay on Trace's servers.
- Personal communications: billing emails are read on Trace's servers to find subscriptions.
- Financial and payment information: subscription prices and charges taken from those emails.

Then tick all three certifications: data isn't sold to third parties; it isn't used or transferred
for purposes unrelated to the single purpose; it isn't used to determine creditworthiness or for lending.

**Privacy policy URL:** https://tracemoney.app/privacy

## Distribution tab

- **Payments:** Free of charge (Pro is sold in the Web App, not through the store).
- **Visibility:** Public.
- **Regions:** All regions.

Note: until Google verifies Trace's OAuth app, Google shows an "unverified app" screen at sign-in and
caps new Google accounts at 100 lifetime users. A public listing can reach that cap.

## Test instructions tab

```
1. Install, then click the Trace icon and "Open Trace" to open the side panel.
2. Click "Continue with Google" and sign in with any Google account that has Gmail. One Google window asks for sign-in and read-only Gmail access together. Google may show "Google hasn't verified this app" while our OAuth verification is in progress: choose Advanced, then Go to Trace.
3. The first scan of the inbox takes a few minutes. Subscriptions appear as Trace confirms them from billing emails; an inbox without billing emails shows an empty state.
4. "Open Full Dashboard" opens https://tracemoney.app signed in to the same account.
No test account or password is needed. Trace has read-only Gmail access and can't send, delete or change email.
```

## Before "Submit for review": the store ID in sign-in

The store ID differs from the development ID (`bdmdbdgnidbjhfleaiaaihdbpgjhpedn`). Sign-in from the
store build needs it registered (keep every existing entry):
1. Supabase secret `GMAIL_APP_RETURN_URLS`: add `https://dafgildofhjpmkocmeoiofhdldnkdmpl.chromiumapp.org/gmail`.
2. Supabase → Auth → URL Configuration → Redirect URLs: add `https://dafgildofhjpmkocmeoiofhdldnkdmpl.chromiumapp.org/**`.
3. Google Cloud → Google Auth Platform → Clients → Trace Gmail Connector → Authorized redirect URIs:
   add `https://dafgildofhjpmkocmeoiofhdldnkdmpl.chromiumapp.org/google`.
4. Vercel → trace-web-9ase → `VITE_TRACE_EXTENSION_ID` = `dafgildofhjpmkocmeoiofhdldnkdmpl`, then
   redeploy ("Continue as" on the Web App's sign-in page).
