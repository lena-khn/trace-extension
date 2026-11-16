// COPIED from the trace repo: packages/cancel-engine/src/core.ts (one-click-cancel-v2). Keep identical;
// tests/autoCancel.test.ts checks the copy against that file when it is present.
/**
 * Trace cancel engine: the shared, dependency-free core (docs/one-click-cancel-spec.md §7A.3–7A.5).
 *
 * Used by the app (verify + validate before anything runs), by the in-page interpreter (engine.ts,
 * bundled into the app binary), and by the signing tool. No imports, no DOM, no network.
 *
 * Scripts are DATA: a fixed set of step kinds interpreted by code that ships in the reviewed binary.
 * A script can't add a capability; one that needs a newer engine is refused.
 */

/** Bump only with a new interpreter build (and a new App Store / Play review). */
export const ENGINE_VERSION = 1;

/** Text sent to the app for display (never to Trace's servers) is capped at this length. */
export const MAX_TEXT = 160;

/** Marker on every selector or text not yet recorded on a real account. Such a script never runs. */
export const UNVERIFIED_MARKER = '[CONFIRM-SCRIPT]';

export const STEP_KINDS = ['navigate', 'wait', 'click', 'select_reason', 'scroll_into_view', 'final'] as const;
export type StepKind = (typeof STEP_KINDS)[number];
export const ROLES = ['button', 'link', 'radio', 'checkbox', 'menuitem', 'tab'] as const;
export type Role = (typeof ROLES)[number];
export const PLATFORMS = ['ios', 'android', 'chrome_ext'] as const;
export type Platform = (typeof PLATFORMS)[number];

export type Find = {
  role?: Role;
  text_any?: string[];
  css_fallback?: string;
  /** True while the selector/text is a placeholder ([CONFIRM-SCRIPT]). */
  unverified?: boolean;
};
export type Condition = { url_match?: string[]; text_any?: string[]; selector_any?: string[] };
export type Step = {
  id: string;
  kind: StepKind;
  find?: Find;
  until?: Condition;
  url?: string;
  timeout_ms?: number;
  /** select_reason only: the step may be skipped when nothing matches. */
  optional?: boolean;
  /** final only: read up to max_chars of the text around the final button, on the device. */
  summary?: { read_text_near: string; max_chars: number };
};
export type RetentionSkip = { id: string; find: Find; only_if_text_present: string[] };
export type CancelScript = {
  guide_key: string;
  version: number;
  engine: number;
  verified_at: string | null;
  platforms: Platform[];
  start_url: string;
  allowed_origins: string[];
  login?: { detect: Condition; done: Condition; show_page: boolean };
  challenge_detect?: Condition;
  steps: Step[];
  retention_skips: RetentionSkip[];
  stop_if_text_present: string[];
  success?: Condition;
  timeouts_ms: { step: number; total: number };
  /** Free-text maintainer note; never interpreted. */
  review?: string;
};

// -------------------------------------------------------------------------------------------------
// Messages (§7A.4). App -> engine and engine -> app. Anything else is ignored.

export type AppMessage =
  | { t: 'run'; script: CancelScript; resume?: string }
  | { t: 'confirm'; stepId: string }
  | { t: 'abort' };

export type FailCode =
  | 'not_found'
  | 'ambiguous'
  | 'timeout'
  | 'origin'
  | 'fee_screen'
  | 'name_changed'
  | 'invalid_script'
  | 'engine_too_old'
  | 'unverified_script'
  | 'navigate_blocked';

export type EngineMessage =
  | { t: 'step_ok'; id: string }
  | { t: 'step_failed'; id: string; code: FailCode }
  | { t: 'retention_skipped'; id: string }
  | { t: 'login_required' }
  | { t: 'challenge' }
  | { t: 'fee_shown'; text: string }
  | { t: 'final_ready'; id: string; summary: string }
  | { t: 'merchant_ack' }
  | { t: 'done_unknown' };

