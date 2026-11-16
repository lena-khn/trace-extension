/**
 * The cancel engine's content script (dist/cancel-engine.js, built on its own as one classic script).
 * Injected by the Cancel window with chrome.scripting.executeScript, only into the tab Trace opened,
 * only while that tab is on one of the verified script's allowed origins. It runs in Chrome's isolated
 * world, so the merchant's page can't see or call it.
 *
 * In: {traceEngineIn: AppMessage} from the Cancel window. Out: {traceEngineOut: EngineMessage}.
 * The engine itself (engine.ts) never reads inputs, cookies or storage and never makes network calls.
 */
import { install, type PageWindow } from './engine';

type Guarded = Window & { __traceCancelEngine?: (raw: unknown) => void };

(() => {
  const win = window as Guarded;
  if (win.__traceCancelEngine) return;
  const receive = install(win as unknown as PageWindow, (message) => {
    void chrome.runtime.sendMessage({ traceEngineOut: message }).catch(() => {});
  });
  Object.defineProperty(win, '__traceCancelEngine', { value: receive });
  chrome.runtime.onMessage.addListener((raw: unknown) => {
    if (raw && typeof raw === 'object' && 'traceEngineIn' in raw) receive((raw as { traceEngineIn: unknown }).traceEngineIn);
  });
})();
