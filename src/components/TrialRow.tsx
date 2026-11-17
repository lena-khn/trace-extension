import type { Trial } from '../api/trials';
import { formatShortDate } from '../lib/date';
import { showMoney } from '../lib/currency';
import { intervalShort, type Rates } from '../lib/money';
import { Icon } from './Icon';
import { rise } from './ui';

const AUTO_RENEWAL: Record<Trial['autoRenewal'], string> = {
  on: 'Converts to paid automatically',
  off: 'Won’t convert to paid',
  cancellation_pending: 'Cancellation pending',
  cancelled: 'Cancelled',
  unknown: 'Whether it converts to paid is unknown',
};

/** When it ends, in words. Only trials with a stated end date are ever shown. */
export function trialEndText(t: Pick<Trial, 'endDate' | 'daysLeft'>): string {
  if (!t.endDate || t.daysLeft == null) return 'End date not stated';
  const on = formatShortDate(t.endDate);
  if (t.daysLeft === 0) return `Ends today (${on})`;
  if (t.daysLeft === 1) return `Ends tomorrow (${on})`;
  return `Ends ${on} · ${t.daysLeft} days left`;
}

/**
 * "After the trial: ≈ €9.20/mo" in the display currency (the email's own amount and currency are
 * kept; without a rate it shows them as stated).
 */
export function afterTrialText(
  after: NonNullable<Trial['afterTrial']>,
  displayCurrency: string | null = null,
  rates: Rates | null = null,
): string {
  const amount = showMoney(after.price, displayCurrency, rates).main;
  return `After the trial: ${amount}${after.interval ? intervalShort(after.interval) : ''}`;
}

export function TrialRow({
  trial,
  index,
  displayCurrency = null,
  rates = null,
}: {
  trial: Trial;
  index: number;
  displayCurrency?: string | null;
  rates?: Rates | null;
}) {
  const r = rise(index);
  const soon = trial.status === 'ending_soon';
  return (
    <div className={`card glass ${r.className}`} style={r.style}>
      <span className="icon-circle" aria-hidden="true">
        {trial.name.charAt(0).toUpperCase()}
      </span>
      <div className="card__text">
        <p className="card__title">
          {trial.name}
          {trial.plan && <span className="card__plan">{trial.plan}</span>}
        </p>
        <p className="card__sub card__sub--one-line">
          <span className={soon ? 'status status--review' : 'status'}>
            <Icon name={soon ? 'alert' : 'sparkle'} size={12} /> {soon ? 'Ending soon' : 'Free trial'}
          </span>
          {' · '}
          {trialEndText(trial)}
        </p>
        {trial.afterTrial && <p className="card__sub card__sub--one-line">{afterTrialText(trial.afterTrial, displayCurrency, rates)}</p>}
        <p className="card__sub card__sub--one-line">{AUTO_RENEWAL[trial.autoRenewal]}</p>
        {trial.startDate && <p className="card__sub card__sub--one-line">Started {formatShortDate(trial.startDate)}</p>}
        {trial.account && <p className="card__sub card__sub--one-line">{trial.account}</p>}
      </div>
    </div>
  );
}
