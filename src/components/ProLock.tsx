import { useEffect, useRef } from 'react';
import { Icon, type IconName } from './Icon';
import { LogoMark } from './ui';
import { trackLater } from '../api/analytics';
import { traceAppUrl } from '../lib/config';

/**
 * The Pro lock popup in the extension: a Free user reached a Pro feature. Same look as the Web
 * App's: floating example bubbles around the Trace mark, a title, three benefits, one pill button.
 * Upgrade opens the Web App's Plans page in a new tab (Paddle's checkout runs there; an extension
 * page can't load it). Nothing here unlocks anything: the server decides, after a verified payment.
 */
export type ExtensionProFeature = 'renewal_alerts' | 'trial_alerts' | 'price_hike_alerts';

type Chip = { text: string; icon?: IconName; solid?: boolean };

/** The bubbles are examples of what the feature does, never the user's data. */
const COPY: Record<
  ExtensionProFeature,
  { title: string; body: string; points: { icon: IconName; text: string }[]; chips: Chip[] }
> = {
  renewal_alerts: {
    title: 'Know before you’re charged',
    body: 'Renewal alerts are part of Pro.',
    points: [
      { icon: 'calendar', text: 'A reminder before every renewal' },
      { icon: 'bell', text: 'At your time, on the days you choose' },
      { icon: 'mail', text: 'Every Gmail inbox, in the full dashboard' },
    ],
    chips: [
      { text: 'Renews tomorrow', icon: 'calendar', solid: true },
      { text: 'On it.' },
      { text: 'Reminder at 9:00', icon: 'bell' },
      { text: 'Cancel in time', solid: true },
      { text: 'Every inbox' },
    ],
  },
  trial_alerts: {
    title: 'Never pay for a forgotten trial',
    body: 'Trial-ending alerts are part of Pro.',
    points: [
      { icon: 'sparkle', text: 'A heads-up before a trial turns paid' },
      { icon: 'calendar', text: 'On the end date your emails state' },
      { icon: 'mail', text: 'Every Gmail inbox, in the full dashboard' },
    ],
    chips: [
      { text: 'Trial ends in 2 days', icon: 'sparkle', solid: true },
      { text: 'On it.' },
      { text: 'Cancel before it’s paid', icon: 'check' },
      { text: 'Heads-up sent', solid: true },
      { text: 'Every inbox' },
    ],
  },
  price_hike_alerts: {
    title: 'Catch every price increase',
    body: 'Price increase alerts are part of Pro.',
    points: [
      { icon: 'trendUp', text: 'An alert when a price goes up' },
      { icon: 'tag', text: 'The old and new price side by side' },
      { icon: 'mail', text: 'Every Gmail inbox, in the full dashboard' },
    ],
    chips: [
      { text: 'Price went up', icon: 'trendUp', solid: true },
      { text: 'New price spotted' },
      { text: 'Heads-up sent', icon: 'bell' },
      { text: 'Decide before you pay', solid: true },
      { text: 'Old vs new price' },
    ],
  },
};

export function ProLock({
  feature,
  price,
  onClose,
}: {
  feature: ExtensionProFeature;
  /** "$10/month or $96/year" from the server; null when it couldn't be read. */
  price: string | null;
  onClose: () => void;
}) {
  const copy = COPY[feature];
  const card = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    trackLater('pro_prompt_shown', { feature, kind: 'lock' });
    const before = document.activeElement as HTMLElement | null;
    card.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      before?.focus?.();
    };
    // Once per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function dismiss() {
    trackLater('pro_prompt_dismissed', { feature, kind: 'lock' });
    closeRef.current();
  }

  function upgrade() {
    trackLater('pro_upgrade_clicked', { feature, kind: 'lock' });
    const url = `${traceAppUrl.replace(/\/+$/, '')}/#/plans`;
    if (typeof chrome !== 'undefined' && chrome.tabs?.create) void chrome.tabs.create({ url, active: true });
    else window.open(url, '_blank', 'noopener');
    closeRef.current();
  }

  return (
    <div className="pro-dialog" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && dismiss()}>
      <div ref={card} className="pro-dialog__card" role="dialog" aria-modal="true" aria-labelledby="pro-lock-title">
        <button type="button" className="pro-dialog__close" aria-label="Close" onClick={dismiss}>
          <Icon name="close" size={14} />
        </button>

        <div className="pro-hero" aria-hidden="true">
          <span className="pro-hero__halo" />
          {copy.chips.map((c, i) => (
            <span key={c.text} className={`pro-hero__chip pro-hero__chip--${i} ${c.solid ? 'pro-hero__chip--solid' : ''}`}>
              {c.icon && <Icon name={c.icon} size={12} />}
              {c.text}
            </span>
          ))}
          <span className="pro-hero__orb">
            <LogoMark size="popup" />
          </span>
        </div>

        <div className="pro-dialog__text">
          <h2 id="pro-lock-title" className="pro-dialog__title">
            {copy.title}
          </h2>
          <p className="pro-dialog__lead">
            {copy.body}
            {price ? ` ${price}.` : ''}
          </p>
        </div>

        <ul className="pro-dialog__points">
          {copy.points.map((p, i) => (
            <li key={p.text} style={{ animationDelay: `calc(var(--stagger) * ${i + 3})` }}>
              <span className={`pro-dialog__blob pro-dialog__blob--${i % 3}`} aria-hidden="true">
                <Icon name={p.icon} size={15} />
              </span>
              <span>{p.text}</span>
            </li>
          ))}
        </ul>

        <div className="pro-dialog__actions">
          <button type="button" className="button button--light button--block pro-dialog__cta" data-autofocus onClick={upgrade}>
            Upgrade to Pro
          </button>
          <button type="button" className="pro-dialog__later" onClick={dismiss}>
            Maybe later
          </button>
          <p className="pro-dialog__fine">Opens Trace’s plans in a new tab. Cancel anytime; your data stays.</p>
        </div>
      </div>
    </div>
  );
}
