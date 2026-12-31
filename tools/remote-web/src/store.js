// Shared app state: the chosen backend, paired-browser identity, domain
// invalidation from server pushes, and the 30 s clock tick the phone's
// rememberNow mirrors.

import { onNowTick, startNowTicker } from "./i18n.js";

export const store = {
  backend: null,
  paired: false,
  browser: null, // PairedBrowser record when the pairing response carries it
  /** domains → Set<callback>; "all" fans out to every domain. */
  listeners: new Map(),
};

export function onInvalidate(domains, callback) {
  for (const domain of Array.isArray(domains) ? domains : [domains]) {
    if (!store.listeners.has(domain)) store.listeners.set(domain, new Set());
    store.listeners.get(domain).add(callback);
  }
  const off = () => {
    for (const domain of Array.isArray(domains) ? domains : [domains]) {
      store.listeners.get(domain)?.delete(callback);
    }
  };
  return off;
}

export function invalidate(...domains) {
  const flat = domains.flat();
  const targets = new Set(flat.includes("all") ? ["all", ...store.listeners.keys()] : flat);
  for (const domain of targets) {
    for (const cb of store.listeners.get(domain) ?? []) {
      try {
        cb(domain);
      } catch (_) {
        // A page's refresh must never take the others down.
      }
    }
  }
}

// /api/events requires a paired cookie. A rejected EventSource won't revive when
// pairing finishes. A focus check and the pairing form can finish together.
export function markPaired(browser = null) {
  if (browser) store.browser = browser;
  if (store.paired) return false;
  store.paired = true;
  store.backend.subscribeDomains(invalidate);
  return true;
}

export function initClock() {
  startNowTicker();
}

export { onNowTick };
