// Dev-only design preview of the command center with made-up numbers (SAMPLE DATA). Not in the
// build (vite.config.ts inputs; tests/design.test.ts checks it).
import { mount } from '../components/mount';
import '../admin/admin.css';
import { Admin, type AdminApi } from '../admin/Admin';
import { daysBetween, presetRange, type DailyRow, type Evaluation } from '../api/admin';

const range = presetRange('30d');
const days = daysBetween(range.from, range.to);
const wave = (i: number, base: number) => Math.max(0, Math.round(base + base * 0.6 * Math.sin(i / 3)));
const daily: DailyRow[] = days.flatMap((day, i) => [
  { day, name: 'user_registered', events: i % 5 === 0 ? 1 : 0, users: i % 5 === 0 ? 1 : 0 },
  { day, name: 'email_scan_completed', events: wave(i, 40), users: 4 },
  { day, name: 'gmail_account_connected', events: i % 4 === 0 ? 1 : 0, users: 1 },
  { day, name: 'subscription_detected', events: wave(i, 3), users: 2 },
  { day, name: 'extension_opened', events: wave(i, 6), users: wave(i, 2) },
]);

let imported: Evaluation[] = [];

const sample: AdminApi = {
  session: async () => ({ email: 'sample@example.com' }),
  isAdmin: async () => true,
  fetchOverview: async () => ({
    users_total: 7, users_new: 2, active_users: 4, signed_in_users: 3, extension_installs: 0, extension_active_users: 2,
    extension_activations: 1, extension_gmail_connected: 0, extension_errors: 1, gmail_connected: 3, gmail_disconnected: 0,
    gmail_access_lost: 1, gmail_inboxes_connected_now: 8, scans_started: 300, scans_completed: 296, scans_failed: 2,
    emails_processed: 18234, subscriptions_detected: 40, subscriptions_verified: 9, subscriptions_added: 1,
    subscriptions_corrected: 0, cancel_clicks: 3, review_clicks: 0, cancellations_started: 5, cancellations_confirmed: 0,
    cancellations_failed: 1, trials_started: 12, trials_converted: 2, paid_started: 0, paid_cancelled: 0, paid_now: 0,
    test_access_now: 7, tracked_since: new Date().toISOString(),
  }),
  fetchDaily: async () => daily,
  fetchActive: async () => days.map((day, i) => ({ day, dau: wave(i, 2), wau: 4, mau: 5 })),
  fetchHealth: async () => ({ versions: [{ version: '0.2.0', installs: 2 }], errors: [{ code: 'load', count: 1, last_at: new Date().toISOString() }], scan_failures: [{ code: 'quota_wait', count: 2 }] }),
  fetchRecent: async () => [
    { id: '1', name: 'email_scan_completed', platform: 'backend', app_version: null, occurred_at: new Date().toISOString(), user_ref: 'abc123', user_email: 's***@example.com', install_ref: null, metadata: { kind: 'incremental', messages_scanned: 1500, seconds: 48 } },
    { id: '2', name: 'extension_opened', platform: 'extension', app_version: '0.2.0', occurred_at: new Date().toISOString(), user_ref: 'abc123', user_email: 's***@example.com', install_ref: '1a2b3c4d', metadata: { surface: 'side_panel' } },
    { id: '3', name: 'user_registered', platform: 'backend', app_version: null, occurred_at: new Date().toISOString(), user_ref: 'def456', user_email: 'o***@example.com', install_ref: null, metadata: { backfilled: true } },
  ],
  fetchDetails: async () => ({
    users_today: 0, users_7d: 1, users_30d: 2, active_30d: 4, inactive_30d: 3,
    platform_users: { mobile: 0, extension: 2, web: 0 }, mobile_tracked: false, web_tracked: false,
    subscriptions_now: 71, verified_now: 9, active_now: 8, needs_review_now: 29, status_unknown_now: 32, detected_now: 85,
    trials_active_now: 3, inboxes_by_status: { connected: 8, reauth_required: 1 },
    connect_failures: [{ reason: 'scope_not_granted', surface: 'extension', count: 1 }],
    scan_jobs: 298, scan_jobs_failed: 2, emails_scanned: 18234, subscription_related_emails: 1210, gmail_requests: 40210,
    gmail_rate_limited: 312, avg_scan_seconds: 245, scans_running_now: 1, scans_waiting_over_hour: 0,
    reviews: { confirmed: 2, rejected: 3, merged: 1 }, page_opened: 4,
    cancellations_by_status: { verification_pending: 2, failed: 1, action_required: 1 },
    cancellations_by_verification: { user_reported: 2, not_started: 2 },
    top_cancellations: [{ name: 'Sample Streaming', started: 2, confirmed: 0 }],
    paid_now: 0, paid_new: 0, paid_lost: 0, paid_at_start: 0, test_access_now: 7,
  }),
  searchUsers: async (q: string) =>
    [
      { user_id: '00000000-0000-0000-0000-000000000001', user_ref: 'abc123', user_email: 's***@example.com', registered_at: range.from.toISOString(), last_sign_in_at: null, last_activity_at: new Date().toISOString(), inboxes_connected: 2, platforms: ['extension'], account_status: 'active' as const, plan: 'premium_monthly', plan_source: 'test_override', extension_version: '0.2.0' },
      { user_id: '00000000-0000-0000-0000-000000000002', user_ref: 'def456', user_email: 'o***@example.com', registered_at: range.from.toISOString(), last_sign_in_at: null, last_activity_at: null, inboxes_connected: 1, platforms: [], account_status: 'needs_reconnect' as const, plan: 'free', plan_source: null, extension_version: null },
    ].filter((u) => !q || u.user_email.includes(q.toLowerCase())),
  // No sample accuracy: the preview starts at "no evaluation yet" rather than a made-up rate. An
  // imported report is kept in memory only, so the section can be checked with a real report file.
  fetchEvaluations: async () => [...imported],
  recordEvaluation: async (report) => {
    const id = `preview-${imported.length + 1}`;
    imported.unshift({ id, evaluated_at: report.evaluated_at, classifier_version: report.classifier_version, labels_used: report.labels.used, test_emails: report.groups.test.emails, report });
    return id;
  },
  deleteEvaluation: async (id) => {
    imported = imported.filter((e) => e.id !== id);
  },
  fetchTimeline: async () => [
    { id: 't1', name: 'gmail_account_connected', platform: 'backend', app_version: null, occurred_at: new Date().toISOString(), metadata: {} },
    { id: 't2', name: 'user_registered', platform: 'backend', app_version: null, occurred_at: range.from.toISOString(), metadata: { backfilled: true } },
  ],
};

mount(<Admin api={sample} />);
