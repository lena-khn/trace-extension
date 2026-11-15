import type { ReactNode } from 'react';
import { EVENT_LABELS, growth, rate, series, weekly, type Range, type RecentEvent, type SearchedUser } from '../api/admin';
import type { Loaded } from './Admin';
import { details as eventDetails, duration, fmt, when } from './format';
import { LineChart } from './LineChart';

// The nine sections of the owner dashboard. Each figure says where it comes from; anything Trace
// doesn't measure is shown as Unavailable with the reason, never as 0.

export const SECTIONS = [
  { key: 'overview', label: 'Overview' },
  { key: 'users', label: 'Users' },
  { key: 'extension', label: 'Chrome Extension' },
  { key: 'gmail', label: 'Gmail Analytics' },
  { key: 'detection', label: 'Subscription Detection' },
  { key: 'accuracy', label: 'Detection Accuracy' },
  { key: 'cancellations', label: 'Cancellations' },
  { key: 'revenue', label: 'Revenue' },
  { key: 'activity', label: 'Activity Logs' },
  { key: 'health', label: 'System Health' },
] as const;
export type SectionKey = (typeof SECTIONS)[number]['key'];

type Feed = { rows: RecentEvent[]; name: string; onName: (n: string) => void; done: boolean; more: () => void; onRef: (ref: string) => void };

type Props = {
  section: SectionKey;
  data: Loaded;
  days: string[];
  range: Range;
  users: SearchedUser[];
  search: string;
  onSearch: (s: string) => void;
  onPerson: (u: SearchedUser) => void;
  feed: Feed;
};

/* ---------- Building blocks ---------- */

export function Card({ label, value, note, unavailable }: { label: string; value?: string; note?: string; unavailable?: boolean }) {
  return (
    <div className={`stat glass ${unavailable ? 'stat--off' : ''}`}>
      <span className="stat__label">{label}</span>
      <span className="stat__value">{unavailable ? 'Unavailable' : value}</span>
      {note && <span className="stat__note">{note}</span>}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="group">
      <h2 className="group__title">{title}</h2>
      <div className="cards">{children}</div>
    </section>
  );
}

function Charts({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="group">
      <h2 className="group__title">{title}</h2>
      <div className="charts">{children}</div>
    </section>
  );
}

