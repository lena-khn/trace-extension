/// <reference types="chrome" />
import type { MerchantScript } from './contract';
import { probePage, type ProbeRequest, type ProbeResult } from './probe';
import type { TabDriver } from './runner';

/**
 * Asks Chrome for access to this merchant's domains only, at the moment the user taps Cancel
 * (Chrome requires that click). Nothing is granted at install.
 */
export function requestMerchantAccess(script: MerchantScript): Promise<boolean> {
  return chrome.permissions.request({ origins: script.domains.map((d) => `https://${d}/*`) });
}

/** The real browser: a visible tab the user can watch and close at any time. */
export function chromeDriver(): TabDriver {
  return {
    async open(url) {
      const tab = await chrome.tabs.create({ url, active: true });
      if (tab.id === undefined) throw new Error('no tab');
      return tab.id;
    },

    async navigate(tabId, url) {
      await chrome.tabs.update(tabId, { url });
    },

    waitForLoad(tabId, timeoutMs) {
      return new Promise((resolve) => {
        let settled = false;
        const finish = (state: 'loaded' | 'closed' | 'timeout') => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          chrome.tabs.onUpdated.removeListener(onUpdated);
          chrome.tabs.onRemoved.removeListener(onRemoved);
          resolve(state);
        };
        const onUpdated = (id: number, info: chrome.tabs.OnUpdatedInfo) => {
          if (id === tabId && info.status === 'complete') finish('loaded');
        };
        const onRemoved = (id: number) => {
          if (id === tabId) finish('closed');
        };
        const timer = setTimeout(() => finish('timeout'), timeoutMs);
        chrome.tabs.onUpdated.addListener(onUpdated);
        chrome.tabs.onRemoved.addListener(onRemoved);
        chrome.tabs
          .get(tabId)
          .then((tab) => tab.status === 'complete' && finish('loaded'))
          .catch(() => finish('closed'));
      });
    },

    async host(tabId) {
      try {
        // Chrome only shows the URL of a tab on a domain Trace was granted: anything else is null.
        const tab = await chrome.tabs.get(tabId);
        return tab.url ? new URL(tab.url).host : null;
      } catch {
        return null;
      }
    },

    async probe(tabId, request: ProbeRequest) {
      try {
        const [frame] = await chrome.scripting.executeScript({
          target: { tabId },
          func: probePage,
          args: [request],
        });
        return (frame?.result as ProbeResult | undefined) ?? null;
      } catch {
        // Gone, or the page refused the check: either way nothing more happens in it.
        const exists = await chrome.tabs.get(tabId).then(
          () => true,
          () => false,
        );
        if (exists) throw new Error('probe_failed');
        return null;
      }
    },

    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => Date.now(),
  };
}

export function extensionVersion(): string {
  return typeof chrome !== 'undefined' && chrome.runtime?.getManifest ? chrome.runtime.getManifest().version : '0.0.0';
}

export function browserName(): string {
  const brands = (navigator as Navigator & { userAgentData?: { brands: { brand: string; version: string }[] } })
    .userAgentData?.brands;
  const edge = brands?.find((b) => b.brand === 'Microsoft Edge');
  const chromeBrand = brands?.find((b) => b.brand === 'Google Chrome' || b.brand === 'Chromium');
  const pick = edge ?? chromeBrand;
  return pick ? `${edge ? 'edge' : 'chrome'} ${pick.version}` : 'chrome';
}

export function currentEnvironment(): 'chrome' | 'edge' {
  return browserName().startsWith('edge') ? 'edge' : 'chrome';
}
