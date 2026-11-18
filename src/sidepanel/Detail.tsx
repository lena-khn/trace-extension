import { cancelKind, statusLabel, type Overview } from '../api/cancellation';
import type { RunOutcome } from '../cancel/contract';
import { reviewReasonText } from '../cancel/decide';
import { Icon } from '../components/Icon';
import { Button, Section, SubscriptionRow } from '../components/ui';
import { formatShortDate } from '../lib/date';
import { useCancellation } from '../sync/useCancellation';
import type { Subscription } from '../types';
import { EditSubscription, type PlanEdit } from '../components/EditSubscription';
import { savePlanEdit } from '../api/data';

const IN_PROGRESS = new Set(['initiated', 'submitted', 'pending', 'action_required']);

/** How an automated run ended, for the user. Every stop offers the official page instead. */
export function outcomeText(
  outcome: RunOutcome,
  name: string,
): { title: string; body: string; ok: boolean } {
  switch (outcome) {
    case 'merchant_confirmed':
      return {
        title: `${name} showed its cancellation screen`,
        body: `Trace marks it cancelled when ${name}'s confirmation email arrives.`,
        ok: true,
      };
    case 'user_stopped':
      return {
        title: 'Stopped',
        body: 'Nothing was cancelled. Your subscription is unchanged.',
        ok: false,
      };
    case 'login_required':
    case 'login_failed':
      return {
        title: `Not signed in to ${name}`,
        body: `Sign in on ${name}'s page, then finish there.`,
        ok: false,
      };
    case 'mfa_required':
    case 'captcha_required':
      return {
        title: `${name} needs you to check it's you`,
        body: `Trace doesn't do that for you. Finish on ${name}'s page.`,
        ok: false,
      };
    case 'wrong_account':
    case 'subscription_not_found':
      return {
        title: 'This plan isn’t on that account',
        body: `The ${name} account in this browser doesn't show this subscription. Nothing was changed.`,
        ok: false,
      };
    case 'tab_closed':
      return {
        title: 'The tab was closed',
        body: 'Nothing more was done. You can start again.',
        ok: false,
      };
    case 'confirmation_missing':
      return {
        title: `${name} didn't confirm`,
        body: `Check ${name}'s page to see whether it's cancelled. Trace keeps watching your email.`,
        ok: false,
      };
    default:
      return {
        title: 'Automatic cancel stopped',
        body: `${name}'s page wasn't what Trace expected, so it stopped. Finish on ${name}'s page.`,
        ok: false,
      };
  }
}

export type CancellationControls = ReturnType<typeof useCancellation>;

/** Loads the real cancellation state for one subscription. */
export function Detail({
  sub,
  onBack,
  onChanged,
  startWith,
}: {
  sub: Subscription;
  onBack: () => void;
  onChanged: () => void;
  /** The card's Cancel: open this verified page at once. */
  startWith?: string;
}) {
  return (
    <DetailView
      sub={sub}
      onBack={onBack}
      c={useCancellation(sub.id, onChanged, startWith)}
      onEdit={async (change) => {
        await savePlanEdit(sub.id, change);
        onChanged();
      }}
    />
  );
}

