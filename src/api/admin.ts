import { MISSING_FUNCTION, supabase } from './supabase';

// The Trace command center's reads (admin_* functions, migration 20261115100000). Every function
// checks on the server that the signed-in Trace login is in analytics_admins; anyone else gets an
// error, never data. Addresses arrive masked ("p***@gmail.com").

export type Platform = 'mobile' | 'extension' | 'web';
export type Range = { from: Date; to: Date };

export type Overview = Record<string, number | string | null>;
export type DailyRow = { day: string; name: string; events: number; users: number };
export type ActiveRow = { day: string; dau: number; wau: number; mau: number };
export type RecentEvent = {
  id: string;
  name: string;
  platform: string;
  app_version: string | null;
  occurred_at: string;
  user_ref: string | null;
  user_email: string | null;
  install_ref: string | null;
  metadata: Record<string, unknown>;
};
export type AdminUser = {
  user_ref: string;
  user_email: string | null;
  registered_at: string | null;
  last_sign_in_at: string | null;
  last_activity_at: string | null;
  inboxes_connected: number;
  plan: string | null;
  plan_source: string | null;
  extension_version: string | null;
};
export type TimelineEvent = { id: string; name: string; platform: string; app_version: string | null; occurred_at: string; metadata: Record<string, unknown> };
export type Health = {
  versions: { version: string; installs: number }[];
  errors: { code: string; count: number; last_at: string }[];
  scan_failures: { code: string; count: number }[];
};

function client() {
  if (!supabase) throw new Error('not_configured');
  return supabase;
}

function fail(what: string, error: { code?: string; message: string }): never {
  if (error.code === '42501') throw new Error('not_admin');
  if (error.code === MISSING_FUNCTION) throw new Error('not_deployed');
  throw new Error(`${what}: ${error.code ?? ''} ${error.message}`);
}

const num = (v: unknown) => (v == null ? 0 : Number(v));

export async function isAdmin(): Promise<boolean> {
  const { data, error } = await client().rpc('is_trace_admin');
  if (error) return false;
  return data === true;
}

export async function fetchOverview(range: Range, platform: Platform | null): Promise<Overview> {
  const { data, error } = await client().rpc('admin_analytics_overview', {
    p_from: range.from.toISOString(),
    p_to: range.to.toISOString(),
    p_platform: platform,
  });
  if (error) fail('overview', error);
  return (data ?? {}) as Overview;
}

export async function fetchDaily(range: Range, platform: Platform | null): Promise<DailyRow[]> {
  const { data, error } = await client().rpc('admin_analytics_daily', {
    p_from: range.from.toISOString(),
    p_to: range.to.toISOString(),
    p_platform: platform,
  });
  if (error) fail('daily', error);
  return ((data ?? []) as DailyRow[]).map((r) => ({ ...r, events: num(r.events), users: num(r.users) }));
}

export async function fetchActive(range: Range, platform: Platform | null): Promise<ActiveRow[]> {
  const { data, error } = await client().rpc('admin_active_users', {
    p_from: isoDay(range.from),
    p_to: isoDay(new Date(range.to.getTime() - 1)),
    p_platform: platform,
  });
  if (error) fail('active', error);
  return ((data ?? []) as ActiveRow[]).map((r) => ({ day: r.day, dau: num(r.dau), wau: num(r.wau), mau: num(r.mau) }));
}

export async function fetchRecent(options: { before?: string | null; platform: Platform | null; name?: string | null; limit?: number }): Promise<RecentEvent[]> {
  const { data, error } = await client().rpc('admin_recent_events', {
    p_limit: options.limit ?? 50,
    p_before: options.before ?? null,
    p_platform: options.platform,
    p_name: options.name ?? null,
  });
  if (error) fail('recent', error);
  return (data ?? []) as RecentEvent[];
}

export async function fetchUsers(): Promise<AdminUser[]> {
  const { data, error } = await client().rpc('admin_users', { p_limit: 200 });
  if (error) fail('users', error);
  return ((data ?? []) as AdminUser[]).map((u) => ({ ...u, inboxes_connected: num(u.inboxes_connected) }));
}

export async function fetchTimeline(userRef: string): Promise<TimelineEvent[]> {
  const { data, error } = await client().rpc('admin_user_timeline', { p_user_ref: userRef, p_limit: 300 });
  if (error) fail('timeline', error);
  return (data ?? []) as TimelineEvent[];
}

export async function fetchHealth(range: Range): Promise<Health> {
  const { data, error } = await client().rpc('admin_extension_health', {
    p_from: range.from.toISOString(),
    p_to: range.to.toISOString(),
  });
  if (error) fail('health', error);
  const h = (data ?? {}) as Partial<Health>;
  return { versions: h.versions ?? [], errors: h.errors ?? [], scan_failures: h.scan_failures ?? [] };
}

