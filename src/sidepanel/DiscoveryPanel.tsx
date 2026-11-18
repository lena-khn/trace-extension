import { useEffect, useState } from 'react';
import { markDiscoverySeen, momentFeatures, type Discovery } from '../api/discovery';
import { trackLater } from '../api/analytics';
import { supabase } from '../api/supabase';
import { Icon } from '../components/Icon';
import { Button, Section, Stats } from '../components/ui';
import { traceAppUrl } from '../lib/config';
import { showMoney } from '../lib/currency';
import { formatShortDate } from '../lib/date';
import type { Rates } from '../lib/money';

/**
 * Subscription discovery in the side panel (get_discovery_summary, migration 20261119120000): the
 * one-time summary after the first full scan, monthly and yearly figures, and the yearly plans
 * people forget. Every figure is the server's; on Free the server sends only the first upcoming
 * yearly renewal, the others as a count and a total.
 */

type Props = { d: Discovery; display: string | null; rates: Rates | null };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function money(d: Discovery, amount: number, display: string | null, rates: Rates | null): string {
  const s = showMoney({ amount, currency: d.currency }, display ?? d.currency, rates);
  return s.state === 'unavailable' ? '—' : s.main;
}

/** The Web App's Plans page, in a new tab (as the Pro lock does). */
function openPlans(source: string) {
  trackLater('pro_upgrade_clicked', { kind: source });
  const url = `${(traceAppUrl ?? '').replace(/\/+$/, '')}/plans?source=${source}`;
  if (typeof chrome !== 'undefined' && chrome.tabs?.create) void chrome.tabs.create({ url, active: true });
  else window.open(url, '_blank', 'noopener');
}

/** Paid features the plan includes, from the server (plan_limits), only those that work today. */
function usePaidFeatures(enabled: boolean): string[] {
  const [features, setFeatures] = useState<string[]>([]);
  useEffect(() => {
    if (!enabled || !supabase) return;
    let live = true;
    void supabase
      .from('plan_limits')
      .select('tier, features')
      .then(({ data }) => {
        const paid = ((data ?? []) as { tier: string; features: string[] }[]).find((r) => r.tier === 'paid');
        if (live) setFeatures(momentFeatures(paid?.features ?? []));
      });
    return () => {
      live = false;
    };
  }, [enabled]);
  return features;
}

/**
 * The one-time summary, as a card at the top of the panel. Recorded as seen on the server when it
 * shows, so neither the extension nor the Web App shows it again.
 */