/** Pure view: the design preview passes sample controls. */
export function DetailView({
  sub,
  onBack,
  c,
  onEdit,
}: {
  sub: Subscription;
  onBack: () => void;
  c: CancellationControls;
  /** Saves a plan, price or period change (absent in the design preview). */
  onEdit?: (change: PlanEdit) => Promise<void>;
}) {
  const { overview, decision, phase, busy } = c.state;

  return (
    <>
      <button type="button" className="back" onClick={onBack}>
        <Icon name="arrowLeft" size={16} />
        Subscriptions
      </button>
      <SubscriptionRow sub={sub} index={0} />
      {onEdit && <EditSubscription key={sub.id} sub={sub} onSave={onEdit} />}
      <Section
        title="Cancel"
        subtitle="Trace never marks it cancelled until the merchant confirms."
      >
        <div className="panel glass rise">{body()}</div>
      </Section>
    </>
  );

  function body() {
    if (phase.kind === 'loading') return <p className="body">Loading…</p>;
    if (phase.kind === 'error')
      return (
        <>
          <p className="body">{phase.message}</p>
          <Button variant="ghost" onClick={() => void c.load()}>
            Try again
          </Button>
        </>
      );
    if (!overview || !decision) return null;
    const name = overview.route.name || overview.name;
    const op = overview.operation;

    if (phase.kind === 'running')
      return (
        <>
          <p className="panel__title">
            <span className="spinner" aria-hidden="true" /> {phase.progress}
          </p>
          <p className="body">
            {phase.signIn
              ? `Sign in on ${name}'s tab. Trace never sees your password.`
              : `It runs in a ${name} tab you can watch. Close the tab to stop.`}
          </p>
        </>
      );

    if (phase.kind === 'final')
      return (
        <>
          <p className="panel__title">
            Cancel {overview.name}
            {overview.plan ? ` ${overview.plan}` : ''}?
          </p>
          <p className="body">{impact(overview, sub.renewalBasis === 'estimated')}</p>
          <div className="panel__actions">
            <Button variant="danger" onClick={() => c.answerFinal(true)}>
              Cancel subscription
            </Button>
            <Button variant="ghost" onClick={() => c.answerFinal(false)}>
              Keep it
            </Button>
          </div>
        </>
      );

    if (phase.kind === 'ran') {
      const t = outcomeText(phase.outcome, name);
      return (
        <>
          <p className={`panel__title${t.ok ? '' : ' panel__title--warn'}`}>{t.title}</p>
          <p className="body">{t.body}</p>
          {!t.ok && overview.route.url && (
            <Button variant="ghost" onClick={c.openRoute}>
              Open {name}
            </Button>
          )}
        </>
      );
    }

    if (
      overview.blocked === 'already_cancelled' ||
      op?.status === 'confirmed' ||
      op?.status === 'access_ending'
    )
      return (
        <>
          <p className="panel__title">Cancelled</p>
          <p className="body">
            {op?.accessEndDate
              ? `Access continues until ${formatShortDate(op.accessEndDate)}.`
              : `${name} confirmed it.`}
          </p>
        </>
      );

    if (op && op.status === 'verification_pending')
      return (
        <>
          <p className="panel__title">{statusLabel(op)}</p>
          <p className="body">
            {overview.canVerify
              ? `Trace marks it cancelled when ${name}'s confirmation email arrives.`
              : `Trace can't check this one by email. Look for ${name}'s confirmation.`}
          </p>
        </>
      );

    if (op && IN_PROGRESS.has(op.status))
      return (
        <>
          <p className="panel__title">{statusLabel(op)}</p>
          <p className="body">Finish on {name}'s page, then tell Trace.</p>
          <div className="panel__actions">
            <Button variant="light" busy={busy} onClick={() => void c.finished()}>
              I’ve finished
            </Button>
            <Button variant="ghost" onClick={c.openRoute}>
              Open {name}
            </Button>
          </div>
          <button type="button" className="link" onClick={() => void c.keep()}>
            Keep my subscription
          </button>
        </>
      );

    if (phase.kind === 'confirm')
      return (
        <>
          <p className="panel__title">Before you go to {name}</p>
          <ul className="facts">
            <li>{impact(overview, sub.renewalBasis === 'estimated')}</li>
            <li>
              {overview.route.official
                ? `${name}'s official page opens in a new tab, and you finish there.`
                : `Trace has no verified page for ${name}, so this opens a web search.`}
            </li>
            <li>
              You can still be charged until {name} confirms. Trace watches your email for it.
            </li>
          </ul>
          <div className="panel__actions">
            <Button variant="light" busy={busy} onClick={() => void c.continueReview()}>
              Continue to {overview.route.official ? name : 'search'}
            </Button>
          </div>
        </>
      );

    // Ready: one of the two buttons.
    if (overview.blocked === 'auto_renew_off')
      return (
        <p className="body">
          Auto-renewal already looks off, so it shouldn't renew. Check with {name} to be sure.
        </p>
      );

    if (decision.kind === 'cancel')
      return (
        <>
          <p className="body">
            Trace opens {name} in a tab you can watch, checks it's this plan, and asks you before
            the last step.
          </p>
          <Button variant="danger" busy={busy} onClick={c.startCancel}>
            Cancel
          </Button>
        </>
      );

    // A verified direct page: Cancel opens it (new tab) and keeps this cancellation here.
    if (cancelKind(overview.route) === 'cancel')
      return (
        <>
          <p className="body">
            Cancel opens {name}'s official cancellation page. Finish there; Trace marks it cancelled
            only when {name} confirms.
          </p>
          <Button
            variant="danger"
            busy={busy}
            onClick={() => void c.openVerified(overview.route.url)}
          >
            Cancel
          </Button>
        </>
      );

    // Review: no verified page that cancels it directly (a help article, a stale route, or none).
    // The user reads the steps and confirms before Trace opens the page (startReview → confirm).
    return (
      <>
        <p className="body">
          {overview.route.official
            ? `Trace has ${name}'s official help page, not one that cancels it directly. Review the steps, then finish on ${name}'s page; Trace marks it cancelled only when ${name} confirms.`
            : `Trace has no verified cancellation page for ${name} yet. Review what to do, then search for its cancellation page.`}
        </p>
        {overview.route.steps.length > 0 && (
          <ol className="steps">
            {overview.route.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        )}
        <Button variant="ghost" busy={busy} onClick={() => void c.startReview()}>
          Review
        </Button>
      </>
    );
  }
}

/** estimated: the date is a year after the last yearly payment (no email states it), and says so. */
function impact(o: Overview, estimated = false): string {
  if (o.route.accessUntilPeriodEnd && o.nextRenewal)
    return estimated
      ? `${o.route.name || o.name} says you keep access until your paid period ends (estimated ${formatShortDate(o.nextRenewal)}).`
      : `${o.route.name || o.name} says you keep access until ${formatShortDate(o.nextRenewal)}.`;
  if (o.route.accessUntilPeriodEnd)
    return `${o.route.name || o.name} says you keep access until your paid period ends.`;
  return `Check with ${o.route.name || o.name} when your access ends.`;
}
