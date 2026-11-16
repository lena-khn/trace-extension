/*
 * SAMPLE DATA FOR THE DESIGN PREVIEW ONLY: every screen of the automatic-cancel window.
 * Spotify's wording is the page text recorded on 2026-11-17 with the dates replaced; no account data.
 * Automatic cancel is not live for any merchant yet (no signing key, scripts are drafts).
 */
import type { CancelScript } from '../cancel/engine/core';
import type { AutoPlan } from '../cancel/auto/api';
import type { Setup } from '../cancel/auto/AutoCancel';
import { initialRun, type Phase, type RunState } from '../cancel/auto/flow';

const plan: AutoPlan = {
  guideKey: 'spotify',
  name: 'Spotify',
  assisted: true,
  billedVia: 'direct',
  url: 'https://www.spotify.com/account/subscription/manage/',
  helpUrl: 'https://support.spotify.com/us/article/cancel-premium/',
  steps: ['Open Manage your plan on spotify.com while signed in.', 'Select Cancel subscription, then Continue to cancel.'],
};

const script = {
  guide_key: 'spotify',
  version: 2,
  engine: 1,
  verified_at: '2026-11-17',
  platforms: ['chrome_ext'],
  start_url: 'https://www.spotify.com/account/subscription/manage/',
  allowed_origins: ['https://www.spotify.com', 'https://accounts.spotify.com'],
  steps: [{ id: 'continue', kind: 'final', find: { role: 'button', text_any: ['Continue to cancel'] } }],
  retention_skips: [],
  stop_if_text_present: ['cancellation fee'],
  timeouts_ms: { step: 10000, total: 120000 },
} satisfies CancelScript;

const SUMMARY = 'How you listen will change. If you cancel, you’ll switch over to our free service on 21 Dec 2026.';
const FEE = 'A cancellation fee of Rs 500 applies if you cancel before 21 Dec 2026.';

export type AutoSample = { setup: Setup; run: RunState; error: string | null };

const running = (phase: Phase, confirmed = false): AutoSample => ({
  setup: { kind: 'run', plan, script, attemptId: 'sample' },
  run: { ...initialRun(), phase, confirmed },
  error: null,
});
const before = (setup: Setup, error: string | null = null): AutoSample => ({ setup, run: initialRun(), error });

export const AUTO_SAMPLES: Record<string, AutoSample> = {
  loading: before({ kind: 'loading' }),
  'signed-out': before({ kind: 'signed_out' }),
  'not-found': before({ kind: 'not_found' }),
  'store-billed': before({
    kind: 'manual',
    plan: { ...plan, billedVia: 'apple' },
    why: 'Spotify is billed by Apple, so it’s cancelled in that store.',
  }),
  'not-available': before({ kind: 'manual', plan, why: 'Automatic cancel isn’t available for Spotify yet.' }),
  consent: before({ kind: 'consent', plan, script }),
  ready: before({ kind: 'ready', plan, script }),
  'no-site-access': before({ kind: 'ready', plan, script }, 'Trace needs access to spotify.com to click through for you.'),
  running: running({ kind: 'running' }),
  login: running({ kind: 'login' }),
  challenge: running({ kind: 'challenge' }),
  away: running({ kind: 'away' }),
  confirm: running({ kind: 'confirm', stepId: 'continue', summary: SUMMARY, fee: null }),
  'confirm-fee': running({ kind: 'confirm', stepId: 'continue', summary: SUMMARY, fee: FEE }),
  confirming: running({ kind: 'confirming' }, true),
  submitted: running({ kind: 'submitted' }, true),
  unknown: running({ kind: 'unknown' }, true),
  kept: running({ kind: 'kept' }),
  failed: running({ kind: 'failed', code: 'not_found' }),
  'failed-fee': running({ kind: 'failed', code: 'fee_screen' }),
};
