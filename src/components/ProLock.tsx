import { useEffect, useRef } from 'react';
import { Icon, type IconName } from './Icon';
import { trackLater } from '../api/analytics';
import { traceAppUrl } from '../lib/config';

/**
 * The Pro lock popup in the extension: a Free user reached a Pro feature. Upgrade opens the Web
 * App's Plans page in a new tab (Paddle's checkout runs there; an extension page can't load it).
 * Nothing here unlocks anything: the server decides, after Paddle's verified payment.
 */
export type ExtensionProFeature = 'renewal_alerts' | 'trial_alerts' | 'price_hike_alerts';

const COPY: Record<ExtensionProFeature, { icon: IconName; title: string; body: string }> = {
  renewal_alerts: {
    icon: 'calendar',
    title: 'Renewal alerts are part of Pro',
    body: 'Pro tells you before a subscription renews, on the dates your emails state, so a charge is never a surprise.',
  },
  trial_alerts: {
    icon: 'sparkle',
    title: 'Trial-ending alerts are part of Pro',
    body: 'Pro tells you before a free trial turns into a paid subscription, while there’s still time to cancel.',
  },
  price_hike_alerts: {
    icon: 'trendUp',
    title: 'Price increase alerts are part of Pro',
    body: 'Pro tells you as soon as an email shows a subscription costs more than before.',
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
      <div ref={card} className="pro-dialog__card glass" role="dialog" aria-modal="true" aria-labelledby="pro-lock-title">
        <span className="pro-dialog__glow" aria-hidden="true" />
        <button type="button" className="icon-button pro-dialog__close" aria-label="Close" onClick={dismiss}>
          <Icon name="close" size={16} />
        </button>
        <div className="pro-dialog__head">
          <span className="pro-dialog__mark" aria-hidden="true">
            <Icon name={copy.icon} size={20} />
          </span>
          <span className="tag pro-dialog__tag">Pro feature</span>
        </div>
        <h2 id="pro-lock-title" className="pro-dialog__title">
          {copy.title}
        </h2>
        <p className="body">{copy.body}</p>
        <p className="body">Pro also connects every Gmail inbox in the full dashboard.</p>
        {price && <p className="pro-dialog__price">{price}</p>}
        <p className="note">Opens Trace’s plans in a new tab. Cancel anytime; your data stays if you go back to Free.</p>
        <div className="pro-dialog__actions">
          <button type="button" className="button button--light button--block" data-autofocus onClick={upgrade}>
            Upgrade to Pro
          </button>
          <button type="button" className="button button--ghost button--block" onClick={dismiss}>
            Maybe later
          </button>
        </div>
      </div>
    </div>
  );
}
