import { useState } from 'react';
import type { BillingInterval, Subscription } from '../types';
import { Button } from './ui';

// Edit a subscription in the extension: plan, price and billing period, exactly what the app's
// "Change your plan" saves (src/lib/subscriptions.ts changePlan), on the same row. The app hears the
// change through Realtime. The currency stays as the emails state it.

export type PlanEdit = {
  plan: string | null;
  price: number;
  period: 'weekly' | 'monthly' | 'quarterly' | 'yearly';
};

const PERIODS: { value: PlanEdit['period']; label: string; interval: BillingInterval }[] = [
  { value: 'weekly', label: 'Every week', interval: 'week' },
  { value: 'monthly', label: 'Every month', interval: 'month' },
  { value: 'quarterly', label: 'Every 3 months', interval: 'quarter' },
  { value: 'yearly', label: 'Every year', interval: 'year' },
];

/** What is wrong with the form, or the change to save. */
export function validateEdit(form: {
  plan: string;
  price: string;
  period: string;
}): { error: string } | { change: PlanEdit } {
  const price = Number(form.price.replace(/,/g, '').trim());
  if (!form.price.trim() || !Number.isFinite(price) || price < 0)
    return { error: 'Enter the price as a number, like 9.99.' };
  if (price > 1_000_000_000) return { error: 'That price is too large.' };
  if (form.plan.trim().length > 60) return { error: 'Keep the plan name under 60 characters.' };
  const period = PERIODS.find((p) => p.value === form.period)?.value;
  if (!period) return { error: 'Choose how often it is billed.' };
  return {
    change: { plan: form.plan.trim() || null, price: Math.round(price * 100) / 100, period },
  };
}

export function EditSubscription({
  sub,
  onSave,
}: {
  sub: Subscription;
  onSave: (change: PlanEdit) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState(sub.plan ?? '');
  const [price, setPrice] = useState(sub.price ? String(sub.price.amount) : '');
  const [period, setPeriod] = useState(
    PERIODS.find((p) => p.interval === sub.interval)?.value ?? '',
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  if (!open) {
    return (
      <div className="edit">
        {saved && <p className="body">Saved. The app shows the change too.</p>}
        <Button
          variant="ghost"
          small
          onClick={() => {
            setOpen(true);
            setSaved(false);
          }}
        >
          Edit plan, price or period
        </Button>
      </div>
    );
  }

  const submit = async () => {
    const result = validateEdit({ plan, price, period });
    if ('error' in result) return setError(result.error);
    setBusy(true);
    setError(null);
    try {
      await onSave(result.change);
      setOpen(false);
      setSaved(true);
    } catch {
      setError('The change could not be saved. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="edit panel glass"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <label className="field">
        <span className="field__label">Plan</span>
        <input
          className="field__input"
          value={plan}
          maxLength={60}
          onChange={(e) => setPlan(e.target.value)}
          placeholder="Premium"
        />
      </label>
      <label className="field">
        <span className="field__label">
          Price{sub.price?.currency ? ` (${sub.price.currency})` : ''}
        </span>
        <input
          className="field__input"
          inputMode="decimal"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          placeholder="9.99"
        />
      </label>
      <label className="field">
        <span className="field__label">Billed</span>
        <select className="field__input" value={period} onChange={(e) => setPeriod(e.target.value)}>
          <option value="" disabled>
            Choose
          </option>
          {PERIODS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      {error && <p className="field__error">{error}</p>}
      <div className="edit__actions">
        <Button variant="ghost" small onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button variant="light" small busy={busy} onClick={() => void submit()}>
          Save
        </Button>
      </div>
    </form>
  );
}
