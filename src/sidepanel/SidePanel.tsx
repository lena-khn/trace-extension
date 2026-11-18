import {
  AccountCard,
  AccountHeader,
  BottomAction,
  BottomBar,
  Button,
  DetectionCard,
  Glow,
  InfoCard,
  LogoHeader,
  Notice,
  Section,
  SpendingAmount,
  Stats,
  SubscriptionRow,
  UnconvertedNote,
  rise,
  type HeaderMenu,
} from '../components/ui';
import { formatMoney } from '../lib/money';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  OPEN_ROUTE_KEY,
  freshRoute,
  routeFromHash,
  type PanelRoute,
  type Section as Section_,
} from '../notify/feed';
import { NotificationSettings, type SettingsApi } from './NotificationSettings';
import { cardButton, type CardRoute } from '../api/cancellation';
import { TrialRow } from '../components/TrialRow';
import {
  inInbox,
  ratesAreStale,
  upcomingRenewals,
  type PriceIncrease,
  type Savings,
} from '../api/data';
import { currencyOptions, searchCurrencies, showMoney } from '../lib/currency';
import { categoryOf } from '../appLib/constants/categories';
import type { Rates } from '../lib/money';
import { formatShortDate, localToday } from '../lib/date';
import { trackLater } from '../api/analytics';
import { Icon } from '../components/Icon';
import { DiscoveryFigures, DiscoveryMomentCard, ForgottenYearly } from './DiscoveryPanel';
import type { Actions, Activity, GmailAccount, Subscription, ViewState } from '../types';

type GmailAccountList = GmailAccount[];

const readOnlyCard = {
  icon: 'inbox',
  title: 'Read-only Gmail access',
  text: 'Trace reads billing emails. It cannot send, delete or change your email.',
} as const;

const realAmountsCard = {
  icon: 'check',
  title: 'Real amounts only',
  text: 'Totals use amounts from your emails or ones you entered. Nothing is estimated.',
} as const;

const sameDataCard = {
  icon: 'sparkle',
  title: 'Same data as the Trace app',
  text: 'Your subscriptions and total match what the app shows.',
} as const;

type Props = {
  state: ViewState;
  activity: Activity;
  actions: Actions;
  appUrl: string | null;
  /** One subscription's screen (its cancellation). The preview passes sample data. */
  renderDetail: (sub: Subscription, back: () => void, startWith?: string) => ReactNode;
  /** This Chrome's notification switches; absent in previews without them. */
  settingsApi?: SettingsApi;
  /** A subscription that isn't in the list (cancelled, say), for a notification about it. */
  loadSubscription?: (id: string) => Promise<Subscription | null>;
};
/** `startWith`: the card's Cancel was tapped; the screen opens this verified page at once. */
type Nav = { open: (id: string, startWith?: string) => void };

