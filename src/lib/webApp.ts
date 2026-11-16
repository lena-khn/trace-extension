/**
 * The Trace Web App, as the extension talks to it. Pure (no Chrome APIs) so the build and the tests
 * use the same rules.
 */

/** The Web App's origin (scheme, host, port), or null for a missing or unsafe address. */
export function webAppOrigin(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    // Only https, except a local development server.
    if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) return null;
    return u.origin;
  } catch {
    return null;
  }
}

/**
 * The manifest's externally_connectable: only the Web App's pages may message this extension (Chrome
 * enforces it; the background checks the sender's origin again). No address: no field at all.
 */
export function externallyConnectable(url: string | null | undefined): { matches: string[] } | null {
  const origin = webAppOrigin(url);
  return origin ? { matches: [`${origin}/*`] } : null;
}

/** Messages the Web App may send; anything else is ignored. */
export type WebAppMessage =
  | { type: 'trace:who' }
  | { type: 'trace:handoff' }
  /** "Cancel automatically": open the Cancel window for this subscription (nothing runs until the user starts it there). */
  | { type: 'trace:cancel'; subscriptionId: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function asWebAppMessage(value: unknown): WebAppMessage | null {
  const v = value as { type?: unknown; subscriptionId?: unknown } | null;
  const type = v?.type;
  if (type === 'trace:who' || type === 'trace:handoff') return { type };
  if (type === 'trace:cancel' && typeof v?.subscriptionId === 'string' && UUID.test(v.subscriptionId))
    return { type, subscriptionId: v.subscriptionId.toLowerCase() };
  return null;
}

/** The Cancel window's page, for one subscription. */
export function cancelWindowPath(subscriptionId: string): string {
  return `cancel/auto/index.html?sub=${encodeURIComponent(subscriptionId)}`;
}
