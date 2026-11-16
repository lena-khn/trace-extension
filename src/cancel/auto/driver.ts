/// <reference types="chrome" />
/**
 * Chrome glue for one automatic-cancel run: opens the merchant's page in a normal tab the user can
 * see, injects the bundled engine (dist/cancel-engine.js) on each page load, but ONLY while the tab is
 * on one of the verified script's allowed https origins, and passes protocol messages both ways.
 * Messages from any other tab, or from a page outside the allowed origins, are ignored.
 */
import { originAllowed, parseEngineMessage, type AppMessage, type CancelScript, type EngineMessage } from '../engine/core';
import { originPatterns } from './verify';

export const ENGINE_FILE = 'cancel-engine.js';

/** Asks for access to exactly this script's sites. Must be called straight from the user's click. */
export function requestSiteAccess(script: CancelScript): Promise<boolean> {
  return chrome.permissions.request({ origins: originPatterns(script) });
}

export type Run = {
  send(message: AppMessage): void;
  showTab(): void;
  stop(): void;
};

export async function startRun(
  script: CancelScript,
  hooks: {
    /** The step to start at on this page load, or null: don't start the engine (flow.resumeOnLoad). */
    resumeAt(): string | null;
    /** A page loaded on an allowed origin while resumeAt() was null (e.g. after Confirm). */
    onLoadedWithoutRun(): void;
    onEngine(message: EngineMessage): void;
    onLeft(): void;
    onClosed(): void;
  },
): Promise<Run> {
  const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
  const target = windows.find((w) => w.focused) ?? windows[0];
  const tab = await chrome.tabs.create({ url: script.start_url, active: true, ...(target?.id != null ? { windowId: target.id } : {}) });
  const tabId = tab.id;
  if (tabId == null) throw new Error('tab_not_opened');
  let stopped = false;

  const send = (message: AppMessage) => {
    if (!stopped) void chrome.tabs.sendMessage(tabId, { traceEngineIn: message }).catch(() => {});
  };

  const inject = async (url: string | undefined) => {
    if (!url || !originAllowed(url, script.allowed_origins)) {
      hooks.onLeft();
      return;
    }
    // Never restart the script on a page the run already passed (after Confirm, or all steps done).
    if (hooks.resumeAt() === null) {
      hooks.onLoadedWithoutRun();
      return;
    }
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: [ENGINE_FILE] });
      // Read again: the user may have confirmed while the engine was being injected.
      const resume = hooks.resumeAt();
      if (resume === null) {
        hooks.onLoadedWithoutRun();
        return;
      }
      send({ t: 'run', script, resume });
    } catch {
      // The page navigated while injecting; the next load injects again.
    }
  };

  const onUpdated = (id: number, info: chrome.tabs.OnUpdatedInfo, updated: chrome.tabs.Tab) => {
    if (id === tabId && info.status === 'complete') void inject(updated.url);
  };
  const onRemoved = (id: number) => {
    if (id !== tabId) return;
    cleanup();
    hooks.onClosed();
  };
  const onMessage = (raw: unknown, sender: chrome.runtime.MessageSender) => {
    if (sender.tab?.id !== tabId || !sender.url || !originAllowed(sender.url, script.allowed_origins)) return;
    if (!raw || typeof raw !== 'object' || !('traceEngineOut' in raw)) return;
    const message = parseEngineMessage((raw as { traceEngineOut: unknown }).traceEngineOut);
    if (message) hooks.onEngine(message);
  };
  const cleanup = () => {
    stopped = true;
    chrome.tabs.onUpdated.removeListener(onUpdated);
    chrome.tabs.onRemoved.removeListener(onRemoved);
    chrome.runtime.onMessage.removeListener(onMessage);
  };
  chrome.tabs.onUpdated.addListener(onUpdated);
  chrome.tabs.onRemoved.addListener(onRemoved);
  chrome.runtime.onMessage.addListener(onMessage);

  return {
    send,
    showTab() {
      void chrome.tabs.update(tabId, { active: true }).then((t) => {
        if (t?.windowId != null) void chrome.windows.update(t.windowId, { focused: true });
      }).catch(() => {});
    },
    stop() {
      send({ t: 'abort' });
      cleanup();
    },
  };
}

/** Brings the Cancel window itself to the front (at the Confirm step and when it ends). */
export function showSelf() {
  void chrome.windows.getCurrent().then((w) => {
    if (w.id != null) void chrome.windows.update(w.id, { focused: true, drawAttention: true });
  }).catch(() => {});
}
