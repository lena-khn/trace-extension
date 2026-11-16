/**
 * Server calls for the automatic-cancel window. The same database functions as the phone app and the
 * Web App (get_cancel_plan, start/mark/finish attempt, record_inapp_outcome), under the extension's
 * own Trace session. Everything sent is a code: never page text, never anything typed on the page.
 */
import { supabase } from '../../api/supabase';
import { ENGINE_VERSION } from '../engine/core';
import type { Effect } from './flow';

/** Must match public.cancel_consent_version() in the backend; a new wording gets a new version. */
export const CONSENT_VERSION = 'inapp-cancel-2026-11';

export type AutoPlan = {
  guideKey: string | null;
  name: string;
  assisted: boolean;
  billedVia: string;
  url: string | null;
  helpUrl: string | null;
  steps: string[];
};

type Row = Record<string, unknown>;

function client() {
  if (!supabase) throw new Error('not_configured');
  return supabase;
}

async function rpc<T>(name: string, params: Row): Promise<T> {
  const { data, error } = await client().rpc(name, params);
  if (error) throw new Error(`${name}: ${error.code ?? ''}`);
  return data as T;
}

export async function signedInEmail(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session ? data.session.user.email ?? '' : null;
}

/** The plan as an installed extension sees it. Null: not this account's subscription. */
export async function fetchAutoPlan(subscriptionId: string): Promise<AutoPlan | null> {
  const data = await rpc<Row | null>('get_cancel_plan', { p_subscription_id: subscriptionId, p_client: 'chrome_ext_installed' });
  if (!data) return null;
  const best = (data.best ?? {}) as Row;
  const help = (Array.isArray(data.fallbacks) ? (data.fallbacks as Row[]) : []).find((f) => f.method === 'help_article');
  const https = (v: unknown) => (typeof v === 'string' && /^https:\/\//.test(v) ? v : null);
  return {
    guideKey: typeof data.guide_key === 'string' ? data.guide_key : null,
    name: typeof data.name === 'string' ? data.name : 'this subscription',
    assisted: best.assisted === true,
    billedVia: typeof data.billed_via === 'string' ? data.billed_via : 'unknown',
    url: https(best.url),
    helpUrl: https(help?.url),
    steps: Array.isArray(best.steps) ? (best.steps as unknown[]).filter((s): s is string => typeof s === 'string') : [],
  };
}

/** The signed scripts served to this account for Chrome (verified by verify.ts before any use). */
export async function fetchServedScripts(): Promise<unknown[]> {
  const { data, error } = await client().functions.invoke<{ scripts?: unknown[] }>(
    `cancel-scripts?platform=chrome_ext&engine=${ENGINE_VERSION}`,
    { method: 'GET' },
  );
  if (error) throw new Error('cancel-scripts');
  return Array.isArray(data?.scripts) ? data.scripts : [];
}

export async function hasConsent(): Promise<boolean> {
  const { data, error } = await client()
    .from('cancel_automation_consents')
    .select('consent_version')
    .eq('consent_version', CONSENT_VERSION)
    .limit(1);
  if (error) throw new Error('consents');
  return (data ?? []).length > 0;
}

export const acceptConsent = () => rpc('accept_cancel_automation_consent', { p_version: CONSENT_VERSION, p_platform: 'chrome_ext' });

export const startAutoAttempt = (subscriptionId: string) =>
  rpc<string>('start_cancel_attempt', { p_subscription_id: subscriptionId, p_method: 'in_app_automated', p_client: 'chrome_ext' });

/** "I've cancelled" from the fallback: the user's report, never a confirmation. */
export const finishAttempt = (attemptId: string, expectedBy: string | null = null) =>
  rpc('finish_cancel_attempt', { p_attempt_id: attemptId, p_expected_by: expectedBy });

/** Records one effect from flow.ts. Failures are logged by code and never stop the run. */
export async function record(attemptId: string, effect: Effect): Promise<void> {
  try {
    if (effect.kind === 'event') {
      await rpc('mark_cancel_attempt', {
        p_attempt_id: attemptId,
        p_event: effect.event,
        p_step_id: effect.stepId ?? null,
        p_detail: effect.detail ?? {},
      });
    } else if (effect.kind === 'outcome') {
      await rpc('record_inapp_outcome', { p_attempt_id: attemptId, p_outcome: effect.outcome, p_failed_step_id: effect.stepId ?? null });
    }
  } catch (caught) {
    console.warn('[auto-cancel] not recorded', caught instanceof Error ? caught.message.split(':')[0] : 'unknown');
  }
}