function Table({ title, empty, head, rows }: { title: string; empty: string; head?: string[]; rows: ReactNode[][] }) {
  return (
    <div className="panel glass">
      <h3 className="panel__title">{title}</h3>
      {rows.length === 0 ? (
        <p className="body">{empty}</p>
      ) : (
        <table className="rows">
          {head && (
            <thead>
              <tr>
                {head.map((h) => (
                  <th key={h} scope="col">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
          )}
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

const entries = (o: Record<string, number> | undefined) => Object.entries(o ?? {}).sort((a, b) => b[1] - a[1]);
const sumOf = (points: { value: number }[]) => points.reduce((s, p) => s + p.value, 0);

/* ---------- Sections ---------- */

export function Section(props: Props) {
  const { data, days } = props;
  const o = data.overview;
  const d = data.details;
  const n = (key: string) => Number(o[key] ?? 0);
  const ev = (name: string, field: 'events' | 'users' = 'events') => series(data.daily, name, days, field);
  const chart = (title: string, name: string, unit: string, field: 'events' | 'users' = 'events') => {
    const points = ev(name, field);
    return <LineChart key={title} title={title} points={points} total={field === 'events' ? fmt(sumOf(points)) : undefined} unit={unit} />;
  };
  const dau = days.map((day) => ({ day, value: data.active.find((a) => a.day === day)?.dau ?? 0 }));
  const latest = data.active.at(-1);
  const now = (v: number | undefined) => (d && v != null ? fmt(v) : undefined);
  const needsDetails = !d;

  switch (props.section) {
    // Rendered by Admin (its own reads; the date and platform filters don't apply).
    case 'accuracy':
      return null;

    case 'overview':
      return (
        <>
          <Group title="People">
            <Card label="Registered users" value={fmt(n('users_total'))} />
            <Card label="Active users" value={fmt(n('active_users'))} note="Used Trace in this range" />
            <Card label="New today" value={now(d?.users_today)} unavailable={needsDetails} note="Since midnight UTC" />
            <Card label="New this week" value={now(d?.users_7d)} unavailable={needsDetails} note="Last 7 days" />
            <Card label="New this month" value={now(d?.users_30d)} unavailable={needsDetails} note="Last 30 days" />
          </Group>
          <Group title="Extension and Gmail">
            <Card label="Extension installs" value={fmt(n('extension_installs'))} note="In range, counted from v0.2.0" />
            <Card label="Active extension users" value={fmt(n('extension_active_users'))} />
            <Card label="Gmail inboxes connected" value={fmt(n('gmail_inboxes_connected_now'))} note="Now" />
          </Group>
          <Group title="Subscriptions (now)">
            <Card label="Detected" value={now(d?.detected_now)} unavailable={needsDetails} note="Scan results, all classes" />
            <Card label="Verified" value={now(d?.verified_now)} unavailable={needsDetails} />
            <Card label="Active" value={now(d?.active_now)} unavailable={needsDetails} note="Verified and still in use" />
            <Card label="Active free trials" value={now(d?.trials_active_now)} unavailable={needsDetails} note="Stated end date not passed" />
          </Group>
          <Group title="Cancellations and business">
            <Card label="Cancellation actions" value={fmt(n('cancellations_started'))} note="Started in range" />
            <Card label="Successful" value={fmt(n('cancellations_confirmed'))} note="Confirmed by proof only" />
            <Card label="Failed" value={fmt(n('cancellations_failed'))} />
            <Card label="Paying customers" value={fmt(n('paid_now'))} note="Google Play, now, test purchases excluded" />
            <Card label="Paid conversions" value={now(d?.paid_new)} unavailable={needsDetails} note="New paying customers in range" />
          </Group>
          <Charts title="Over time (by day, UTC)">
            {chart('New users', 'user_registered', 'Users')}
            <LineChart title="Daily active users" points={dau} unit="Users" />
            {chart('Extension installs', 'extension_installed', 'Installs')}
            {chart('Gmail connections', 'gmail_account_connected', 'Connections')}
            {chart('Subscriptions detected', 'subscription_detected', 'Subscriptions')}
            {chart('Successful cancellations', 'cancellation_confirmed', 'Cancellations')}
            {chart('Paid conversions', 'paid_subscription_started', 'Customers')}
          </Charts>
        </>
      );

    case 'users': {
      const growthPoints = growth(
        props.users.map((u) => u.registered_at),
        days,
      );
      const pu = d?.platform_users;
      return (
        <>
          <Group title="Users">
            <Card label="Registered users" value={fmt(n('users_total'))} />
            <Card label="New in range" value={fmt(n('users_new'))} />
            <Card label="Active (last 30 days)" value={now(d?.active_30d)} unavailable={needsDetails} />
            <Card label="Inactive (last 30 days)" value={now(d?.inactive_30d)} unavailable={needsDetails} note="No activity in 30 days" />
            <Card label="Signed in during range" value={fmt(n('signed_in_users'))} />
            <Card label="Daily / weekly / monthly active" value={latest ? `${latest.dau} / ${latest.wau} / ${latest.mau}` : '—'} note="As of the last day in range" />
          </Group>
          <Group title="Platforms (people in range)">
            <Card label="Mobile app" value={pu ? fmt(pu.mobile) : undefined} unavailable={!d?.mobile_tracked} note={d?.mobile_tracked ? undefined : 'The app doesn’t send events yet (needs an app update)'} />
            <Card label="Chrome extension" value={pu ? fmt(pu.extension) : undefined} unavailable={needsDetails} />
            <Card label="Website" value={pu ? fmt(pu.web) : undefined} unavailable={!d?.web_tracked} note={d?.web_tracked ? undefined : 'Trace has no website yet'} />
          </Group>
          <Charts title="Growth">
            <LineChart title="Registered users (total)" points={growthPoints} unit="Users" />
            {chart('Daily registrations', 'user_registered', 'Users')}
            <LineChart title="Weekly registrations" points={weekly(ev('user_registered'))} total={fmt(n('users_new'))} unit="Users" />
            <LineChart title="Daily active users" points={dau} unit="Users" />
          </Charts>
          <section className="group">
            <div className="group__head">
              <h2 className="group__title">People</h2>
              <input
                className="select search"
                type="search"
                placeholder="Search address, reference or id"
                aria-label="Search users"
                value={props.search}
                onChange={(e) => props.onSearch(e.target.value)}
              />
            </div>
            <div className="panel glass">
              {props.users.length === 0 ? (
                <p className="body">{props.search ? 'No one matches.' : 'No users.'}</p>
              ) : (
                <table className="rows">
                  <thead>
                    <tr>
                      {['User ID', 'Email', 'Registered', 'Inboxes', 'Platforms', 'Last active', 'Status', 'Plan'].map((h) => (
                        <th key={h} scope="col">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {props.users.map((u) => (
                      <tr key={u.user_ref}>
                        <td title={u.user_id ?? undefined}>
                          <button type="button" className="link" onClick={() => props.onPerson(u)}>
                            {u.user_id ? `${u.user_id.slice(0, 8)}…` : u.user_ref}
                          </button>
                        </td>
                        <td>{u.user_email ?? '—'}</td>
                        <td>{when(u.registered_at)}</td>
                        <td>{u.inboxes_connected}</td>
                        <td>{u.platforms.length ? u.platforms.join(', ') : '—'}</td>
                        <td>{when(u.last_activity_at ?? u.last_sign_in_at)}</td>
                        <td>{u.account_status ? STATUS[u.account_status] : '—'}</td>
                        <td>
                          {u.plan ?? 'free'}
                          {u.plan_source === 'test_override' ? ' (test)' : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </>
      );
    }

    case 'extension': {
      const signInFailures = data.health.errors.filter((e) => e.code === 'sign_in_failed').reduce((s, e) => s + e.count, 0);
      const extFailures = (d?.connect_failures ?? []).filter((f) => f.surface === 'extension').reduce((s, f) => s + f.count, 0);
      return (
        <>
          <Group title="Chrome extension">
            <Card label="Installs" value={fmt(n('extension_installs'))} note="In range, counted from v0.2.0" />
            <Card label="Active extension users" value={fmt(n('extension_active_users'))} />
            <Card label="Sign-ins" value={fmt(n('extension_activations'))} note={`${fmt(signInFailures)} failed`} />
            <Card label="Gmail connected" value={fmt(n('extension_gmail_connected'))} note={d ? `${fmt(extFailures)} failed or cancelled` : undefined} />
            <Card label="Errors" value={fmt(n('extension_errors'))} />
            <Card label="Uninstalls" unavailable note="Chrome doesn’t report them without an uninstall web page" />
          </Group>
          <Group title="Scans (all platforms)">
            <Card label="Scans started" value={fmt(n('scans_started'))} />
            <Card label="Scans finished" value={fmt(n('scans_completed'))} />
            <Card label="Scans failed" value={fmt(n('scans_failed'))} />
            <Card label="Subscriptions detected" value={fmt(n('subscriptions_detected'))} note={`${fmt(n('subscriptions_verified'))} verified`} />
          </Group>
          <Charts title="Usage">
            {chart('Installs per day', 'extension_installed', 'Installs')}
            {chart('Extension users per day', 'extension_opened', 'Users', 'users')}
            <LineChart title="Extension opens per week" points={weekly(ev('extension_opened'))} total={fmt(sumOf(ev('extension_opened')))} unit="Opens" />
            {chart('Errors per day', 'extension_error', 'Errors')}
          </Charts>
          <div className="columns">
            <Table title="Versions in use" empty="No extension has reported a version yet." rows={data.health.versions.map((v) => [`v${v.version}`, `${fmt(v.installs)} installs`])} />
            <Table title="Errors" empty="No errors in this range." head={['Code', 'Count', 'Last']} rows={data.health.errors.map((e) => [e.code, fmt(e.count), when(e.last_at)])} />
          </div>
        </>
      );
    }

    case 'gmail': {
      const failures = d?.connect_failures ?? [];
      return (
        <>
          <Group title="Inboxes">
            <Card label="Connected now" value={fmt(n('gmail_inboxes_connected_now'))} />
            <Card label="Connections" value={fmt(n('gmail_connected'))} note="In range" />
            <Card label="Disconnections" value={fmt(n('gmail_disconnected'))} />
            <Card label="Access lost" value={fmt(n('gmail_access_lost'))} note="Needs the user to reconnect" />
            <Card
              label="Connection failures"
              value={now(failures.reduce((s, f) => s + f.count, 0))}
              unavailable={needsDetails}
              note="Recorded from this release on"
            />
          </Group>
          <Group title="Scanning">
            <Card label="Emails processed" value={fmt(n('emails_processed'))} />
            <Card label="Scans finished" value={fmt(n('scans_completed'))} note={`${fmt(n('scans_failed'))} failed`} />
            <Card label="Average scan time" value={d ? duration(d.avg_scan_seconds) : undefined} unavailable={needsDetails} note="Finished scans in range" />
            <Card label="Gmail requests" value={now(d?.gmail_requests)} unavailable={needsDetails} note={d ? `${fmt(d.gmail_rate_limited)} hit Gmail’s rate limit` : undefined} />
          </Group>
          <Charts title="Over time">
            {chart('Gmail connections', 'gmail_account_connected', 'Connections')}
            {chart('Scans finished', 'email_scan_completed', 'Scans')}
            {chart('Scans failed', 'email_scan_failed', 'Scans')}
            {chart('Connection failures', 'gmail_connect_failed', 'Failures')}
          </Charts>
          <div className="columns">
            <Table title="Inboxes by status (now)" empty={needsDetails ? 'Unavailable until the database update.' : 'No inboxes.'} rows={entries(d?.inboxes_by_status).map(([s, c]) => [s, fmt(c)])} />
            <Table title="Connection failures" empty="None in this range." head={['Reason', 'Where', 'Count']} rows={failures.map((f) => [f.reason, f.surface, fmt(f.count)])} />
          </div>
        </>
      );
    }

    case 'detection': {
      const r = d?.reviews ?? {};
      const falsePositives = (r.rejected ?? 0) + (r.removed ?? 0);
      return (
        <>
          <Group title="Emails">
            <Card label="Emails processed" value={now(d?.emails_scanned)} unavailable={needsDetails} note="Scans that ended in range" />
            <Card label="Subscription-related" value={now(d?.subscription_related_emails)} unavailable={needsDetails} note={d ? `Rate ${rate(d.subscription_related_emails, d.emails_scanned)}` : undefined} />
            <Card label="Scan success rate" value={d ? rate(d.scan_jobs - d.scan_jobs_failed, d.scan_jobs) : undefined} unavailable={needsDetails} note={d ? `${fmt(d.scan_jobs_failed)} of ${fmt(d.scan_jobs)} failed` : undefined} />
            <Card label="Average scan time" value={d ? duration(d.avg_scan_seconds) : undefined} unavailable={needsDetails} />
          </Group>
          <Group title="Subscriptions">
            <Card label="Detected in range" value={fmt(n('subscriptions_detected'))} />
            <Card label="Verified in range" value={fmt(n('subscriptions_verified'))} />
            <Card label="Verified now" value={now(d?.verified_now)} unavailable={needsDetails} note={d ? `${rate(d.verified_now, d.subscriptions_now)} of Home rows` : undefined} />
            <Card label="Uncertain now" value={d ? fmt(d.needs_review_now + d.status_unknown_now) : undefined} unavailable={needsDetails} note={d ? `${fmt(d.needs_review_now)} need review · ${fmt(d.status_unknown_now)} status unknown` : undefined} />
          </Group>
          <Group title="Corrections by users (in range)">
            <Card label="False positives" value={now(falsePositives)} unavailable={needsDetails} note="Marked not a subscription or removed" />
            <Card label="Duplicates merged" value={now(r.merged ?? 0)} unavailable={needsDetails} />
            <Card label="Confirmed by users" value={now(r.confirmed ?? 0)} unavailable={needsDetails} />
            <Card label="Edited by users" value={fmt(n('subscriptions_corrected'))} />
            <Card label="False negatives" unavailable note="Users can’t report a missed subscription yet" />
          </Group>
          <Charts title="Detection over time">
            {chart('Subscriptions detected', 'subscription_detected', 'Subscriptions')}
            {chart('Subscriptions verified', 'subscription_verified', 'Subscriptions')}
            {chart('Added by hand', 'subscription_added', 'Subscriptions')}
            {chart('Free trials started', 'trial_started', 'Trials')}
          </Charts>
        </>
      );
    }

    case 'cancellations': {
      const started = n('cancellations_started');
      const confirmed = n('cancellations_confirmed');
      return (
        <>
          <p className="admin__note">
            Clicks and opened pages are intentions only. A cancellation counts as successful only when proof arrives (the provider’s
            confirmation email or state); a user saying “I’ve finished” is not counted.
          </p>
          <Group title="What users did">
            <Card label="Cancel clicks" value={fmt(n('cancel_clicks'))} />
            <Card label="Review clicks" value={fmt(n('review_clicks'))} />
            <Card label="Provider pages opened" value={now(d?.page_opened)} unavailable={needsDetails} note="From this release on" />
          </Group>
          <Group title="Outcomes">
            <Card label="Attempts" value={fmt(started)} note="Cancellations started" />
            <Card label="Confirmed" value={fmt(confirmed)} />
            <Card label="Failed" value={fmt(n('cancellations_failed'))} />
            <Card label="Success rate" value={rate(confirmed, started)} note="Confirmed ÷ attempts" />
          </Group>
          <Charts title="Over time">
            {chart('Cancel clicks', 'cancellation_clicked', 'Clicks')}
            {chart('Attempts', 'cancellation_started', 'Cancellations')}
            {chart('Confirmed', 'cancellation_confirmed', 'Cancellations')}
            {chart('Pages opened', 'cancellation_page_opened', 'Pages')}
          </Charts>
          <div className="columns">
            <Table
              title="Most requested"
              empty={needsDetails ? 'Unavailable until the database update.' : 'No cancellations in this range.'}
              head={['Provider', 'Attempts', 'Confirmed']}
              rows={(d?.top_cancellations ?? []).map((t) => [t.name, fmt(t.started), fmt(t.confirmed)])}
            />
            <Table title="Attempts by status" empty={needsDetails ? 'Unavailable until the database update.' : 'None.'} rows={entries(d?.cancellations_by_status).map(([s, c]) => [s, fmt(c)])} />
            <Table title="Proof" empty={needsDetails ? 'Unavailable until the database update.' : 'None.'} rows={entries(d?.cancellations_by_verification).map(([s, c]) => [s, fmt(c)])} />
          </div>
        </>
      );
    }

    case 'revenue':
      return (
        <>
          {d && d.test_access_now > 0 && (
            <p className="admin__note">{fmt(d.test_access_now)} accounts have test access to Premium, so they aren’t paying customers.</p>
          )}
          <Group title="Customers (Google Play, test purchases excluded)">
            <Card label="Paying customers" value={fmt(n('paid_now'))} note="Now" />
            <Card label="New paying customers" value={now(d?.paid_new)} unavailable={needsDetails} note="In range" />
            <Card label="Cancelled" value={now(d?.paid_lost)} unavailable={needsDetails} note="Ended in range" />
            <Card
              label="Churn"
              value={d && d.paid_at_start > 0 ? rate(d.paid_lost, d.paid_at_start) : '—'}
              unavailable={needsDetails}
              note={d && d.paid_at_start === 0 ? 'No paying customers at the start of the range' : 'Ended ÷ paying at the start'}
            />
          </Group>
          <Group title="Revenue">
            <Card label="MRR" unavailable note="Trace stores no Premium prices" />
            <Card label="ARR" unavailable note="Trace stores no Premium prices" />
            <Card label="Trial-to-paid (Premium)" unavailable note="Premium trials aren’t recorded" />
          </Group>
          <Charts title="Over time">
            {chart('New paying customers', 'paid_subscription_started', 'Customers')}
            {chart('Premium cancelled', 'paid_subscription_cancelled', 'Customers')}
          </Charts>
        </>
      );

    case 'activity':
      return (
        <section className="group">
          <div className="group__head">
            <h2 className="group__title">Recent activity</h2>
            <select className="select" aria-label="Show events" value={props.feed.name} onChange={(e) => props.feed.onName(e.target.value)}>
              <option value="">All events</option>
              {Object.entries(EVENT_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <p className="admin__note">Refreshes every 30 seconds while this tab is open.</p>
          <div className="panel glass">
            {props.feed.rows.length === 0 ? (
              <p className="body">Nothing yet.</p>
            ) : (
              <table className="rows rows--feed">
                <thead>
                  <tr>
                    {['When', 'What', 'Who', 'Where', 'Details'].map((h) => (
                      <th key={h} scope="col">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {props.feed.rows.map((e) => (
                    <tr key={e.id}>
                      <td>{when(e.occurred_at)}</td>
                      <td>{EVENT_LABELS[e.name] ?? e.name}</td>
                      <td>
                        {e.user_ref ? (
                          <button type="button" className="link" onClick={() => props.feed.onRef(e.user_ref!)}>
                            {e.user_email ?? e.user_ref}
                          </button>
                        ) : e.install_ref ? (
                          `install ${e.install_ref}`
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>{e.platform}</td>
                      <td className="muted">{eventDetails(e)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {!props.feed.done && props.feed.rows.length > 0 && (
              <button type="button" className="chip" onClick={props.feed.more}>
                Load older
              </button>
            )}
          </div>
        </section>
      );

    case 'health': {
      const lost = (d?.inboxes_by_status.reauth_required ?? 0) + (d?.inboxes_by_status.revoked ?? 0) + (d?.inboxes_by_status.error ?? 0);
      return (
        <>
          <Group title="Problems affecting users">
            <Card label="Inboxes needing reconnect" value={now(lost)} unavailable={needsDetails} note="Now" />
            <Card label="Failed scans" value={fmt(n('scans_failed'))} note="In range" />
            <Card label="Gmail rate limits" value={now(d?.gmail_rate_limited)} unavailable={needsDetails} note="Requests Gmail slowed down" />
            <Card label="Scans waiting over an hour" value={now(d?.scans_waiting_over_hour)} unavailable={needsDetails} note={d ? `${fmt(d.scans_running_now)} running now` : undefined} />
            <Card label="Gmail connection failures" value={now((d?.connect_failures ?? []).reduce((s, f) => s + f.count, 0))} unavailable={needsDetails} />
            <Card label="Extension errors" value={fmt(n('extension_errors'))} />
          </Group>
          <Group title="Not measured">
            <Card label="API response times" unavailable note="Trace doesn’t record request timings" />
            <Card label="Database errors" unavailable note="Only in Supabase’s own logs" />
          </Group>
          <div className="columns">
            <Table title="Failed scans by error" empty="No failed scans in this range." head={['Error', 'Count']} rows={data.health.scan_failures.map((e) => [e.code, fmt(e.count)])} />
            <Table title="Extension errors" empty="No errors in this range." head={['Code', 'Count', 'Last']} rows={data.health.errors.map((e) => [e.code, fmt(e.count), when(e.last_at)])} />
            <Table title="Extension versions" empty="No extension has reported a version yet." rows={data.health.versions.map((v) => [`v${v.version}`, `${fmt(v.installs)} installs`])} />
            <Table title="Inboxes by status (now)" empty={needsDetails ? 'Unavailable until the database update.' : 'No inboxes.'} rows={entries(d?.inboxes_by_status).map(([s, c]) => [s, fmt(c)])} />
          </div>
        </>
      );
    }
  }
}

const STATUS: Record<NonNullable<SearchedUser['account_status']>, string> = {
  active: 'Active',
  inactive: 'Inactive',
  needs_reconnect: 'Needs reconnect',
};
