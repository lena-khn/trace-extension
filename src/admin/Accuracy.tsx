import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
  ACCURACY_FIELDS,
  reportProblem,
  shownRate,
  type AccuracyField,
  type AccuracyGroup,
  type AccuracyMetric,
  type AccuracyReport,
  type AccuracySplit,
  type Evaluation,
} from '../api/admin';
import { fmt, when } from './format';
import { LineChart } from './LineChart';

// Detection Accuracy: production's verdicts scored against emails a person labelled
// (scripts/accuracy-report.ts makes the report on the owner's computer; it holds counts only).
// A rate is shown only when enough verified emails stand behind it; otherwise it says
// "Insufficient verified data". The 98% precision goal is shown as a target, never as a result.

export type AccuracyApi = {
  fetchEvaluations: () => Promise<Evaluation[] | null>;
  recordEvaluation: (report: AccuracyReport) => Promise<string>;
  deleteEvaluation: (id: string) => Promise<void>;
};

const SPLITS: { key: AccuracySplit; label: string; note: string }[] = [
  { key: 'test', label: 'Test', note: 'Inboxes held out: no rule or model was tuned on them. The headline result.' },
  { key: 'validation', label: 'Validation', note: 'Inboxes used only to choose settings, never to write rules.' },
  { key: 'train', label: 'Train', note: 'Inboxes rules were written from. Expect these to look better than real use.' },
  { key: 'all', label: 'All', note: 'Every verified email, including the training inboxes.' },
];

const FIELD_LABELS: Record<AccuracyField, string> = {
  merchant: 'Merchant',
  amount: 'Amount',
  currency: 'Currency',
  interval: 'Billing interval',
  next_renewal: 'Renewal date',
  trial_end: 'Trial end date',
};

const pct = (v: number | null) => (v == null ? '—' : `${(v * 100).toFixed(1)}%`);
const range = (m: AccuracyMetric) => (m.low != null && m.high != null ? `95% range ${pct(m.low)}–${pct(m.high)}` : null);

function MetricCard({ label, m, min, extra }: { label: string; m: AccuracyMetric; min: number; extra?: string }) {
  const shown = shownRate(m);
  return (
    <div className={`stat glass ${shown ? '' : 'stat--off'}`}>
      <span className="stat__label">{label}</span>
      <span className="stat__value">{shown ?? 'Insufficient verified data'}</span>
      <span className="stat__note">
        {shown ? `${fmt(m.num)} of ${fmt(m.den)} verified emails · ${range(m)}` : `${fmt(m.den)} verified emails; needs at least ${min}`}
      </span>
      {extra && <span className="stat__note">{extra}</span>}
    </div>
  );
}

