import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as realApi from '../api/admin';
import {
  EVENT_LABELS,
  daysBetween,
  presetRange,
  type ActiveRow,
  type DailyRow,
  type Details,
  type Health,
  type Overview,
  type Platform,
  type Range,
  type RecentEvent,
  type SearchedUser,
  type TimelineEvent,
} from '../api/admin';
import { supabase } from '../api/supabase';
import { LogoMark } from '../components/ui';
import { Accuracy } from './Accuracy';
import { SECTIONS, Section, type SectionKey } from './sections';
import { details as eventDetails, when } from './format';

// The Trace owner dashboard: real activity from Trace's own database, for admins only (every read
// is checked on the server; this page only decides what to show). No demo numbers: every figure
// comes from analytics_events or the tables it is built on, and what isn't measured says so.
// Route: admin/index.html#/analytics/<section>.

type Preset = '24h' | '7d' | '30d' | '90d' | 'custom';
export type Loaded = { overview: Overview; details: Details | null; daily: DailyRow[]; active: ActiveRow[]; health: Health };
type Gate = 'loading' | 'signed-out' | 'not-admin' | 'ok';

const PLATFORMS: { key: Platform | null; label: string }[] = [
  { key: null, label: 'All platforms' },
  { key: 'mobile', label: 'Mobile app' },
  { key: 'extension', label: 'Chrome extension' },
  { key: 'web', label: 'Website' },
];

const PRESETS: { key: Preset; label: string }[] = [
  { key: '24h', label: '24 hours' },
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
  { key: '90d', label: '90 days' },
  { key: 'custom', label: 'Custom' },
];

/** While the page is visible: the activity feed this often, everything else this often. */
const FEED_REFRESH_MS = 30_000;
const DATA_REFRESH_MS = 120_000;

const dayInput = (d: Date) => d.toISOString().slice(0, 10);

/** The reads the page makes; the design preview passes sample ones (never part of the build). */
export type AdminApi = Pick<
  typeof realApi,
  | 'isAdmin'
  | 'fetchOverview'
  | 'fetchDetails'
  | 'fetchDaily'
  | 'fetchActive'
  | 'fetchHealth'
  | 'fetchRecent'
  | 'searchUsers'
  | 'fetchTimeline'
  | 'fetchEvaluations'
  | 'recordEvaluation'
  | 'deleteEvaluation'
> & { session: () => Promise<{ email: string | null } | null> };

const liveApi: AdminApi = {
  ...realApi,
  session: async () => {
    if (!supabase) return null;
    const { data } = await supabase.auth.getSession();
    return data.session ? { email: data.session.user.email ?? null } : null;
  },
};

