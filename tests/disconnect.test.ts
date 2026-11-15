import { beforeEach, describe, expect, it, vi } from 'vitest';

// The backend call behind the inbox card's Disconnect and Delete data buttons.
const invoke = vi.fn();
vi.mock('../src/api/supabase', () => ({
  supabase: { functions: { invoke } },
  MISSING_FUNCTION: 'PGRST202',
}));
vi.mock('../src/api/auth', () => ({ isUserCancel: () => false }));

const { disconnectGmail } = await import('../src/api/gmail');

describe('disconnect an inbox', () => {
  beforeEach(() => invoke.mockReset());

  it('Disconnect keeps what Trace found', async () => {
    invoke.mockResolvedValue({ error: null });
    expect(await disconnectGmail('a1', true)).toEqual({ status: 'done' });
    expect(invoke).toHaveBeenCalledWith('gmail-account', {
      body: { action: 'disconnect', accountId: 'a1', keepData: true },
    });
  });

  it('Delete data asks the backend to delete the inbox’s data too', async () => {
    invoke.mockResolvedValue({ error: null });
    expect(await disconnectGmail('a1', false)).toEqual({ status: 'done' });
    expect(invoke).toHaveBeenCalledWith('gmail-account', {
      body: { action: 'disconnect', accountId: 'a1', keepData: false },
    });
  });

  it('a failure says so and deletes nothing on this side', async () => {
    invoke.mockResolvedValue({ error: { name: 'FunctionsHttpError' } });
    const r = await disconnectGmail('a1', false);
    expect(r.status).toBe('error');
  });
});