/** admin_analytics_details (20261115115000): current state and table-based figures for the range. */
export type Details = {
  users_today: number;
  users_7d: number;
  users_30d: number;
  active_30d: number;
  inactive_30d: number;
  platform_users: { mobile: number; extension: number; web: number };
  mobile_tracked: boolean;
  web_tracked: boolean;
  subscriptions_now: number;
  verified_now: number;
  active_now: number;
  needs_review_now: number;
  status_unknown_now: number;
  detected_now: number;
  trials_active_now: number;
  inboxes_by_status: Record<string, number>;
  connect_failures: { reason: string; surface: string; count: number }[];
  scan_jobs: number;
  scan_jobs_failed: number;
  emails_scanned: number;
  subscription_related_emails: number;
  gmail_requests: number;
  gmail_rate_limited: number;
  avg_scan_seconds: number | null;
  scans_running_now: number;
  scans_waiting_over_hour: number;
  reviews: Record<string, number>;
  page_opened: number;
  cancellations_by_status: Record<string, number>;
  cancellations_by_verification: Record<string, number>;
  top_cancellations: { name: string; started: number; confirmed: number }[];
  paid_now: number;
  paid_new: number;
  paid_lost: number;
  paid_at_start: number;
  test_access_now: number;
};

/** Null when the backend doesn't have the function yet (the page then says so instead of showing 0). */
export async function fetchDetails(range: Range): Promise<Details | null> {
  const { data, error } = await client().rpc('admin_analytics_details', {
    p_from: range.from.toISOString(),
    p_to: range.to.toISOString(),
  });
  if (error) {
    if (error.code === MISSING_FUNCTION) return null;
    fail('details', error);
  }
  return data as Details;
}

export type SearchedUser = AdminUser & { user_id: string | null; platforms: string[]; account_status: 'active' | 'inactive' | 'needs_reconnect' | null };

/**
 * The user table, searched on the server (address, short reference or id; only masked addresses
 * come back). An older backend: the plain list, filtered here by the masked address.
 */
export async function searchUsers(search: string): Promise<SearchedUser[]> {
  const { data, error } = await client().rpc('admin_users_search', { p_search: search.trim() || null, p_limit: 200 });
  if (error) {
    if (error.code !== MISSING_FUNCTION) fail('users', error);
    const q = search.trim().toLowerCase();
    return (await fetchUsers())
      .filter((u) => !q || (u.user_email ?? '').toLowerCase().includes(q) || u.user_ref === q)
      .map((u) => ({ ...u, user_id: null, platforms: [], account_status: null }));
  }
  return ((data ?? []) as SearchedUser[]).map((u) => ({ ...u, inboxes_connected: num(u.inboxes_connected), platforms: u.platforms ?? [] }));
}

/* ---------- Detection accuracy (20261115117000; reports from scripts/accuracy-report.ts) ---------- */

export type AccuracyMetric = { num: number; den: number; value: number | null; low: number | null; high: number | null; sufficient: boolean };
export const ACCURACY_FIELDS = ['merchant', 'amount', 'currency', 'interval', 'next_renewal', 'trial_end'] as const;
export type AccuracyField = (typeof ACCURACY_FIELDS)[number];
export type AccuracyGroup = {
  emails: number;
  tp: number;
  fp: number;
  tn: number;
  fn: number;
  uncertain: number;
  not_read: number;
  errors: number;
  metrics: {
    accuracy: AccuracyMetric;
    precision: AccuracyMetric;
    recall: AccuracyMetric;
    f1: { value: number | null; sufficient: boolean };
    false_positive_rate: AccuracyMetric;
    false_negative_rate: AccuracyMetric;
    uncertain_rate: AccuracyMetric;
  };
  fields: Record<AccuracyField, AccuracyMetric>;
  false_positives: Record<string, number>;
  false_negatives: Record<string, number>;
};
export type AccuracySplit = 'test' | 'validation' | 'train' | 'all';
export type AccuracyReport = {
  schema: 1;
  evaluated_at: string;
  source: 'production_verdicts';
  classifier_version: string | null;
  lexicon_version: string | null;
  min_sample: number;
  target_precision: number;
  labels: { verified: number; used: number; ambiguous_excluded: number; unverified_excluded: number; set500: number; earlier: number; by_split: Record<'train' | 'validation' | 'test', number> };
  groups: Record<AccuracySplit, AccuracyGroup>;
  versions: Record<string, AccuracyGroup>;
};
export type Evaluation = { id: string; evaluated_at: string; classifier_version: string | null; labels_used: number; test_emails: number; report: AccuracyReport };

/** Saved evaluations, newest first. Null when the backend doesn't have them yet. */
export async function fetchEvaluations(): Promise<Evaluation[] | null> {
  const { data, error } = await client().rpc('admin_detection_evaluations', { p_limit: 100 });
  if (error) {
    if (error.code === MISSING_FUNCTION) return null;
    fail('evaluations', error);
  }
  return (data ?? []) as Evaluation[];
}

/**
 * Checks a file is a report from scripts/accuracy-report.ts before it is sent; the server checks
 * again. Returns the problem, or null when it looks right.
 */
