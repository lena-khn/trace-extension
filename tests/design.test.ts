import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEEKS_PER_MONTH, formatMoney, monthlyAmount } from '../src/lib/money';
import config from '../vite.config';

const src = join(import.meta.dirname, '../src');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

describe('sample data stays out of the real extension', () => {
  it('only the preview folder imports the preview samples', () => {
    const offenders = files(src)
      .filter((f) => /\.(ts|tsx)$/.test(f) && !relative(src, f).startsWith('preview'))
      .filter((f) => /from ['"][./]*preview\//.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('the build does not include the preview pages', () => {
    const input = config.build?.rollupOptions?.input as Record<string, string>;
    expect(Object.keys(input).sort()).toEqual(['admin', 'background', 'cancel', 'popup', 'sidepanel']);
  });
});

describe('formatMoney', () => {
  it('never guesses a currency', () => {
    expect(formatMoney({ amount: 1650, currency: null })).not.toMatch(/[$€£₹]|USD/);
    expect(formatMoney({ amount: 1650, currency: 'XQZ1' })).not.toMatch(/[$€£₹]|USD/);
    expect(formatMoney({ amount: 5, currency: 'USD' })).toMatch(/5/);
  });
});

describe('monthlyAmount', () => {
  it('normalises each billing interval to a month', () => {
    expect(monthlyAmount(10, 'month')).toBe(10);
    expect(monthlyAmount(120, 'year')).toBe(10);
    expect(monthlyAmount(30, 'quarter')).toBe(10);
    expect(monthlyAmount(12, 'week')).toBeCloseTo(52, 10);
    expect(WEEKS_PER_MONTH).toBeCloseTo(4.3333, 4);
  });
});
