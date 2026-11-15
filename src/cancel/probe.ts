import type { PageCheck, Selector } from './contract';

export type ProbeRequest = {
  checks: Record<string, PageCheck>;
  /** Read the visible text of this element (the plan name). */
  read?: Selector;
  /** Click this element, only if it matches exactly one visible element. */
  click?: Selector;
};

export type ProbeResult = {
  matched: Record<string, boolean>;
  read: string | null;
  click: 'clicked' | 'not_found' | 'ambiguous' | null;
};

/**
 * Runs inside the merchant's page (chrome.scripting.executeScript), so it must not use anything
 * from outside its own body. Returns booleans and, for `read`, at most 120 characters of the one
 * element asked for. It never reads cookies, storage, inputs or anything else on the page.
 */
export function probePage(request: ProbeRequest): ProbeResult {
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  const visible = (el: Element) => {
    const html = el as HTMLElement;
    if (html.hidden) return false;
    const style = el.ownerDocument.defaultView?.getComputedStyle(el);
    return !style || (style.display !== 'none' && style.visibility !== 'hidden');
  };
  const find = (sel: Selector): Element[] => {
    let nodes: Element[];
    try {
      nodes = Array.from(document.querySelectorAll(sel.css));
    } catch {
      return [];
    }
    const want = sel.text ? norm(sel.text) : null;
    return nodes.filter((el) => visible(el) && (!want || norm(el.textContent ?? '').includes(want)));
  };
  const check = (c: PageCheck) =>
    (!c.urlIncludes || location.href.includes(c.urlIncludes)) && c.anyOf.some((sel) => find(sel).length > 0);

  const matched: Record<string, boolean> = {};
  for (const [name, c] of Object.entries(request.checks)) matched[name] = check(c);

  let read: string | null = null;
  if (request.read) {
    const el = find(request.read)[0];
    read = el ? norm(el.textContent ?? '').slice(0, 120) : null;
  }

  let click: ProbeResult['click'] = null;
  if (request.click) {
    const hits = find(request.click);
    if (hits.length === 0) click = 'not_found';
    else if (hits.length > 1) click = 'ambiguous';
    else {
      (hits[0] as HTMLElement).click();
      click = 'clicked';
    }
  }
  return { matched, read, click };
}
