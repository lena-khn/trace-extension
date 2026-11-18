import { Icon } from './Icon';
import { ALERT_COPY, type ClaimedAlert } from '../api/featureAlerts';

/**
 * A Premium feature alert in the popup: a compact card with a title, one benefit sentence, a small
 * Pro label, a subtle Upgrade link and a close control. It sits in the popup's column, so it never
 * covers anything and the popup simply grows a little.
 */
export function FeatureAlertCard({
  alert,
  onClose,
  onUpgrade,
}: {
  alert: ClaimedAlert;
  onClose: () => void;
  onUpgrade: () => void;
}) {
  const copy = ALERT_COPY[alert.feature];
  const titleId = `feature-alert-${alert.id}`;
  return (
    <aside className="feature-alert glass" role="status" aria-live="polite" aria-labelledby={titleId}>
      <span className="feature-alert__icon" aria-hidden="true">
        <Icon name={copy.icon} size={14} />
      </span>
      <div className="feature-alert__text">
        <span className="feature-alert__head">
          <span className="feature-alert__title" id={titleId}>
            {copy.title}
          </span>
          <span className="tag feature-alert__badge">Pro</span>
        </span>
        <span className="feature-alert__body">{copy.body}</span>
        <button type="button" className="feature-alert__link" onClick={onUpgrade}>
          Upgrade <Icon name="arrowRight" size={12} />
        </button>
      </div>
      <button type="button" className="feature-alert__close" aria-label="Close" onClick={onClose}>
        <Icon name="close" size={14} />
      </button>
    </aside>
  );
}
