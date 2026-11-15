/*
 * SAMPLE DATA FOR THE DESIGN PREVIEW ONLY: every state of a subscription's cancellation screen.
 * "Mockflix" is a made-up merchant; no real merchant has an automated script yet.
 */
import type { Overview } from '../api/cancellation';
import type { MerchantScript } from '../cancel/contract';
import type { CancellationControls } from '../sidepanel/Detail';
import type { CancellationState } from '../sync/useCancellation';

const route = {
  method: 'secure_in_app_web',
  providerId: 'netflix',
  name: 'Netflix',
  url: 'https://www.netflix.com/cancelplan',
  official: true,
  steps: ['Sign in to your Netflix account.', 'Select Cancel Membership.', 'Confirm with Finish Cancellation.'],
  accessUntilPeriodEnd: true,
  urlIsDirect: true,
  verifiedAt: '2026-11-11',
};

// A route that is only a help article: Review.
const helpOnly = { ...route, url: 'https://help.netflix.com/en/node/407', urlIsDirect: false };

const base: Overview = {
  name: 'Netflix',
  plan: 'Standard',
  nextRenewal: '2026-11-21',
  route,
  blocked: null,
  operation: null,
  canVerify: true,
};

const op = (status: NonNullable<Overview['operation']>['status'], verificationStatus = 'pending') => ({
  ...base,
  operation: { id: 'op1', status, verificationStatus, authorizationHash: 'h', lastErrorCode: null, accessEndDate: null },
});

const mockScript: MerchantScript = {
  key: 'mockflix',
  version: '1.0.0',
  name: 'Mockflix',
  domains: ['www.mockflix.test'],
  accountUrl: 'https://www.mockflix.test/account',
  loginUrl: 'https://www.mockflix.test/login',
  environments: ['chrome'],
  timeouts: { pageMs: 15000, loginMs: 180000, confirmationMs: 20000 },
  states: { signedIn: { anyOf: [{ css: '#account' }] }, signedOut: { anyOf: [{ css: '#login' }] } },
  plan: { css: '#plan' },
  steps: [{ id: 'finish', describe: 'Finishing', page: { anyOf: [{ css: '#cancel' }] }, click: { css: 'button', text: 'Finish' }, final: true }],
  success: { anyOf: [{ css: '#done' }] },
};

const review = { kind: 'review', reason: 'no_script' } as const;
const cancel = { kind: 'cancel', script: mockScript, scriptId: 's1' } as const;

const states: Record<string, CancellationState> = {
  verified: { overview: base, decision: review, phase: { kind: 'ready' }, busy: false },
  review: { overview: { ...base, route: helpOnly }, decision: review, phase: { kind: 'ready' }, busy: false },
  'review-suspended': { overview: base, decision: { kind: 'review', reason: 'suspended' }, phase: { kind: 'ready' }, busy: false },
  confirm: { overview: op('not_started'), decision: review, phase: { kind: 'confirm' }, busy: false },
  'in-progress': { overview: op('action_required'), decision: review, phase: { kind: 'ready' }, busy: false },
  'awaiting-proof': { overview: op('verification_pending', 'user_reported'), decision: review, phase: { kind: 'ready' }, busy: false },
  cancelled: { overview: op('confirmed', 'verified'), decision: review, phase: { kind: 'ready' }, busy: false },
  cancel: { overview: base, decision: cancel, phase: { kind: 'ready' }, busy: false },
  running: { overview: base, decision: cancel, phase: { kind: 'running', progress: 'Checking it’s the right plan', signIn: false }, busy: false },
  'sign-in': { overview: base, decision: cancel, phase: { kind: 'running', progress: 'Sign in to Netflix in the tab that opened', signIn: true }, busy: false },
  final: { overview: base, decision: cancel, phase: { kind: 'final' }, busy: false },
  'ran-ok': { overview: op('verification_pending', 'user_reported'), decision: cancel, phase: { kind: 'ran', outcome: 'merchant_confirmed' }, busy: false },
  'ran-stopped': { overview: base, decision: cancel, phase: { kind: 'ran', outcome: 'selector_missing' }, busy: false },
  'ran-mfa': { overview: base, decision: cancel, phase: { kind: 'ran', outcome: 'mfa_required' }, busy: false },
};

export function sampleControls(name: string): CancellationControls {
  const noop = () => {};
  const asyncNoop = async () => {};
  return {
    state: states[name] ?? states.review!,
    load: asyncNoop,
    startReview: asyncNoop,
    continueReview: asyncNoop,
    openRoute: noop,
    finished: asyncNoop,
    keep: asyncNoop,
    startCancel: noop,
    answerFinal: noop,
  } as unknown as CancellationControls;
}

export const DETAIL_SAMPLES = Object.keys(states);
