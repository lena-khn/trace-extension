import { describe, expect, it } from 'vitest';
import { reasonText } from '../src/components/ui';

// The server says why it stopped counting a subscription as running (migrations 20261119160000 and
// 20261124090000); the extension shows the same words as the Web App instead of "Not clear it's still
// running".
describe('stopped reasons', () => {
  it('replace the generic status line', () => {
    expect(reasonText(['status_unknown', 'trial_ended'])).toBe('Free trial ended, no payment after it');
    expect(reasonText(['status_unknown', 'renewal_not_seen'])).toBe('Renewal not seen in your emails');
    expect(reasonText(['status_unknown', 'payment_failed_too_long'])).toBe('Payments failed for three weeks');
  });
  it('an unknown status with no reason keeps the generic line', () => {
    expect(reasonText(['status_unknown'])).toBe('Not clear it’s still running');
  });
});