const ID = /^[a-z0-9_.-]{1,80}$/;
const KEY = /^[a-z0-9_]{1,60}$/;
const FAIL_CODES: readonly FailCode[] = [
  'not_found', 'ambiguous', 'timeout', 'origin', 'fee_screen', 'name_changed', 'invalid_script',
  'engine_too_old', 'unverified_script', 'navigate_blocked',
];

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isStringArray = (value: unknown, max = 50): value is string[] =>
  Array.isArray(value) && value.length <= max && value.every((item) => typeof item === 'string' && item.length <= 200);
const onlyKeys = (value: Json, keys: readonly string[]) => Object.keys(value).every((key) => keys.includes(key));
const shortText = (value: unknown): value is string => typeof value === 'string' && value.length <= MAX_TEXT;

/** Strict check of a message the engine posted. Returns null for anything not in the protocol. */
export function parseEngineMessage(raw: unknown): EngineMessage | null {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    if (raw.length > 2000) return null;
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!isObject(value) || typeof value.t !== 'string') return null;
  const m = value;
  switch (m.t) {
    case 'step_ok':
    case 'retention_skipped':
      return onlyKeys(m, ['t', 'id']) && typeof m.id === 'string' && ID.test(m.id) ? { t: m.t, id: m.id } : null;
    case 'step_failed':
      return onlyKeys(m, ['t', 'id', 'code']) && typeof m.id === 'string' && ID.test(m.id) &&
        FAIL_CODES.includes(m.code as FailCode)
        ? { t: 'step_failed', id: m.id, code: m.code as FailCode }
        : null;
    case 'login_required':
    case 'challenge':
    case 'merchant_ack':
    case 'done_unknown':
      return onlyKeys(m, ['t']) ? { t: m.t } : null;
    case 'fee_shown':
      return onlyKeys(m, ['t', 'text']) && shortText(m.text) ? { t: 'fee_shown', text: m.text } : null;
    case 'final_ready':
      return onlyKeys(m, ['t', 'id', 'summary']) && typeof m.id === 'string' && ID.test(m.id) && shortText(m.summary)
        ? { t: 'final_ready', id: m.id, summary: m.summary }
        : null;
    default:
      return null;
  }
}

/** Strict check of a message the app sent (the engine trusts nothing else). */
export function parseAppMessage(raw: unknown): AppMessage | null {
  if (!isObject(raw) || typeof raw.t !== 'string') return null;
  if (raw.t === 'abort') return onlyKeys(raw, ['t']) ? { t: 'abort' } : null;
  if (raw.t === 'confirm') {
    return onlyKeys(raw, ['t', 'stepId']) && typeof raw.stepId === 'string' && ID.test(raw.stepId)
      ? { t: 'confirm', stepId: raw.stepId }
      : null;
  }
  if (raw.t === 'run') {
    if (!onlyKeys(raw, ['t', 'script', 'resume'])) return null;
    if (raw.resume !== undefined && (typeof raw.resume !== 'string' || !ID.test(raw.resume))) return null;
    const checked = validateScript(raw.script);
    return checked.ok
      ? { t: 'run', script: checked.script, ...(raw.resume ? { resume: raw.resume as string } : {}) }
      : null;
  }
  return null;
}

// -------------------------------------------------------------------------------------------------
// Script validation (mirrors schema.json).

function checkFind(value: unknown, path: string, errors: string[]) {
  if (!isObject(value) || !onlyKeys(value, ['role', 'text_any', 'css_fallback', 'unverified'])) {
    errors.push(`${path}: invalid find`);
    return;
  }
  if (value.role !== undefined && !ROLES.includes(value.role as Role)) errors.push(`${path}.role`);
  if (value.text_any !== undefined && !isStringArray(value.text_any, 20)) errors.push(`${path}.text_any`);
  if (value.css_fallback !== undefined && (typeof value.css_fallback !== 'string' || value.css_fallback.length > 200)) {
    errors.push(`${path}.css_fallback`);
  }
  if (value.unverified !== undefined && typeof value.unverified !== 'boolean') errors.push(`${path}.unverified`);
  if (value.text_any === undefined && value.css_fallback === undefined) errors.push(`${path}: needs text_any or css_fallback`);
}

