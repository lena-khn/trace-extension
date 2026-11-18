import type { CardRoute } from '../api/cancellation';
import type { PriceIncrease, Savings } from '../api/data';
import type { Trial } from '../api/trials';
import type { Discovery } from '../api/discovery';
import type { Rates } from '../lib/money';
import type {
  GmailAccount,
  SpendingSummary,
  Subscription,
  SyncStatus,
  TraceUser,
  ViewState,
} from '../types';

export type Loaded = {
  accounts: GmailAccount[];
  spending: SpendingSummary | null;
  subscriptions: Subscription[];
  /** Null when rates couldn't be loaded: amounts stay in their own currency. */
  rates?: Rates | null;
  /** Each subscription's cancellation button (get_cancellation_routes). */
  cardRoutes?: Record<string, CardRoute>;
  /** Active free trials (api/trials.ts). */
  trials?: Trial[];
  /** Subscriptions whose cancellation waits for the provider's email (api/cancellation.ts). */
  awaitingProof?: string[];
  /** Money saved (confirmed) and potential savings; null on an older backend. */
  savings?: Savings | null;
  /** Verified price increases. */
  priceIncreases?: PriceIncrease[];
  /** Monthly and yearly figures and the yearly list (get_discovery_summary); null when not shown. */
  discovery?: Discovery | null;
  /** The user's other linked inboxes, which only the Web App shows. */
  otherInboxes?: number;
  at: string;
};

export type ViewInput = {
  configured: boolean;
  /** Undefined while the stored session is being read. */
  user: TraceUser | null | undefined;
  data: Loaded | null;
  loading: boolean;
  failed: boolean;
  offline: boolean;
  /** Reading the saved session took too long: offer Try again instead of loading forever. */
  sessionStuck?: boolean;
  /** The inbox the dashboard is filtered to; null or undefined: all inboxes. */
  selectedInbox?: string | null;
};

/** Picks what to show. Pure, so every state is testable without Chrome or the backend. */
export function deriveView(input: ViewInput): ViewState {
  const { user, data } = input;
  if (!input.configured) return { kind: 'not-configured' };
  if (user === undefined)
    return input.sessionStuck
      ? { kind: 'error', user: null, offline: input.offline }
      : { kind: 'loading' };
  if (user === null) return { kind: 'signed-out' };

  // Data from earlier stays on screen through a failed refresh; the sync bar says it's stale.
  if (!data) {
    if (input.failed || input.offline) return { kind: 'error', user, offline: input.offline };
    return { kind: 'loading' };
  }

  const sync: SyncStatus = input.offline
    ? { state: 'offline' }
    : input.loading
      ? { state: 'syncing' }
      : { state: 'synced', at: data.at };

  if (data.accounts.length === 0 && data.subscriptions.length === 0)
    return { kind: 'no-gmail', user };
  // Only verified subscriptions and active trials are shown; uncertain rows never fill the dashboard.
  const shown =
    data.subscriptions.filter((x) => x.verification.state === 'verified').length +
    (data.trials?.length ?? 0);
  const otherInboxes = data.otherInboxes ?? 0;
  if (shown === 0) return { kind: 'empty', user, accounts: data.accounts, otherInboxes, sync };
  return {
    kind: 'ready',
    user,
    accounts: data.accounts,
    spending: data.spending,
    subscriptions: data.subscriptions,
    rates: data.rates ?? null,
    cardRoutes: data.cardRoutes ?? {},
    trials: data.trials ?? [],
    awaitingProof: data.awaitingProof ?? [],
    savings: data.savings ?? null,
    priceIncreases: data.priceIncreases ?? [],
    discovery: data.discovery ?? null,
    selectedInbox: input.selectedInbox ?? null,
    otherInboxes,
    sync,
  };
}
