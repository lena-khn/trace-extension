/**
 * Checks every served cancellation script before the extension runs anything: a known Trace key, the
 * sha256 of the canonical body, the Ed25519 signature, the engine version, the format, and that it
 * isn't a draft (verifyScriptEntry in the shared engine). Anything that fails is never run.
 *
 * @noble does the crypto (audited, no dependencies, bundled in the extension: no remote code), so it
 * works on every Chrome this extension supports, with or without WebCrypto Ed25519.
 */
import * as ed from '@noble/ed25519';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { verifyScriptEntry, type CancelScript, type Crypto, type VerifyFailure } from '../engine/core';

ed.hashes.sha512 = sha512;

export const nobleCrypto: Crypto = {
  sha256: async (bytes) => sha256(bytes),
  verifyEd25519: async (publicKey, message, signature) => {
    try {
      return ed.verify(signature, message, publicKey);
    } catch {
      return false;
    }
  },
};

/**
 * Trace's script-signing public keys, by key_id (base64, 32 bytes). EMPTY until a maintainer makes
 * the signing key on their own machine (scripts/sign-cancel-script.mjs in the trace repo) and adds
 * the public half here. The private key never enters this repository, Supabase or CI. With no key,
 * every script is rejected (key_unknown) and Trace opens the official page instead.
 */
export const SCRIPT_PUBLIC_KEYS: Readonly<Record<string, string>> = {};

export type Verified = {
  scripts: Record<string, CancelScript>;
  rejected: { guideKey: string | null; reason: VerifyFailure }[];
};

export async function verifyScripts(
  entries: unknown[],
  keys: Readonly<Record<string, string>> = SCRIPT_PUBLIC_KEYS,
  crypto: Crypto = nobleCrypto,
): Promise<Verified> {
  const out: Verified = { scripts: {}, rejected: [] };
  for (const entry of entries) {
    const result = await verifyScriptEntry(entry, keys, crypto);
    const guideKey = entry && typeof entry === 'object' && typeof (entry as { guide_key?: unknown }).guide_key === 'string'
      ? (entry as { guide_key: string }).guide_key
      : null;
    if (result.ok && result.script.platforms.includes('chrome_ext')) out.scripts[result.script.guide_key] = result.script;
    else out.rejected.push({ guideKey, reason: result.ok ? 'schema_invalid' : result.reason });
  }
  return out;
}

/** The host permission patterns a script needs: its allowed origins, https only. */
export function originPatterns(script: Pick<CancelScript, 'allowed_origins'>): string[] {
  return script.allowed_origins
    .filter((o) => /^https:\/\/[a-z0-9.-]+$/i.test(o))
    .map((o) => `${o}/*`);
}