export function reportProblem(value: unknown): string | null {
  const r = value as Partial<AccuracyReport> | null;
  if (!r || typeof r !== 'object') return 'This file isn’t an evaluation report.';
  if (r.schema !== 1 || r.source !== 'production_verdicts' || !r.groups?.test || !r.labels || !r.evaluated_at) {
    return 'This file isn’t an evaluation report from scripts/accuracy-report.ts.';
  }
  if (JSON.stringify(r).includes('@')) return 'This report holds an address; it can’t be saved.';
  return null;
}

export async function recordEvaluation(report: AccuracyReport): Promise<string> {
  const { data, error } = await client().rpc('admin_record_detection_evaluation', { p_report: report });
  if (error) fail('record_evaluation', error);
  return String(data);
}

export async function deleteEvaluation(id: string): Promise<void> {
  const { error } = await client().rpc('admin_delete_detection_evaluation', { p_id: id });
  if (error) fail('delete_evaluation', error);
}

/** "76.3%" when the metric has enough verified emails; null when it must show "Insufficient verified data". */
export function shownRate(m: { value: number | null; sufficient: boolean } | undefined): string | null {
  return m && m.sufficient && m.value != null ? `${(m.value * 100).toFixed(1)}%` : null;
}

/** Daily points summed into weeks starting Monday (UTC); the point's day is the week's first day in range. */
export function weekly(points: { day: string; value: number }[]): { day: string; value: number }[] {
  const out = new Map<string, number>();
  for (const p of points) {
    const d = new Date(`${p.day}T00:00:00Z`);
    const monday = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000);
    const key = isoDay(monday);
    out.set(key, (out.get(key) ?? 0) + p.value);
  }
  return [...out.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, value]) => ({ day, value }));
}

/** Registered users over time: each day, how many had signed up by its end. */
export function growth(registered: (string | null)[], days: string[]): { day: string; value: number }[] {
  const dates = registered.filter((d): d is string => !!d).map((d) => isoDay(new Date(d))).sort();
  let i = 0;
  return days.map((day) => {
    while (i < dates.length && dates[i]! <= day) i++;
    return { day, value: i };
  });
}

/** YYYY-MM-DD in UTC (the server groups days in UTC). */
export function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Every day from `from` to `to` (inclusive, UTC), so days with nothing show as 0, not as gaps. */
export function daysBetween(from: Date, to: Date): string[] {
  const out: string[] = [];
  const end = isoDay(new Date(to.getTime() - 1));
  for (let d = new Date(`${isoDay(from)}T00:00:00Z`); isoDay(d) <= end; d = new Date(d.getTime() + 86_400_000)) {
    out.push(isoDay(d));
    if (out.length > 400) break;
  }
  return out;
}

/** One event's daily counts over the range, zero-filled. `users`: distinct people instead. */
export function series(rows: DailyRow[], name: string, days: string[], field: 'events' | 'users' = 'events'): { day: string; value: number }[] {
  const byDay = new Map(rows.filter((r) => r.name === name).map((r) => [r.day, r[field]]));
  return days.map((day) => ({ day, value: byDay.get(day) ?? 0 }));
}

/** A share as "62%", or "—" when there is nothing to divide by (never a made-up 0%). */
export function rate(part: number, whole: number): string {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : '—';
}

/** The preset ranges, ending now. */
export function presetRange(preset: '24h' | '7d' | '30d' | '90d', now = new Date()): Range {
  const hours = preset === '24h' ? 24 : preset === '7d' ? 24 * 7 : preset === '30d' ? 24 * 30 : 24 * 90;
  return { from: new Date(now.getTime() - hours * 3_600_000), to: now };
}

/** Plain words for each event name in the feed. */
export const EVENT_LABELS: Record<string, string> = {
  user_registered: 'Signed up',
  extension_installed: 'Installed the extension',
  extension_updated: 'Extension updated',
  extension_activated: 'Signed in to the extension',
  extension_opened: 'Opened the extension',
  extension_error: 'Extension error',
  extension_gmail_connected: 'Connected Gmail in the extension',
  app_opened: 'Opened the app',
  gmail_account_connected: 'Gmail inbox connected',
  gmail_account_disconnected: 'Gmail inbox disconnected',
  gmail_access_lost: 'Gmail access lost',
  gmail_connect_failed: 'Gmail connection failed',
  cancellation_page_opened: 'Opened a cancel page',
  email_scan_started: 'Scan started',
  email_scan_completed: 'Scan finished',
  email_scan_failed: 'Scan failed',
  subscription_detected: 'Subscription detected',
  subscription_verified: 'Subscription verified',
  subscription_added: 'Subscription added by hand',
  subscription_corrected: 'Subscription corrected',
  cancellation_clicked: 'Clicked Cancel',
  review_clicked: 'Clicked Review',
  cancellation_started: 'Cancellation started',
  cancellation_confirmed: 'Cancellation confirmed',
  cancellation_failed: 'Cancellation failed',
  trial_started: 'Free trial started',
  trial_converted: 'Trial converted to paid',
  paid_subscription_started: 'Trace Premium started',
  paid_subscription_cancelled: 'Trace Premium cancelled',
};