export function DiscoveryMomentCard({ d, display, rates }: Props) {
  const [open, setOpen] = useState(d.showMoment);
  const offerPro = d.tier === 'free' && d.total.count > 0;
  const features = usePaidFeatures(open && offerPro);
  useEffect(() => {
    if (d.showMoment) void markDiscoverySeen();
  }, [d.showMoment]);
  if (!open) return null;
  const m = (amount: number) => money(d, amount, display, rates);
  const found = d.total.count > 0;
  return (
    <section className="moment glass rise" aria-labelledby="moment-title">
      <h2 id="moment-title" className="moment__title">
        {found ? 'You found your hidden subscriptions' : 'No verified subscriptions yet'}
      </h2>
      {found ? (
        <>
          <ul className="moment__facts">
            <li>
              <strong>{d.monthly.count}</strong> monthly {d.monthly.count === 1 ? 'subscription' : 'subscriptions'}
            </li>
            <li>
              <strong>{d.yearly.count}</strong> yearly {d.yearly.count === 1 ? 'subscription' : 'subscriptions'}
            </li>
            <li>
              <strong>{m(d.monthly.amount)}</strong> in monthly recurring spending
            </li>
            <li>
              <strong>{m(d.yearly.amount)}</strong> in yearly subscriptions
            </li>
            <li>
              <strong>{m(d.total.annual)}</strong> a year for all your subscriptions
            </li>
          </ul>
          <p className="body">Some subscriptions renew only once a year. Trace helps you remember them before the next charge.</p>
        </>
      ) : (
        <p className="body">
          Trace finished reading your inbox and didn’t find a subscription it could verify.{' '}
          {d.needsReview > 0
            ? 'Some it found need a quick review before they count.'
            : 'New receipts are read as they arrive.'}
        </p>
      )}
      {offerPro && (
        <div className="moment__pro">
          <p className="moment__pro-title">You found your subscriptions. Now make sure you never forget them.</p>
          <p className="note">Trace Pro helps monitor upcoming renewals, forgotten yearly charges, price increases, and more.</p>
          {features.length > 0 && (
            <ul className="moment__perks">
              {features.map((f) => (
                <li key={f}>
                  <Icon name="check" size={12} /> {f}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="moment__actions">
        {offerPro && (
          <Button variant="light" small onClick={() => openPlans('discovery')}>
            See Pro
          </Button>
        )}
        <Button variant={offerPro ? 'ghost' : 'light'} small onClick={() => setOpen(false)}>
          {offerPro ? 'Not now' : 'Done'}
        </Button>
      </div>
    </section>
  );
}

/** Monthly and yearly counts and spending, a year in total, and yearly renewals coming up. */
export function DiscoveryFigures({ d, display, rates }: Props) {
  if (d.total.count === 0) return null;
  const m = (amount: number) => money(d, amount, display, rates);
  return (
    <Section id="section-monthly-yearly" title="Monthly and yearly" icon="wallet">
      <Stats
        items={[
          { label: 'Monthly plans', value: String(d.monthly.count) },
          { label: 'Yearly plans', value: String(d.yearly.count) },
          { label: 'A year, all', value: m(d.total.annual) },
        ]}
      />
      <p className="note">
        {m(d.monthly.amount)} a month on monthly plans · {m(d.yearly.amount)} a year on yearly plans ({m(d.yearly.monthlyEquivalent)}
        /mo)
      </p>
      {d.upcomingYearly.count > 0 && (
        <p className="note">
          {plural(d.upcomingYearly.count, 'yearly renewal', 'yearly renewals')} in the next {d.upcomingYearly.windowDays} days:{' '}
          {m(d.upcomingYearly.amount)}
        </p>
      )}
      {d.other.count > 0 && <p className="note">Includes {plural(d.other.count, 'weekly or quarterly plan', 'weekly or quarterly plans')}.</p>}
      {d.total.unconverted > 0 && (
        <p className="note">{plural(d.total.unconverted, 'subscription', 'subscriptions')} not in these totals: no exchange rate.</p>
      )}
    </Section>
  );
}

/** Verified yearly plans, the soonest renewal first; an estimated date always says so. */
export function ForgottenYearly({ d, display, rates }: Props) {
  const fy = d.forgottenYearly;
  if (fy.totalCount === 0) return null;
  const hidden = d.tier === 'free' ? fy.hiddenCount : 0;
  const hiddenTotal = fy.hiddenAmount != null ? money(d, fy.hiddenAmount, display, rates) : null;
  return (
    <Section id="section-yearly" title="Forgotten yearly subscriptions" icon="calendar" subtitle="They renew once a year, so they are easy to forget.">
      {fy.rows.length > 0 && (
        <ol className="timeline-list glass">
          {fy.rows.map((row) => {
            const price = showMoney({ amount: row.price, currency: row.currency }, display, rates);
            return (
              <li key={row.id} className="timeline-list__row">
                <span className="timeline-list__date">{row.nextRenewal ? formatShortDate(row.nextRenewal) : '—'}</span>
                <span className="timeline-list__name">
                  {row.name}
                  <span className="timeline-list__meta">
                    {row.basis === 'estimated' ? 'Estimated · ' : ''}
                    {row.daysUntil != null && row.daysUntil >= 0 ? `in ${row.daysUntil} ${row.daysUntil === 1 ? 'day' : 'days'}` : 'no date'}
                    {row.lastPayment ? ` · last paid ${formatShortDate(row.lastPayment)}` : ''}
                  </span>
                </span>
                <span className="timeline-list__amount">{price.main}/yr</span>
              </li>
            );
          })}
        </ol>
      )}
      {hidden > 0 && (
        <p className="note moment__gate">
          {plural(hidden, 'more yearly plan', 'more yearly plans')}
          {hiddenTotal && hiddenTotal !== '—' ? ` · ${hiddenTotal} a year` : ''} ·{' '}
          <button type="button" className="link" onClick={() => openPlans('yearly_renewals')}>
            See all with Pro
          </button>
        </p>
      )}
    </Section>
  );
}
