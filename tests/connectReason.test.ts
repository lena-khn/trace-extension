import { describe, expect, it } from 'vitest';
import { callbackReasonCode, windowFailureReason } from '../src/api/gmail';

describe('Gmail connect failure reasons for analytics', () => {
  it('maps Chrome window errors to fixed codes', () => {
    expect(windowFailureReason(new Error('Authorization page could not be loaded.'))).toBe('window_page_not_loaded');
    expect(windowFailureReason(new Error('User interaction required.'))).toBe('window_interaction_required');
    expect(windowFailureReason('something new from Chrome')).toBe('window_other');
  });

  it('never passes Chrome text or URLs through', () => {
    const code = windowFailureReason(new Error('failed for someone@example.com at https://x.test/?code=abc'));
    expect(code).toBe('window_other');
  });

  it('turns callback reasons into short safe codes', () => {
    expect(callbackReasonCode('inbox_limit')).toBe('callback_inbox_limit');
    expect(callbackReasonCode('Access Denied!')).toBe('callback_access_denied_');
    expect(callbackReasonCode('')).toBe('callback_unknown');
    expect(callbackReasonCode('x'.repeat(200)).length).toBeLessThanOrEqual(64);
  });
});
