// Small display helpers for the owner dashboard.

export const fmt = (v: number) => v.toLocaleString();

export const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

/** "4m 05s" from seconds; "—" when not measured. */
export function duration(seconds: number | null | undefined): string {
  if (seconds == null) return '—';
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return m > 0 ? `${m}m ${String(s).padStart(2, '0')}s` : `${s}s`;
}

/** What each event says beyond its name: short codes only (never an address). */
export function details(e: { metadata: Record<string, unknown>; app_version: string | null }): string {
  const m = e.metadata;
  const parts: string[] = [];
  if (m.backfilled) parts.push('from history');
  if (m.kind) parts.push(String(m.kind));
  if (m.messages_scanned != null) parts.push(`${Number(m.messages_scanned).toLocaleString()} emails`);
  if (m.seconds != null) parts.push(`${m.seconds}s`);
  if (m.error) parts.push(`error ${m.error}`);
  if (m.error_code) parts.push(`${m.step ? `${m.step}: ` : ''}${m.error_code}`);
  if (m.reason && !m.error_code) parts.push(String(m.reason));
  if (m.method) parts.push(String(m.method));
  if (m.route_kind) parts.push(`${m.route_kind} page`);
  if (m.surface) parts.push(String(m.surface));
  if (m.status) parts.push(String(m.status));
  if (m.basis) parts.push(String(m.basis));
  if (m.previous_version) parts.push(`from ${m.previous_version}`);
  if (e.app_version) parts.push(`v${e.app_version}`);
  return parts.join(' · ');
}