function checkCondition(value: unknown, path: string, errors: string[]) {
  if (!isObject(value) || !onlyKeys(value, ['url_match', 'text_any', 'selector_any'])) {
    errors.push(`${path}: invalid condition`);
    return;
  }
  for (const key of ['url_match', 'text_any', 'selector_any'] as const) {
    if (value[key] !== undefined && !isStringArray(value[key], 20)) errors.push(`${path}.${key}`);
  }
  for (const pattern of (value.url_match as string[] | undefined) ?? []) {
    if (!/^(https:\/\/|\*)/.test(pattern)) errors.push(`${path}.url_match: ${pattern}`);
  }
}

const httpsOrigin = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === value;
  } catch {
    return false;
  }
};

/**
 * Checks a script against the format. Draft scripts (with the [CONFIRM-SCRIPT] marker) are valid
 * data but `runnable` is false: the engine and the app refuse them.
 */
export function validateScript(value: unknown):
  | { ok: true; script: CancelScript; runnable: boolean }
  | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!isObject(value)) return { ok: false, errors: ['not an object'] };
  const allowed = [
    'guide_key', 'version', 'engine', 'verified_at', 'platforms', 'start_url', 'allowed_origins', 'login',
    'challenge_detect', 'steps', 'retention_skips', 'stop_if_text_present', 'success', 'timeouts_ms', 'review',
  ];
  for (const key of Object.keys(value)) if (!allowed.includes(key)) errors.push(`unknown field ${key}`);
  if (typeof value.guide_key !== 'string' || !KEY.test(value.guide_key)) errors.push('guide_key');
  if (!Number.isInteger(value.version) || (value.version as number) < 1) errors.push('version');
  if (!Number.isInteger(value.engine) || (value.engine as number) < 1) errors.push('engine');
  if (value.verified_at !== null && (typeof value.verified_at !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.verified_at))) {
    errors.push('verified_at');
  }
  if (!Array.isArray(value.platforms) || value.platforms.length === 0 ||
      !value.platforms.every((p) => PLATFORMS.includes(p as Platform))) errors.push('platforms');
  if (!isStringArray(value.allowed_origins, 10) || value.allowed_origins.length === 0 ||
      !value.allowed_origins.every(httpsOrigin)) errors.push('allowed_origins');
  if (typeof value.start_url !== 'string' || !value.start_url.startsWith('https://')) {
    errors.push('start_url');
  } else if (isStringArray(value.allowed_origins) && !value.allowed_origins.includes(new URL(value.start_url).origin)) {
    errors.push('start_url not in allowed_origins');
  }
  if (value.login !== undefined) {
    const login = value.login;
    if (!isObject(login) || !onlyKeys(login, ['detect', 'done', 'show_page']) || typeof login.show_page !== 'boolean') {
      errors.push('login');
    } else {
      checkCondition(login.detect, 'login.detect', errors);
      checkCondition(login.done, 'login.done', errors);
    }
  }
  if (value.challenge_detect !== undefined) checkCondition(value.challenge_detect, 'challenge_detect', errors);
  if (value.success !== undefined) checkCondition(value.success, 'success', errors);
  if (!isStringArray(value.stop_if_text_present, 30)) errors.push('stop_if_text_present');
  const timeouts = value.timeouts_ms;
  if (!isObject(timeouts) || !onlyKeys(timeouts, ['step', 'total']) ||
      !Number.isInteger(timeouts.step) || !Number.isInteger(timeouts.total) ||
      (timeouts.step as number) < 1000 || (timeouts.step as number) > 60000 ||
      (timeouts.total as number) < (timeouts.step as number) || (timeouts.total as number) > 300000) {
    errors.push('timeouts_ms');
  }
  if (value.review !== undefined && (typeof value.review !== 'string' || value.review.length > 1000)) errors.push('review');

  const ids = new Set<string>();
  if (!Array.isArray(value.steps) || value.steps.length === 0 || value.steps.length > 20) {
    errors.push('steps');
  } else {
    value.steps.forEach((step, index) => {
      const path = `steps[${index}]`;
      if (!isObject(step) || !onlyKeys(step, ['id', 'kind', 'find', 'until', 'url', 'timeout_ms', 'optional', 'summary'])) {
        errors.push(path);
        return;
      }
      if (typeof step.id !== 'string' || !ID.test(step.id) || ids.has(step.id)) errors.push(`${path}.id`);
      ids.add(step.id as string);
      if (!STEP_KINDS.includes(step.kind as StepKind)) errors.push(`${path}.kind`);
      if (step.timeout_ms !== undefined && (!Number.isInteger(step.timeout_ms) || (step.timeout_ms as number) > 60000)) {
        errors.push(`${path}.timeout_ms`);
      }
      if (step.optional !== undefined && (typeof step.optional !== 'boolean' || step.kind !== 'select_reason')) {
        errors.push(`${path}.optional: select_reason only`);
      }
      if (step.kind === 'navigate') {
        if (typeof step.url !== 'string' || !step.url.startsWith('https://')) errors.push(`${path}.url`);
        else if (isStringArray(value.allowed_origins) && !value.allowed_origins.includes(new URL(step.url).origin)) {
          errors.push(`${path}.url not in allowed_origins`);
        }
      } else if (step.url !== undefined) {
        errors.push(`${path}.url: navigate only`);
      }
      if (step.kind === 'wait') {
        checkCondition(step.until, `${path}.until`, errors);
      } else if (step.kind !== 'navigate') {
        checkFind(step.find, `${path}.find`, errors);
      }
      if (step.summary !== undefined) {
        const summary = step.summary;
        if (step.kind !== 'final' || !isObject(summary) || typeof summary.read_text_near !== 'string' ||
            !Number.isInteger(summary.max_chars) || (summary.max_chars as number) > MAX_TEXT) {
          errors.push(`${path}.summary`);
        }
      }
    });
    const finals = value.steps.filter((step) => isObject(step) && step.kind === 'final');
    if (finals.length !== 1 || (value.steps[value.steps.length - 1] as Json)?.kind !== 'final') {
      errors.push('exactly one final step, and it is last');
    }
  }
  if (!Array.isArray(value.retention_skips) || value.retention_skips.length > 10) {
    errors.push('retention_skips');
  } else {
    value.retention_skips.forEach((skip, index) => {
      const path = `retention_skips[${index}]`;
      if (!isObject(skip) || !onlyKeys(skip, ['id', 'find', 'only_if_text_present']) ||
          typeof skip.id !== 'string' || !ID.test(skip.id) ||
          !isStringArray(skip.only_if_text_present, 20) || skip.only_if_text_present.length === 0) {
        errors.push(path);
        return;
      }
      checkFind(skip.find, `${path}.find`, errors);
    });
  }
  if (errors.length) return { ok: false, errors };
  const runnable = !JSON.stringify(value).includes(UNVERIFIED_MARKER) && !/"unverified":true/.test(JSON.stringify(value));
  return { ok: true, script: value as unknown as CancelScript, runnable };
}

