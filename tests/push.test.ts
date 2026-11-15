import { describe, expect, it } from 'vitest';
import { DEFAULT_REMINDER_TIME, fromTimeInput, toTimeInput } from '../src/api/push';
import manifest from '../public/manifest.json';

describe('on-time reminders in the extension', () => {
  it('reads and writes the reminder time as HH:MM, refusing impossible times', () => {
    expect(toTimeInput({ hour: 9, minute: 5 })).toBe('09:05');
    expect(fromTimeInput('21:30')).toEqual({ hour: 21, minute: 30 });
    expect(fromTimeInput('7:00')).toEqual({ hour: 7, minute: 0 });
    expect([fromTimeInput('24:00'), fromTimeInput('09:60'), fromTimeInput('nine')]).toEqual([
      null,
      null,
      null,
    ]);
    expect(DEFAULT_REMINDER_TIME).toEqual({ hour: 9, minute: 0, days: [7, 3, 1, 0] });
  });

  it('needs Chrome 121+, where an extension can receive a push without showing one for every push', () => {
    expect(Number(manifest.minimum_chrome_version)).toBeGreaterThanOrEqual(121);
    expect(manifest.permissions).toContain('notifications');
  });
});