function sectionFromHash(): SectionKey {
  const key = (typeof location !== 'undefined' ? location.hash : '').replace(/^#\/?(analytics\/?)?/, '');
  return SECTIONS.some((s) => s.key === key) ? (key as SectionKey) : 'overview';
}

export function Admin({ api = liveApi }: { api?: AdminApi }) {
  const { isAdmin, fetchOverview, fetchDetails, fetchDaily, fetchActive, fetchHealth, fetchRecent, searchUsers, fetchTimeline } = api;
  const [gate, setGate] = useState<Gate>('loading');
  const [email, setEmail] = useState<string | null>(null);
  const [section, setSection] = useState<SectionKey>(sectionFromHash);
  const [preset, setPreset] = useState<Preset>('30d');
  const [custom, setCustom] = useState(() => ({ from: dayInput(presetRange('30d').from), to: dayInput(new Date()) }));
  const [platform, setPlatform] = useState<Platform | null>(null);
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [feed, setFeed] = useState<RecentEvent[]>([]);
  const [feedName, setFeedName] = useState<string>('');
  const [feedDone, setFeedDone] = useState(false);
  const [users, setUsers] = useState<SearchedUser[]>([]);
  const [search, setSearch] = useState('');
  const [person, setPerson] = useState<{ user: SearchedUser; events: TimelineEvent[] | null } | null>(null);
  // Presets end "now"; a tick moves them forward on each automatic refresh.
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const onHash = () => setSection(sectionFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const range: Range = useMemo(() => {
    if (preset !== 'custom') return presetRange(preset);
    const from = new Date(`${custom.from}T00:00:00Z`);
    const to = new Date(new Date(`${custom.to}T00:00:00Z`).getTime() + 86_400_000);
    return to > from ? { from, to } : { from, to: new Date(from.getTime() + 86_400_000) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset, custom.from, custom.to, tick]);
  const days = useMemo(() => daysBetween(range.from, range.to), [range]);

  useEffect(() => {
    void (async () => {
      const session = await api.session();
      if (!session) return setGate('signed-out');
      setEmail(session.email);
      setGate((await isAdmin()) ? 'ok' : 'not-admin');
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [overview, details, daily, active, health] = await Promise.all([
        fetchOverview(range, platform),
        fetchDetails(range),
        fetchDaily(range, platform),
        fetchActive(range, platform),
        fetchHealth(range),
      ]);
      setData({ overview, details, daily, active, health });
    } catch (caught) {
      const msg = caught instanceof Error ? caught.message : 'unknown';
      if (msg === 'not_admin') setGate('not-admin');
      else setError(msg === 'not_deployed' ? 'The analytics functions aren’t on this server yet.' : 'The numbers could not be loaded. Try again.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, platform]);

  const feedRef = useRef(feed);
  feedRef.current = feed;
  const loadFeed = useCallback(
    async (more: boolean) => {
      const before = more ? (feedRef.current.at(-1)?.occurred_at ?? null) : null;
      const rows = await fetchRecent({ before, platform, name: feedName || null, limit: 50 }).catch(() => null);
      if (!rows) return;
      setFeed((f) => (more ? [...f, ...rows] : rows));
      if (more || feedRef.current.length <= 50) setFeedDone(rows.length < 50);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [platform, feedName],
  );

  useEffect(() => {
    if (gate === 'ok') void load();
  }, [gate, load]);
  useEffect(() => {
    if (gate === 'ok') void loadFeed(false);
  }, [gate, loadFeed]);

  // Users: searched on the server, a moment after typing stops.
  useEffect(() => {
    if (gate !== 'ok') return;
    const timer = setTimeout(() => void searchUsers(search).then(setUsers).catch(() => setUsers([])), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gate, search]);

  // Kept fresh while the tab is visible: the feed every 30 s, the numbers every 2 minutes.
  useEffect(() => {
    if (gate !== 'ok') return;
    const visible = () => document.visibilityState === 'visible';
    const feedTimer = setInterval(() => visible() && feedRef.current.length <= 50 && void loadFeed(false), FEED_REFRESH_MS);
    const dataTimer = setInterval(() => visible() && setTick((t) => t + 1), DATA_REFRESH_MS);
    return () => {
      clearInterval(feedTimer);
      clearInterval(dataTimer);
    };
  }, [gate, loadFeed]);

  const openPerson = async (user: SearchedUser) => {
    setPerson({ user, events: null });
    const events = await fetchTimeline(user.user_ref).catch(() => []);
    setPerson({ user, events });
  };
  const openRef = (ref: string) => {
    const u = users.find((x) => x.user_ref === ref);
    if (u) void openPerson(u);
  };

  if (gate !== 'ok') {
    return (
      <div className="admin">
        <TopBar email={null} />
        <div className="admin__gate glass">
          {gate === 'loading' && <p className="body">Checking your access…</p>}
          {gate === 'signed-out' && <p className="body">Sign in to Trace in the extension’s side panel, then open this page again.</p>}
          {gate === 'not-admin' && (
            <p className="body">
              {email ?? 'This login'} isn’t a Trace admin. This dashboard is only for the Trace owner; nothing here can be read by other
              accounts.
            </p>
          )}
        </div>
      </div>
    );
  }

  const o = data?.overview;
  const trackedSince = o?.tracked_since ? new Date(String(o.tracked_since)).toLocaleDateString() : null;

  return (
    <div className="admin admin--shell">
      <TopBar email={email} />
      <div className="admin__layout">
        <nav className="admin__nav" aria-label="Sections">
          {SECTIONS.map((s) => (
            <a key={s.key} href={`#/analytics/${s.key}`} className={`admin__nav-item ${section === s.key ? 'admin__nav-item--on' : ''}`} aria-current={section === s.key ? 'page' : undefined}>
              {s.label}
            </a>
          ))}
        </nav>

        <main className="admin__main">
          {section === 'accuracy' ? (
            <Accuracy api={api} />
          ) : (
          <>
          <div className="filters" role="group" aria-label="Filters">
            <div className="chips">
              {PRESETS.map((p) => (
                <button key={p.key} type="button" className={`chip ${preset === p.key ? 'chip--on' : ''}`} aria-pressed={preset === p.key} onClick={() => setPreset(p.key)}>
                  {p.label}
                </button>
              ))}
            </div>
            {preset === 'custom' && (
              <span className="filters__dates">
                <input type="date" aria-label="From" value={custom.from} max={custom.to} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} />
                <span>to</span>
                <input type="date" aria-label="To" value={custom.to} min={custom.from} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} />
              </span>
            )}
            <div className="chips">
              {PLATFORMS.map((p) => (
                <button key={p.label} type="button" className={`chip ${platform === p.key ? 'chip--on' : ''}`} aria-pressed={platform === p.key} onClick={() => setPlatform(p.key)}>
                  {p.label}
                </button>
              ))}
            </div>
            <button type="button" className="chip" onClick={() => setTick((t) => t + 1)} disabled={loading}>
              {loading ? 'Loading…' : 'Refresh'}
            </button>
          </div>

          <p className="admin__note">
            Live events since {trackedSince ?? 'this release'}; earlier activity comes from Trace’s existing records (marked “from history”).
            Figures marked “now” are the current state and don’t follow the date filter.
            {platform && ' A platform filter shows only what that platform sends (opens, installs, clicks, errors); backend events like scans have no platform.'}
          </p>
          {error && <p className="admin__error">{error}</p>}
          {data && !data.details && (
            <p className="admin__error">Some figures need the latest database update (admin_analytics_details); they show as unavailable until then.</p>
          )}

          {data && (
            <Section
              section={section}
              data={data}
              days={days}
              range={range}
              users={users}
              search={search}
              onSearch={setSearch}
              onPerson={openPerson}
              feed={{
                rows: feed,
                name: feedName,
                onName: setFeedName,
                done: feedDone,
                more: () => void loadFeed(true),
                onRef: openRef,
              }}
            />
          )}
          </>
          )}
        </main>
      </div>

      {person && (
        <aside className="drawer glass" aria-label="Activity timeline">
          <div className="drawer__head">
            <h2 className="group__title">{person.user.user_email ?? person.user.user_ref}</h2>
            <button type="button" className="chip" onClick={() => setPerson(null)}>
              Close
            </button>
          </div>
          {person.events == null ? (
            <p className="body">Loading…</p>
          ) : person.events.length === 0 ? (
            <p className="body">No events for this login.</p>
          ) : (
            <ol className="timeline">
              {person.events.map((e) => (
                <li key={e.id}>
                  <span className="timeline__when">{when(e.occurred_at)}</span>
                  <span className="timeline__what">{EVENT_LABELS[e.name] ?? e.name}</span>
                  <span className="muted">{[e.platform, eventDetails(e)].filter(Boolean).join(' · ')}</span>
                </li>
              ))}
            </ol>
          )}
        </aside>
      )}
    </div>
  );
}

function TopBar({ email }: { email: string | null }) {
  return (
    <header className="admin__top">
      <span className="admin__brand">
        <LogoMark /> <span className="header__logo">Trace</span> <span className="admin__name">Owner analytics</span>
      </span>
      {email && <span className="admin__who">Signed in as {email}</span>}
    </header>
  );
}