function Counts({ title, rows, empty }: { title: string; rows: Record<string, number>; empty: string }) {
  const list = Object.entries(rows).sort((a, b) => b[1] - a[1]);
  return (
    <div className="panel glass">
      <h3 className="panel__title">{title}</h3>
      {list.length === 0 ? (
        <p className="body">{empty}</p>
      ) : (
        <table className="rows">
          <tbody>
            {list.map(([k, n]) => (
              <tr key={k}>
                <td>{k.replace(/_/g, ' ')}</td>
                <td>{fmt(n)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function Accuracy({ api }: { api: AccuracyApi }) {
  const [evaluations, setEvaluations] = useState<Evaluation[] | null | undefined>(undefined);
  const [selected, setSelected] = useState<string | null>(null);
  const [split, setSplit] = useState<AccuracySplit>('test');
  const [message, setMessage] = useState<{ tone: 'error' | 'info'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const rows = await api.fetchEvaluations();
      setEvaluations(rows);
      setSelected((s) => (rows && rows.some((r) => r.id === s) ? s : (rows?.[0]?.id ?? null)));
    } catch {
      setMessage({ tone: 'error', text: 'Evaluations could not be loaded. Try again.' });
      setEvaluations([]);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMessage(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      setMessage({ tone: 'error', text: 'That file isn’t valid JSON.' });
      return;
    }
    const problem = reportProblem(parsed);
    if (problem) {
      setMessage({ tone: 'error', text: problem });
      return;
    }
    setBusy(true);
    try {
      const id = await api.recordEvaluation(parsed as AccuracyReport);
      await load();
      setSelected(id);
      setMessage({ tone: 'info', text: 'Evaluation saved.' });
    } catch {
      setMessage({ tone: 'error', text: 'The evaluation could not be saved.' });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (ev: Evaluation) => {
    if (!window.confirm(`Delete the evaluation from ${when(ev.evaluated_at)}? This can’t be undone.`)) return;
    setBusy(true);
    try {
      await api.deleteEvaluation(ev.id);
      await load();
      setMessage({ tone: 'info', text: 'Evaluation deleted.' });
    } catch {
      setMessage({ tone: 'error', text: 'The evaluation could not be deleted.' });
    } finally {
      setBusy(false);
    }
  };

  const current = evaluations?.find((e) => e.id === selected) ?? null;
  const report = current?.report ?? null;
  const g: AccuracyGroup | null = report?.groups[split] ?? null;
  const min = report?.min_sample ?? 30;

  // Trend: one point per evaluation (test inboxes), only where the rate is sufficient.
  const trend = useMemo(() => {
    const sorted = [...(evaluations ?? [])].sort((a, b) => a.evaluated_at.localeCompare(b.evaluated_at));
    const points = (key: 'precision' | 'recall' | 'false_positive_rate') =>
      sorted
        .map((e) => ({ day: e.evaluated_at.slice(0, 10), m: e.report.groups[split]?.metrics[key] }))
        .filter((p) => p.m?.sufficient && p.m.value != null)
        .map((p) => ({ day: p.day, value: Math.round(p.m!.value! * 1000) / 10 }));
    return { precision: points('precision'), recall: points('recall'), fpr: points('false_positive_rate') };
  }, [evaluations, split]);

  return (
    <>
      <p className="admin__note">
        Ground truth is only emails a person labelled; labels written by Claude are left out. Each verdict is what production stored for
        that email, so emails Trace never read count as missed. A rate needs at least {min} verified emails behind it; otherwise it says
        “Insufficient verified data”. Uncertain means Trace kept the email with medium or weak evidence.
      </p>

      <div className="filters" role="group" aria-label="Evaluation">
        {evaluations && evaluations.length > 0 && (
          <select className="select" aria-label="Evaluation" value={selected ?? ''} onChange={(e) => setSelected(e.target.value)}>
            {evaluations.map((e) => (
              <option key={e.id} value={e.id}>
                {when(e.evaluated_at)} · {e.classifier_version ?? 'unknown version'} · {fmt(e.labels_used)} labels
              </option>
            ))}
          </select>
        )}
        <div className="chips">
          {SPLITS.map((s) => (
            <button key={s.key} type="button" className={`chip ${split === s.key ? 'chip--on' : ''}`} aria-pressed={split === s.key} onClick={() => setSplit(s.key)}>
              {s.label}
            </button>
          ))}
        </div>
        {evaluations !== null && (
          <label className={`chip ${busy ? 'chip--busy' : ''}`}>
            Import evaluation
            <input type="file" accept="application/json,.json" className="visually-hidden" onChange={(e) => void onFile(e)} disabled={busy} />
          </label>
        )}
        {current && (
          <button type="button" className="chip" onClick={() => void remove(current)} disabled={busy}>
            Delete this evaluation
          </button>
        )}
      </div>
      {message && <p className={message.tone === 'error' ? 'admin__error' : 'admin__note'}>{message.text}</p>}

      {evaluations === undefined && <p className="body">Loading…</p>}
      {evaluations === null && <p className="admin__error">Detection accuracy needs the latest database update (detection_evaluations).</p>}
      {evaluations && evaluations.length === 0 && (
        <div className="panel glass">
          <h3 className="panel__title">No evaluation yet</h3>
          <p className="body">
            Run <code>scripts/accuracy-report.ts</code> on the computer that holds your labels, then import the accuracy-&lt;date&gt;.json
            file it writes. No percentage is shown before then.
          </p>
        </div>
      )}

      {report && g && (
        <>
          <p className="admin__note">
            Evaluated {when(report.evaluated_at)} · detection engine {report.classifier_version ?? 'unknown'}
            {report.lexicon_version ? ` · lexicon ${report.lexicon_version}` : ''} · {fmt(g.emails)} verified emails in this group (
            {fmt(report.labels.used)} in all; {fmt(report.labels.ambiguous_excluded)} ambiguous left out). {SPLITS.find((s) => s.key === split)?.note}
          </p>

          <section className="group">
            <h2 className="group__title">Classification</h2>
            <div className="cards">
              <MetricCard label="Overall accuracy" m={g.metrics.accuracy} min={min} />
              <MetricCard label="Precision" m={g.metrics.precision} min={min} extra={`Target ${pct(report.target_precision)} (a goal, not a result)`} />
              <MetricCard label="Recall" m={g.metrics.recall} min={min} />
              <div className={`stat glass ${g.metrics.f1.sufficient ? '' : 'stat--off'}`}>
                <span className="stat__label">F1 score</span>
                <span className="stat__value">{g.metrics.f1.sufficient ? pct(g.metrics.f1.value) : 'Insufficient verified data'}</span>
                <span className="stat__note">
                  {g.metrics.f1.sufficient ? 'From the precision and recall above' : 'Needs both precision and recall to have enough verified emails'}
                </span>
              </div>
              <MetricCard label="False positive rate" m={g.metrics.false_positive_rate} min={min} extra="Non-subscription emails flagged" />
              <MetricCard label="False negative rate" m={g.metrics.false_negative_rate} min={min} extra={`Subscription emails missed (${fmt(g.not_read)} never read)`} />
              <MetricCard label="Uncertain" m={g.metrics.uncertain_rate} min={min} extra="Kept with medium or weak evidence" />
            </div>
          </section>

          <div className="columns">
            <div className="panel glass">
              <h3 className="panel__title">Confusion matrix</h3>
              <table className="rows confusion">
                <thead>
                  <tr>
                    <th scope="col">Labelled as</th>
                    <th scope="col">Trace: subscription</th>
                    <th scope="col">Trace: not</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row">Subscription</th>
                    <td>{fmt(g.tp)} true positives</td>
                    <td className="confusion__miss">{fmt(g.fn)} false negatives</td>
                  </tr>
                  <tr>
                    <th scope="row">Not a subscription</th>
                    <td className="confusion__miss">{fmt(g.fp)} false positives</td>
                    <td>{fmt(g.tn)} true negatives</td>
                  </tr>
                </tbody>
              </table>
              <p className="muted">
                {fmt(g.emails)} verified emails · {fmt(g.uncertain)} uncertain · {fmt(g.errors)} reading errors
              </p>
            </div>
            <Counts title="False positives by label" rows={g.false_positives} empty="None in this group." />
            <Counts title="Missed, by label" rows={g.false_negatives} empty="None in this group." />
          </div>

          <section className="group">
            <h2 className="group__title">Field extraction (subscription emails Trace found)</h2>
            <div className="panel glass">
              <table className="rows">
                <thead>
                  <tr>
                    <th scope="col">Field</th>
                    <th scope="col">Correct</th>
                    <th scope="col">Accuracy</th>
                    <th scope="col">95% range</th>
                  </tr>
                </thead>
                <tbody>
                  {ACCURACY_FIELDS.map((f) => {
                    const m = g.fields[f];
                    const shown = shownRate(m);
                    return (
                      <tr key={f}>
                        <td>{FIELD_LABELS[f]}{f === 'merchant' ? ' (merchant detection)' : ''}</td>
                        <td>
                          {fmt(m.num)} of {fmt(m.den)}
                        </td>
                        <td>{shown ?? 'Insufficient verified data'}</td>
                        <td className="muted">{shown ? `${pct(m.low)}–${pct(m.high)}` : `needs ${min}`}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="group">
            <h2 className="group__title">By detection engine version (this evaluation, every inbox)</h2>
            <div className="panel glass">
              <table className="rows">
                <thead>
                  <tr>
                    {['Version', 'Emails', 'Precision', 'Recall', 'F1', 'False positive rate'].map((h) => (
                      <th key={h} scope="col">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(report.versions)
                    .sort((a, b) => b[1].emails - a[1].emails)
                    .map(([v, x]) => (
                      <tr key={v}>
                        <td>{v === 'not_read' ? 'Never read' : v}</td>
                        <td>{fmt(x.emails)}</td>
                        <td>{shownRate(x.metrics.precision) ?? `Insufficient (${x.metrics.precision.den})`}</td>
                        <td>{shownRate(x.metrics.recall) ?? `Insufficient (${x.metrics.recall.den})`}</td>
                        <td>{x.metrics.f1.sufficient ? pct(x.metrics.f1.value) : 'Insufficient'}</td>
                        <td>{shownRate(x.metrics.false_positive_rate) ?? `Insufficient (${x.metrics.false_positive_rate.den})`}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="group">
            <h2 className="group__title">Over time ({SPLITS.find((s) => s.key === split)?.label.toLowerCase()} inboxes, one point per evaluation)</h2>
            {Math.max(trend.precision.length, trend.recall.length) < 2 ? (
              <p className="admin__note">Trends appear once two or more evaluations have enough verified emails.</p>
            ) : (
              <div className="charts">
                <LineChart title="Precision (%)" points={trend.precision} unit="%" />
                <LineChart title="Recall (%)" points={trend.recall} unit="%" />
                <LineChart title="False positive rate (%)" points={trend.fpr} unit="%" />
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}
