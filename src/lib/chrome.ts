/// <reference types="chrome" />

/** True inside the extension; false on the dev design preview, which runs as a normal web page. */
export function hasChromeApis(): boolean {
  return typeof chrome !== 'undefined' && !!chrome.sidePanel;
}

/** The popup's window, read when the popup opens so the click handler can stay synchronous. */
export async function currentWindowId(): Promise<number | null> {
  if (!hasChromeApis()) return null;
  const win = await chrome.windows.getCurrent();
  return win.id ?? null;
}

/**
 * Chrome only opens the side panel in direct response to a click, so this must be called
 * straight from the click handler without awaiting anything first.
 */
export function openSidePanel(windowId: number | null): void {
  if (!hasChromeApis() || windowId === null) return;
  void chrome.sidePanel.open({ windowId }).then(() => window.close());
}