export function SidePanel(props: Props) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [startWith, setStartWith] = useState<string | undefined>(undefined);
  const [settings, setSettings] = useState(false);
  // A subscription opened from a notification that the list doesn't hold (no longer active).
  const [loaded, setLoaded] = useState<Subscription | null>(null);
  const [scrollTo, setScrollTo] = useState<Section_ | null>(null);
  const ready = props.state.kind === 'ready';
  const listed =
    ready && openId
      ? (props.state as Extract<ViewState, { kind: 'ready' }>).subscriptions.find(
          (s) => s.id === openId,
        )
      : undefined;
  const opened = listed ?? (loaded && loaded.id === openId ? loaded : undefined);
  const nav: Nav = {
    open: (id, url) => {
      setStartWith(url);
      setSettings(false);
      setOpenId(id);
    },
  };

  // Notification clicks: a route saved by the background (panel open or opening), or the page's
  // address when Chrome opened this screen in a tab instead.
  useOpenRoute((route) => {
    if (route.view === 'settings') {
      setOpenId(null);
      setSettings(true);
    } else if (route.view === 'subscription') {
      setSettings(false);
      setStartWith(undefined);
      setOpenId(route.id);
    } else {
      setSettings(false);
      setOpenId(null);
      setScrollTo(route.section);
    }
  });

  // A subscription that isn't listed is read on its own (only once the list has loaded).
  const { loadSubscription } = props;
  useEffect(() => {
    if (!openId || !ready || listed || !loadSubscription || loaded?.id === openId) return;
    let live = true;
    void loadSubscription(openId).then((s) => {
      if (!live) return;
      if (s) setLoaded(s);
      else setScrollTo('subscriptions');
    });
    return () => {
      live = false;
    };
  }, [openId, ready, listed, loadSubscription, loaded]);

  useEffect(() => {
    if (!scrollTo || !ready) return;
    const target =
      document.getElementById(`section-${scrollTo}`) ??
      document.getElementById('section-subscriptions');
    target?.scrollIntoView({
      block: 'start',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
    setScrollTo(null);
  }, [scrollTo, ready]);

  const back = () => {
    setOpenId(null);
    setLoaded(null);
  };
  let content: ReactNode;
  if (settings && props.settingsApi)
    content = <NotificationSettings api={props.settingsApi} onBack={() => setSettings(false)} />;
  else if (opened) content = props.renderDetail(opened, back, startWith);
  else content = body(props, nav, props.settingsApi ? () => setSettings(true) : undefined);

  return (
    <div className="surface surface--panel">
      <Glow />
      <main className="content">
        {content}
        <Notice notice={props.activity.notice} onDismiss={props.actions.dismissNotice} />
      </main>
      {bottom(props)}
    </div>
  );
}

/** Follows a route from a notification click once: the saved one if it's fresh, else the address. */
function useOpenRoute(follow: (route: PanelRoute) => void) {
  const followRef = useRef(follow);
  followRef.current = follow;
  useEffect(() => {
    const fromHash = routeFromHash(location.hash);
    if (fromHash) followRef.current(fromHash);
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
    const take = (value: unknown) => {
      const route = freshRoute(value);
      if (!route) return;
      followRef.current(route);
      void chrome.storage.local.remove(OPEN_ROUTE_KEY);
    };
    void chrome.storage.local.get(OPEN_ROUTE_KEY).then((items) => take(items[OPEN_ROUTE_KEY]));
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes[OPEN_ROUTE_KEY]?.newValue)
        take(changes[OPEN_ROUTE_KEY].newValue);
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);
}

function body({ state, activity, actions }: Props, nav: Nav, openSettings?: () => void) {
  const menu: HeaderMenu = {
    onOpenSettings: openSettings,
    onOpenAdmin: actions.openAdmin,
    onSignOut: actions.signOut,
  };

  switch (state.kind) {
    case 'loading':
      return <LogoHeader />;

    case 'not-configured':
      return (
        <>
          <LogoHeader />
          <div className="hero rise">
            <h1 className="display">Setup needed</h1>
            <p className="body">
              This build has no Trace server address. Add the Supabase settings to extension/.env
              and build again.
            </p>
          </div>
        </>
      );

    case 'signed-out':
      return (
        <>
          <LogoHeader />
          <div className="hero rise">
            <h1 className="display">See what your subscriptions cost.</h1>
            <p className="body">
              Trace finds subscriptions in your Gmail and shows your monthly total while you read.
            </p>
          </div>
          <div className="list">
            <InfoCard {...readOnlyCard} index={1} />
            <InfoCard {...realAmountsCard} index={2} />
            <InfoCard {...sameDataCard} index={3} faded />
          </div>
        </>
      );

    case 'error':
      return (
        <>
          {state.user ? (
            <AccountHeader user={state.user} inboxes={null} menu={menu} />
          ) : (
            <LogoHeader />
          )}
          <div className="hero rise">
            <h1 className="display">{state.offline ? 'You’re offline' : 'Couldn’t load Trace'}</h1>
            <p className="body">
              {state.offline
                ? 'Your subscriptions will load when you’re back online.'
                : 'Trace didn’t respond. Your data is safe; try again in a moment.'}
            </p>
          </div>
        </>
      );

    case 'no-gmail':
      return (
        <>
          <AccountHeader user={state.user} inboxes={null} menu={{ onSignOut: actions.signOut }} />
          <div className="hero rise">
            <h1 className="display">Connect Gmail</h1>
            <p className="body">
              Trace looks for receipts, renewals and trials in your inbox. Your monthly total
              appears here once Trace finds a subscription.
            </p>
          </div>
          <div className="list">
            <InfoCard {...readOnlyCard} index={1} />
            <InfoCard {...realAmountsCard} index={2} faded />
          </div>
        </>
      );

    case 'empty': {
      const scanning = state.accounts.some((a) => a.scanning);
      return (
        <>
          <AccountHeader user={state.user} inboxes={null} menu={menu} />
          <div className="hero rise">
            <span className="label label--icon">
              <Icon name="wallet" size={14} /> Monthly spending
            </span>
            <h1 className="display">{scanning ? 'Reading your inbox' : 'No subscriptions yet'}</h1>
            <p className="body">
              {scanning
                ? 'Subscriptions appear here as Trace finds them.'
                : 'None found in your Gmail yet.'}
            </p>
          </div>
          <Inboxes
            accounts={state.accounts}
            otherInboxes={state.otherInboxes ?? 0}
            activity={activity}
            actions={actions}
          />
        </>
      );
    }

    case 'ready': {
      const { spending, subscriptions, detections, accounts } = state;
      const inbox = state.selectedInbox ?? null;
      // Only verified rows are subscriptions here. Uncertain detections stay in the database (for
      // review and labelling) and never appear on this dashboard or in its totals. With an inbox
      // chosen, only what that inbox found (the total is fetched for the same inbox).
      const verified = subscriptions.filter(
        (s) => s.verification.state === 'verified' && inInbox(s, inbox),
      );
      const trials = (state.trials ?? []).filter(
        (t) => inbox == null || t.accountIds.includes(inbox),
      );
      const active = verified.length;
      const r = rise(0);
      return (
        <>
          <AccountHeader
            user={state.user}
            inboxes={null}
            hasNew={detections ? detections.length > 0 : undefined}
            menu={menu}
          />
          {actions.setCurrency && spending && (
            <CurrencySwitch
              current={spending.monthly.currency}
              onPick={actions.setCurrency}
              busy={activity.busy != null}
              rates={state.rates ?? null}
            />
          )}
          <div className={`hero ${r.className}`} style={r.style}>
            <span className="label label--icon">
              <Icon name="wallet" size={14} /> Monthly spending
            </span>
            {spending ? (
              <SpendingAmount monthly={spending.monthly} />
            ) : (
              <p className="display">Total not available</p>
            )}
            {spending?.yearly && <p className="body">{formatMoney(spending.yearly)} a year</p>}
            <p className="body">
              {active} active {active === 1 ? 'subscription' : 'subscriptions'}
              {trials.length > 0 &&
                ` · ${trials.length} free ${trials.length === 1 ? 'trial' : 'trials'}`}
            </p>
            {spending && <UnconvertedNote count={spending.unconvertedCount} />}
            {spending && (
              <RatesNote
                rates={state.rates ?? null}
                display={spending.monthly.currency}
                subs={verified}
              />
            )}
          </div>
          {state.discovery && inbox == null && (
            <DiscoveryMomentCard d={state.discovery} display={spending?.monthly.currency ?? null} rates={state.rates ?? null} />
          )}
          {state.savings && <SavingsPanel savings={state.savings} />}
          <Stats
            items={[
              { label: 'Next 30 days', value: spending ? formatMoney(spending.upcoming30) : '—' },
              { label: 'Active', value: String(active) },
              detections
                ? { label: 'New', value: String(detections.length), dot: detections.length > 0 }
                : { label: 'Free trials', value: String(trials.length) },
            ]}
          />
          {state.discovery && inbox == null && (
            <DiscoveryFigures d={state.discovery} display={spending?.monthly.currency ?? null} rates={state.rates ?? null} />
          )}
          {detections && detections.length > 0 && (
            <Section
              title="New from Gmail"
              subtitle="Check these before they count toward your total."
            >
              {detections.map((d, i) => (
                <DetectionCard
                  key={d.id}
                  item={d}
                  index={i + 1}
                  displayCurrency={spending?.monthly.currency ?? null}
                  rates={state.rates ?? null}
                />
              ))}
            </Section>
          )}
          <RenewalTimeline
            subs={upcomingRenewals(verified, localToday())}
            display={spending?.monthly.currency ?? null}
            rates={state.rates ?? null}
          />
          <PriceIncreases
            rows={(state.priceIncreases ?? []).filter((p) =>
              verified.some((v) => v.id === p.subscriptionId),
            )}
            display={spending?.monthly.currency ?? null}
            rates={state.rates ?? null}
          />
          {verified.length === 0 && (
            <Section id="section-subscriptions" title="Subscriptions" icon="check">
              <p className="body">None verified in this Gmail account yet.</p>
            </Section>
          )}
          {verified.length > 0 && (
            <Section
              id="section-subscriptions"
              title="Subscriptions"
              icon="check"
              subtitle="Verified. Tap one to cancel."
            >
              {verified.map((s, i) => (
                <SubscriptionRow
                  key={s.id}
                  sub={s}
                  index={Math.min(i + 1, 8)}
                  onOpen={() => nav.open(s.id)}
                  cancel={cardCancel(s, state.cardRoutes?.[s.id], nav)}
                  awaitingProof={state.awaitingProof?.includes(s.id) ?? false}
                  displayCurrency={spending?.monthly.currency ?? null}
                  rates={state.rates ?? null}
                />
              ))}
            </Section>
          )}
          {state.discovery && inbox == null && (
            <ForgottenYearly d={state.discovery} display={spending?.monthly.currency ?? null} rates={state.rates ?? null} />
          )}
          <Section id="section-trials" title="Free trials" icon="sparkle">
            {trials.length === 0 ? (
              <p className="body">No active free trials.</p>
            ) : (
              trials.map((t, i) => (
                <TrialRow
                  key={t.id}
                  trial={t}
                  index={i + 1}
                  displayCurrency={spending?.monthly.currency ?? null}
                  rates={state.rates ?? null}
                />
              ))
            )}
          </Section>
          <Inboxes
            accounts={accounts}
            otherInboxes={state.otherInboxes ?? 0}
            activity={activity}
            actions={actions}
            subs={subscriptions.filter((s) => s.verification.state === 'verified')}
          />
        </>
      );
    }
  }
}

/**
 * The card's button, the same rule as the app: Cancel when Trace has a verified page that cancels
 * or manages it directly (it opens at once, in a normal tab of this Chrome profile so the user's own
 * sign-in is used); otherwise Review, which opens the subscription's screen with the steps first.
 * Nothing is marked cancelled until proof. None for one already cancelled or being cancelled.
 */
function cardCancel(s: Subscription, route: CardRoute | undefined, nav: Nav) {
  if (s.autoRenewal.status === 'cancelled' || s.autoRenewal.status === 'cancellation_pending')
    return undefined;
  const button = cardButton(route);
  if (button.kind === 'cancel') {
    return {
      label: button.label,
      automated: true,
      onPress: () => {
        trackLater('cancellation_clicked', {
          subscription_id: s.id,
          surface: 'card',
          route_kind: 'verified',
        });
        nav.open(s.id, button.url);
      },
    };
  }
  return {
    label: button.label,
    automated: false,
    onPress: () => {
      trackLater('review_clicked', { subscription_id: s.id, surface: 'card' });
      nav.open(s.id);
    },
  };
}

function bottom({ state, activity, actions, appUrl }: Props) {
  switch (state.kind) {
    case 'loading':
    case 'not-configured':
      return null;
    case 'signed-out':
      return (
        <BottomAction
          label="Sign in with Google"
          busy={activity.busy === 'sign-in'}
          onClick={actions.signIn}
        />
      );
    case 'error':
      return <BottomAction label="Try again" onClick={actions.retry} />;
    case 'no-gmail':
      return (
        <BottomAction
          label="Connect Gmail account"
          busy={activity.busy === 'gmail'}
          onClick={() => actions.connectGmail({ loginHint: state.user.email })}
        />
      );
    case 'empty':
    case 'ready':
      return <BottomBar sync={state.sync} appUrl={appUrl} />;
  }
}

/**
 * The one Gmail account this extension reads, with its real address (from Gmail), what it is doing,
 * Reconnect when access ended, and Disconnect. More inboxes are added and shown in the Web App.
 */
function Inboxes({
  accounts,
  otherInboxes,
  activity,
  actions,
  subs = [],
}: {
  accounts: GmailAccountList;
  /** The user's other linked inboxes (Web App only). */
  otherInboxes: number;
  activity: Activity;
  actions: Actions;
  /** Verified subscriptions, to say how many each inbox found. */
  subs?: Subscription[];
}) {
  const found = (id: string) => subs.filter((s) => (s.accountIds ?? []).includes(id)).length;
  const ordered = [...accounts].sort(
    (a, b) => Number(a.status === 'connected') - Number(b.status === 'connected'),
  );
  return (
    <Section id="section-inboxes" title="Gmail account" icon="mail">
      {ordered.map((a, i) => (
        <AccountCard
          key={a.id}
          account={a}
          index={i + 1}
          busy={activity.busy === 'gmail'}
          onReconnect={() => actions.connectGmail({ loginHint: a.email })}
          onDisconnect={
            actions.disconnectGmail
              ? (keepData) => actions.disconnectGmail!(a.id, keepData)
              : undefined
          }
          disconnecting={activity.busy === `disconnect:${a.id}`}
          found={found(a.id)}
        />
      ))}
      {otherInboxes > 0 && (
        <p className="note">
          Your other {otherInboxes === 1 ? 'Gmail account is' : `${otherInboxes} Gmail accounts are`}{' '}
          in the full dashboard.
        </p>
      )}
    </Section>
  );
}

/** Verified renewals in the next 7 days, by date, in the display currency (billed amount underneath). */
function RenewalTimeline({
  subs,
  display,
  rates,
}: {
  subs: Subscription[];
  display: string | null;
  rates: Rates | null;
}) {
  if (subs.length === 0) return null;
  return (
    <Section id="section-renewals" title="Next 7 days" icon="calendar">
      <ol className="timeline-list glass">
        {subs.map((s) => (
          <li key={s.id} className="timeline-list__row">
            <span className="timeline-list__date">{formatShortDate(s.nextRenewal!)}</span>
            <span className="timeline-list__name">
              {s.provider}
              <span className="timeline-list__meta">
                {categoryOf(s.provider)}
                {s.interval ? ` · ${BILLED[s.interval]}` : ''}
                {s.renewalBasis === 'estimated' ? ' · estimated date' : ''}
              </span>
            </span>
            <span className="timeline-list__amount">
              {s.price ? <ShownAmount shown={showMoney(s.price, display, rates)} /> : '—'}
            </span>
          </li>
        ))}
      </ol>
    </Section>
  );
}

/** A converted amount with what it was billed as (or why it isn't converted) underneath. */
function ShownAmount({ shown }: { shown: ReturnType<typeof showMoney> }) {
  return (
    <>
      {shown.main}
      {shown.original && <span className="timeline-list__meta">{shown.original}</span>}
    </>
  );
}

/**
 * The display currency, searchable (code, name or symbol): the same list as the Web App, saved on the
 * Trace profile so the Web App and the phone app show the same currency. Changing it never reads
 * Gmail again. Currencies without an exchange rate right now can't be chosen.
 */
function CurrencySwitch({
  current,
  onPick,
  busy,
  rates,
}: {
  current: string | null;
  onPick: (code: string) => void;
  busy: boolean;
  rates: Rates | null;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const options = currencyOptions(rates);
  const found = searchCurrencies(options, query);
  const now = options.find((o) => o.code === current);
  return (
    <div className="currency-picker rise">
      <button
        type="button"
        className="chip chip--on"
        aria-expanded={open}
        disabled={busy}
        onClick={() => setOpen((v) => !v)}
      >
        {current ?? 'USD'}
        {now ? ` · ${now.name}` : ''}
      </button>
      {open && (
        <div className="currency-picker__panel glass" role="dialog" aria-label="Show amounts in">
          <input
            className="field__input"
            type="search"
            placeholder="Search currencies"
            aria-label="Search currencies"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <ul className="currency-picker__list">
            {found.length === 0 && <li className="note">No currency matches.</li>}
            {found.map((o) => (
              <li key={o.code}>
                <button
                  type="button"
                  className={`currency-picker__item ${o.code === current ? 'currency-picker__item--on' : ''}`}
                  aria-pressed={o.code === current}
                  disabled={!o.hasRate || busy}
                  onClick={() => {
                    setOpen(false);
                    setQuery('');
                    if (o.code !== current) onPick(o.code);
                  }}
                >
                  <span className="currency-picker__code">{o.code}</span>
                  <span className="currency-picker__name">{o.name}</span>
                  <span className="currency-picker__symbol">{o.hasRate ? o.symbol : 'No rate'}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}


/** How often a charge recurs, in words, on the 7-day list. */
const BILLED: Record<NonNullable<Subscription['interval']>, string> = {
  week: 'Weekly',
  month: 'Monthly',
  quarter: 'Every 3 months',
  year: 'Annual',
};

/**
 * What cancelling has saved and could save. Confirmed: only cancellations a provider's email (or a
 * confirmed cancellation) proves, each once, at its own monthly amount; "this month" resets on the 1st.
 * Potential is an estimate and says so. All figures come from the server (get_savings_summary).
 */
export function SavingsPanel({ savings }: { savings: Savings }) {
  const money = (amount: number) => formatMoney({ amount, currency: savings.currency });
  if (savings.provenCount === 0 && savings.potentialCount === 0) return null;
  return (
    <div className="savings glass rise">
      <div className="savings__item">
        <span className="label label--icon">
          <Icon name="piggy" size={14} /> Saved this month
        </span>
        <span className="savings__amount">{money(savings.savedThisMonth)}</span>
        <span className="note">
          {savings.savedThisMonthCount > 0
            ? `${savings.savedThisMonthCount} confirmed ${savings.savedThisMonthCount === 1 ? 'cancellation' : 'cancellations'}`
            : 'None confirmed this month'}
          {savings.provenCount > 0 && ` · ${money(savings.savingPerMonth)}/mo in total`}
        </span>
      </div>
      {savings.potentialCount > 0 && (
        <div className="savings__item">
          <span className="label">You could save</span>
          <span className="savings__amount savings__amount--potential">
            {money(savings.potentialPerMonth)}/mo
          </span>
          <span className="note">Estimate · {savings.potentialCount} you can cancel directly</span>
        </div>
      )}
    </div>
  );
}

/**
 * Verified subscriptions whose latest charge is higher than the one before (both in the billed
 * currency, which the percentage compares), shown in the display currency.
 */
function PriceIncreases({
  rows,
  display,
  rates,
}: {
  rows: PriceIncrease[];
  display: string | null;
  rates: Rates | null;
}) {
  if (rows.length === 0) return null;
  return (
    <Section title="Price increases" icon="trendUp">
      <ul className="timeline-list glass">
        {rows.map((p) => (
          <li key={p.subscriptionId} className="timeline-list__row">
            <span className="timeline-list__date">
              {p.chargedOn ? formatShortDate(p.chargedOn) : ''}
            </span>
            <span className="timeline-list__name">
              {p.name}
              <span className="timeline-list__meta">
                {showMoney({ amount: p.previous, currency: p.currency }, display, rates).main} →{' '}
                {showMoney({ amount: p.current, currency: p.currency }, display, rates).main}
                {showMoney({ amount: p.current, currency: p.currency }, display, rates).state === 'unavailable' &&
                  ` · Conversion to ${display} unavailable`}
              </span>
            </span>
            <span className="timeline-list__amount price-up">+{p.percent}%</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** A quiet note when converted amounts use exchange rates older than two days, or none at all. */
export function RatesNote({
  rates,
  display,
  subs,
}: {
  rates: Rates | null;
  display: string | null;
  subs: Subscription[];
}) {
  const converting = subs.some((s) => s.price?.currency && s.price.currency !== display);
  if (!converting || !ratesAreStale(rates, localToday())) return null;
  return (
    <p className="note">
      <Icon name="alert" size={14} />
      {rates?.rateDate
        ? `Rates from ${formatShortDate(rates.rateDate)}`
        : 'Exchange rates unavailable'}
    </p>
  );
}
