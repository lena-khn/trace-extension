import { useEffect, useMemo, useRef, useState } from 'react';

// One measure over time: a thin line in Trace red, a recessive grid, a crosshair and tooltip on
// hover (and on keyboard focus), and a table view for exact numbers. One series per chart; the
// title names it, so there is no legend.

export type Point = { day: string; value: number };

const HEIGHT = 140;
const PAD = { top: 12, right: 12, bottom: 22, left: 34 };

/** A tidy top for the y axis: 1, 2, 5 × 10ⁿ at or above the largest value (at least 1). */
export function niceMax(max: number): number {
  if (max <= 1) return 1;
  const p = 10 ** Math.floor(Math.log10(max));
  for (const m of [1, 2, 5, 10]) if (m * p >= max) return m * p;
  return 10 * p;
}

function shortDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export function LineChart({ title, points, total, unit }: { title: string; points: Point[]; total?: string; unit?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => entry && setWidth(Math.max(200, Math.floor(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const max = niceMax(Math.max(0, ...points.map((p) => p.value)));
  const innerW = width - PAD.left - PAD.right;
  const innerH = HEIGHT - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (points.length <= 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
  const y = (v: number) => PAD.top + innerH - (v / max) * innerH;
  const path = useMemo(
    () => points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' '),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [points, width, max],
  );
  // Counts are whole numbers: the middle line only when it is one.
  const ticks = Number.isInteger(max / 2) ? [0, max / 2, max] : [0, max];
  const labelEvery = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(innerW / 64))));
  const nearest = (clientX: number) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect || points.length === 0) return null;
    const rel = clientX - rect.left - PAD.left;
    return Math.min(points.length - 1, Math.max(0, Math.round((rel / innerW) * (points.length - 1))));
  };
  const h = hover != null ? points[hover] : null;

  return (
    <figure className="chart glass">
      <figcaption className="chart__head">
        <span className="chart__title">{title}</span>
        {total != null && <span className="chart__total">{total}</span>}
        <button type="button" className="chart__toggle" aria-pressed={table} onClick={() => setTable((t) => !t)}>
          {table ? 'Chart' : 'Table'}
        </button>
      </figcaption>
      {table ? (
        <div className="chart__table">
          <table>
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col">{unit ?? 'Count'}</th>
              </tr>
            </thead>
            <tbody>
              {[...points].reverse().map((p) => (
                <tr key={p.day}>
                  <td>{shortDay(p.day)}</td>
                  <td>{p.value.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div
          ref={box}
          className="chart__plot"
          tabIndex={0}
          role="img"
          aria-label={`${title}: ${points.length} days, latest ${points.at(-1)?.value ?? 0}`}
          onMouseMove={(e) => setHover(nearest(e.clientX))}
          onMouseLeave={() => setHover(null)}
          onFocus={() => setHover(points.length - 1)}
          onBlur={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') setHover((v) => Math.max(0, (v ?? points.length - 1) - 1));
            if (e.key === 'ArrowRight') setHover((v) => Math.min(points.length - 1, (v ?? 0) + 1));
          }}
        >
          <svg width={width} height={HEIGHT} aria-hidden="true">
            {ticks.map((t) => (
              <g key={t}>
                <line className="chart__grid" x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} />
                <text className="chart__axis" x={PAD.left - 6} y={y(t) + 3} textAnchor="end">
                  {Number.isInteger(t) ? t.toLocaleString() : t.toFixed(1)}
                </text>
              </g>
            ))}
            {points.map((p, i) =>
              i % labelEvery === 0 || i === points.length - 1 ? (
                <text key={p.day} className="chart__axis" x={x(i)} y={HEIGHT - 6} textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}>
                  {shortDay(p.day)}
                </text>
              ) : null,
            )}
            <path className="chart__line" d={path} />
            {points.length === 1 && <circle className="chart__dot" cx={x(0)} cy={y(points[0]!.value)} r={4} />}
            {h && hover != null && (
              <g>
                <line className="chart__cross" x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + innerH} />
                <circle className="chart__dot" cx={x(hover)} cy={y(h.value)} r={4} />
              </g>
            )}
          </svg>
          {h && hover != null && (
            <div className="chart__tip glass" style={{ left: Math.min(Math.max(x(hover), 60), width - 60) }}>
              <span className="chart__tip-day">{shortDay(h.day)}</span>
              <span className="chart__tip-value">
                {h.value.toLocaleString()} {unit ? unit.toLowerCase() : ''}
              </span>
            </div>
          )}
        </div>
      )}
    </figure>
  );
}
