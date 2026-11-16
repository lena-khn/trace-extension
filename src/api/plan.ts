import { MISSING_FUNCTION, supabase } from './supabase';

/**
 * The signed-in user's tier and the Web App's Pro prices (get_my_plan and plan_prices, migration
 * 20261116090000). Only for explaining a lock: the server decides what each plan gets.
 */
export type ProInfo = {
  tier: 'free' | 'paid' | null;
  prices: { period: 'monthly' | 'yearly'; amountMinor: number; currency: string }[];
};

export async function fetchProInfo(): Promise<ProInfo> {
  if (!supabase) return { tier: null, prices: [] };
  const [plan, prices] = await Promise.all([
    supabase.rpc('get_my_plan'),
    supabase.from('plan_prices').select('channel, period, amount_minor, currency'),
  ]);
  if (plan.error && plan.error.code !== MISSING_FUNCTION) console.warn('[plan]', plan.error.code);
  const raw = (plan.data ?? null) as { tier?: unknown } | null;
  const tier = raw?.tier === 'paid' ? 'paid' : raw?.tier === 'free' ? 'free' : null;
  const rows = (prices.data ?? []) as { channel: string; period: string; amount_minor: number; currency: string }[];
  return {
    tier,
    prices: rows
      .filter((r) => r.channel === 'web')
      .map((r) => ({
        period: r.period === 'yearly' ? ('yearly' as const) : ('monthly' as const),
        amountMinor: r.amount_minor,
        currency: r.currency,
      })),
  };
}

/** "$10/month or $96/year", from the server's prices; null when they couldn't be read. */
export function priceLine(prices: ProInfo['prices']): string | null {
  const text = (p: ProInfo['prices'][number] | undefined, unit: string) => {
    if (!p) return null;
    const amount = p.amountMinor / 100;
    const money = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: p.currency,
      minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    }).format(amount);
    return `${money}/${unit}`;
  };
  const monthly = text(prices.find((p) => p.period === 'monthly'), 'month');
  const yearly = text(prices.find((p) => p.period === 'yearly'), 'year');
  if (monthly && yearly) return `${monthly} or ${yearly}`;
  return monthly ?? yearly;
}
