import { describe, expect, it } from 'vitest';
import { SIGN_IN_SCOPES, googleAuthUrl, parseGoogleReturn } from '../src/api/oneStep';

const REDIRECT = 'https://bdmdbdgnidbjhfleaiaaihdbpgjhpedn.chromiumapp.org/google';

describe('one-window Google sign-in in the extension', () => {
  it('asks Google for sign-in and read-only Gmail only, returning to the extension', () => {
    const url = new URL(googleAuthUrl('client-1', REDIRECT, 'state-1'));
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('client_id')).toBe('client-1');
    expect(url.searchParams.get('redirect_uri')).toBe(REDIRECT);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('state')).toBe('state-1');
    expect(url.searchParams.get('scope')).toBe(SIGN_IN_SCOPES);
    expect(SIGN_IN_SCOPES).not.toMatch(/gmail\.(modify|send|compose)|mail\.google\.com/);
  });

  it('reads the code back only with the matching state', () => {
    expect(parseGoogleReturn(`${REDIRECT}?code=abc&state=s1`, 's1')).toEqual({ code: 'abc' });
    expect(parseGoogleReturn(`${REDIRECT}?code=abc&state=other`, 's1')).toBe('failed');
    expect(parseGoogleReturn(`${REDIRECT}?error=access_denied&state=s1`, 's1')).toBe('cancelled');
    expect(parseGoogleReturn(`${REDIRECT}?state=s1`, 's1')).toBe('failed');
  });
});