// -------------------------------------------------------------------------------------------------
// URL patterns: '*' matches any run of characters; everything else is literal.

export function urlMatches(url: string, patterns: readonly string[] | undefined): boolean {
  if (!patterns?.length) return false;
  return patterns.some((pattern) => {
    const source = pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\/]/g, '\\$&')).join('.*');
    return new RegExp(`^${source}$`).test(url);
  });
}

export function originAllowed(url: string, allowedOrigins: readonly string[]): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && allowedOrigins.includes(parsed.origin);
  } catch {
    return false;
  }
}

// -------------------------------------------------------------------------------------------------
// Canonical JSON (RFC 8785, JCS): sorted keys (UTF-16 code units), ES number form, no whitespace.

export function canonicalize(value: unknown): string {
  if (value === null || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('canonicalize: non-finite number');
    return JSON.stringify(value);
  }
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalize(item === undefined ? null : item)).join(',')}]`;
  if (typeof value === 'object') {
    const object = value as Record<string, unknown>;
    const keys = Object.keys(object).filter((key) => object[key] !== undefined).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalize(object[key])}`).join(',')}}`;
  }
  throw new Error(`canonicalize: unsupported ${typeof value}`);
}

// -------------------------------------------------------------------------------------------------
// Integrity (§7A.5): sha256 of the canonical body, Ed25519 signature of that hex string.

export type ScriptEntry = {
  guide_key: string;
  version: number;
  body: unknown;
  sha256: string;
  signature: string;
  key_id: string;
  min_engine_version: number;
};

/** Crypto the caller provides: WebCrypto on Deno/browsers, @noble on the phone. */
export type Crypto = {
  sha256(bytes: Uint8Array): Promise<Uint8Array>;
  verifyEd25519(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array): Promise<boolean>;
};

export type VerifyFailure =
  | 'malformed'
  | 'key_unknown'
  | 'hash_mismatch'
  | 'signature_invalid'
  | 'engine_too_old'
  | 'schema_invalid'
  | 'identity_mismatch'
  | 'unverified_script';

export const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

export function fromBase64(text: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = text.replace(/=+$/, '');
  if (!/^[A-Za-z0-9+/]*$/.test(clean)) throw new Error('base64');
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of clean) {
    buffer = (buffer << 6) | alphabet.indexOf(char);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return new Uint8Array(out);
}

const utf8 = (text: string) => new TextEncoder().encode(text);

/**
 * Verifies one served script before anything runs it: known key, hash of the canonical body, the
 * signature, the engine version, the format, and that it isn't a draft. Any failure means "never
 * run it" and the caller falls back to the merchant's page.
 */
export async function verifyScriptEntry(
  entry: unknown,
  publicKeys: Readonly<Record<string, string>>,
  crypto: Crypto,
  engineVersion: number = ENGINE_VERSION,
): Promise<{ ok: true; script: CancelScript } | { ok: false; reason: VerifyFailure }> {
  if (!isObject(entry)) return { ok: false, reason: 'malformed' };
  const e = entry as Partial<ScriptEntry>;
  if (typeof e.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(e.sha256) ||
      typeof e.signature !== 'string' || typeof e.key_id !== 'string' ||
      typeof e.guide_key !== 'string' || !Number.isInteger(e.version) || !Number.isInteger(e.min_engine_version)) {
    return { ok: false, reason: 'malformed' };
  }
  const key = publicKeys[e.key_id];
  if (!key) return { ok: false, reason: 'key_unknown' };
  if ((e.min_engine_version as number) > engineVersion) return { ok: false, reason: 'engine_too_old' };

  let canonical: string;
  try {
    canonical = canonicalize(e.body);
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  const digest = toHex(await crypto.sha256(utf8(canonical)));
  if (digest !== e.sha256) return { ok: false, reason: 'hash_mismatch' };
  let valid = false;
  try {
    valid = await crypto.verifyEd25519(fromBase64(key), utf8(e.sha256), fromBase64(e.signature));
  } catch {
    valid = false;
  }
  if (!valid) return { ok: false, reason: 'signature_invalid' };

  const checked = validateScript(e.body);
  if (!checked.ok) return { ok: false, reason: 'schema_invalid' };
  if (checked.script.guide_key !== e.guide_key || checked.script.version !== e.version) {
    return { ok: false, reason: 'identity_mismatch' };
  }
  if (checked.script.engine > engineVersion) return { ok: false, reason: 'engine_too_old' };
  if (!checked.runnable) return { ok: false, reason: 'unverified_script' };
  return { ok: true, script: checked.script };
}

/** WebCrypto implementation (Deno, browsers with Ed25519, Node 20+). */
export function webCrypto(subtle: SubtleCrypto): Crypto {
  // Copies into a fresh ArrayBuffer: WebCrypto wants BufferSource over a plain ArrayBuffer.
  const buffer = (bytes: Uint8Array) => bytes.slice().buffer as ArrayBuffer;
  return {
    async sha256(bytes) {
      return new Uint8Array(await subtle.digest('SHA-256', buffer(bytes)));
    },
    async verifyEd25519(publicKey, message, signature) {
      const key = await subtle.importKey('raw', buffer(publicKey), { name: 'Ed25519' }, false, ['verify']);
      return subtle.verify({ name: 'Ed25519' }, key, buffer(signature), buffer(message));
    },
  };
}
