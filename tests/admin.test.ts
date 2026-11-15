import { describe, expect, it } from 'vitest';
import { daysBetween, growth, presetRange, rate, series, weekly } from '../src/api/admin';
import { niceMax } from '../src/admin/LineChart';
import { details, duration } from '../src/admin/format';
import { pageKind } from '../src/sync/useCancellation';

describe('command center helpers', () => {
  it('fills every day in the range, so quiet days show as 0 instead of a gap', () => {
    const days = daysBetween(new Date('2026-11-10T08:00:00Z'), new Date('2026-11-13T00:00:00Z'));
    expect(days).toEqual(['2026-11-10', '2026-11-11', '2026-11-12']);
    const rows = [
      { day: '2026-11-11', name: 'user_registered', events: 2, users: 2 },
      { day: '2026-11-11', name: 'extension_opened', events: 5, users: 1 },
    ];
    expect(series(rows, 'user_registered', days)).toEqual([
      { day: '2026-11-10', value: 0 },
      { day: '2026-11-11', value: 2 },
      { day: '2026-11-12', value: 0 },
    ]);
    expect(series(rows, 'extension_opened', days, 'users')[1]).toEqual({ day: '2026-11-11', value: 1 });
  });

  it('never shows a made-up rate when there is nothing to divide by', () => {
    expect(rate(1, 5)).toBe('20%');
    expect(rate(0, 0)).toBe('—');
  });

  it('uses tidy axis tops', () => {
    expect([niceMax(0), niceMax(1), niceMax(3), niceMax(7), niceMax(42), niceMax(1144)]).toEqual([1, 1, 5, 10, 50, 2000]);
  });

  it('ranges end now', () => {
    const now = new Date('2026-11-15T12:00:00Z');
    expect(presetRange('7d', now).from.toISOString()).toBe('2026-11-08T12:00:00.000Z');
    expect(presetRange('90d', now).from.toISOString()).toBe('2026-08-17T12:00:00.000Z');
  });

  it('sums days into weeks starting Monday', () => {
    const points = ['2026-11-08', '2026-11-09', '2026-11-10', '2026-11-16'].map((day, i) => ({ day, value: i + 1 }));
    // Sun 8th belongs to the week of Mon 2nd; 9th and 10th to the 9th; 16th starts a new week.
    expect(weekly(points)).toEqual([
      { day: '2026-11-02', value: 1 },
      { day: '2026-11-09', value: 5 },
      { day: '2026-11-16', value: 4 },
    ]);
  });

  it('counts registered users by the end of each day', () => {
    const days = ['2026-11-10', '2026-11-11', '2026-11-12'];
    expect(growth(['2026-11-11T23:00:00Z', '2026-11-09T10:00:00Z', null], days).map((p) => p.value)).toEqual([1, 2, 2]);
  });
});

describe('what kind of page a cancellation opened', () => {
  const now = new Date('2026-11-15T12:00:00Z');
  it('verified only for a fresh official page that cancels it directly', () => {
    expect(pageKind({ method: 'secure_in_app_web', official: true, urlIsDirect: true, verifiedAt: '2026-11-10' }, now)).toBe('verified');
    expect(pageKind({ method: 'guided', official: true, urlIsDirect: false, verifiedAt: '2026-11-10' }, now)).toBe('official');
    expect(pageKind({ method: 'unsupported', official: false, urlIsDirect: false, verifiedAt: null }, now)).toBe('search');
  });
});

describe('dashboard formatting', () => {
  it('durations and event details hold codes only', () => {
    expect([duration(null), duration(45), duration(245)]).toEqual(['—', '45s', '4m 05s']);
    expect(details({ metadata: { reason: 'scope_not_granted', surface: 'extension' }, app_version: null })).toBe('scope_not_granted · extension');
  });
});
