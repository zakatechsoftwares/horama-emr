"use client";
// Tracks in-app navigation so that going *back* to a page can put the user
// exactly where they left it: same scroll positions and the same list
// filters/tabs/search (see useSessionState).
//
// Scrolling in the dashboard never happens on the window (so the browser's own
// scroll restoration does nothing): it happens in .main-area, and on many list
// pages inside a .table-scroll-container (layout-full-height pages). The scroll
// offset of each of those is remembered, matched up by document order.
//
// Works by wrapping history.pushState/replaceState (which Next's router uses for
// every client-side navigation) and listening to popstate (browser Back/Forward
// and router.back()). These all run before React renders the next page, so a
// list page's state initializers can already ask "am I being returned to?".

const SCROLL_KEY = "emr_scroll_positions";
const MAX_SCROLL_ENTRIES = 100;
const SCROLLER_SELECTOR = ".main-area, .table-scroll-container";

let installed = false;
let currentKey = "";
let lastNavWasBack = false;
let hasInAppHistory = false;
let pendingRestore: { key: string; offsets: number[] } | null = null;

const urlKey = (url?: string | URL | null) => {
  try {
    const u = new URL(url ? String(url) : window.location.href, window.location.href);
    return u.pathname + u.search;
  } catch {
    return window.location.pathname + window.location.search;
  }
};

const getScrollers = () => Array.from(document.querySelectorAll<HTMLElement>(SCROLLER_SELECTOR));

function readPositions(): Record<string, number[]> {
  try { return JSON.parse(sessionStorage.getItem(SCROLL_KEY) || "{}"); } catch { return {}; }
}

function savePosition(key: string) {
  if (!key) return;
  try {
    const positions = readPositions();
    delete positions[key]; // re-insert so the newest entries survive trimming
    positions[key] = getScrollers().map((el) => el.scrollTop);
    const keys = Object.keys(positions);
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_SCROLL_ENTRIES))) delete positions[k];
    sessionStorage.setItem(SCROLL_KEY, JSON.stringify(positions));
  } catch { /* storage full/blocked — scroll restore is best-effort */ }
}

export function installNavHistory() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  currentKey = urlKey();

  const origPush = window.history.pushState.bind(window.history);
  const origReplace = window.history.replaceState.bind(window.history);

  window.history.pushState = (data: unknown, unused: string, url?: string | URL | null) => {
    const next = urlKey(url);
    if (next !== currentKey) {
      savePosition(currentKey);
      lastNavWasBack = false;
      pendingRestore = null;
      hasInAppHistory = true;
    }
    currentKey = next;
    return origPush(data, unused, url);
  };

  window.history.replaceState = (data: unknown, unused: string, url?: string | URL | null) => {
    currentKey = urlKey(url);
    return origReplace(data, unused, url);
  };

  window.addEventListener("popstate", () => {
    // location already points at the page being returned to; currentKey is
    // still the page being left.
    savePosition(currentKey);
    currentKey = urlKey();
    lastNavWasBack = true;
    const offsets = readPositions()[currentKey];
    pendingRestore = Array.isArray(offsets) ? { key: currentKey, offsets } : null;
  });
}

/** True while the page now showing was reached via Back/Forward. */
export const isReturningNavigation = () => lastNavWasBack;

/** Whether router.back() would land on a page of this app (vs. leaving it). */
export const canGoBackInApp = () => hasInAppHistory;

/**
 * Called by the dashboard layout after each route change: if this navigation
 * was a Back/Forward, scroll everything back to where the user left this page.
 * Retries for a few seconds because the list's data may still be loading (a
 * container can't scroll that far until its rows arrive), and gives up as soon
 * as the user scrolls or clicks themselves.
 */
export function restoreScrollIfReturning(): () => void {
  const target = pendingRestore;
  if (!target || target.key !== urlKey()) return () => {};
  pendingRestore = null;

  let cancelled = false;
  let frame = 0;
  const started = Date.now();
  const cancel = () => { cancelled = true; };
  const events = ["wheel", "touchstart", "keydown", "mousedown"] as const;
  events.forEach((e) => window.addEventListener(e, cancel, { passive: true, once: true }));

  const tick = () => {
    if (cancelled) return;
    const scrollers = getScrollers();
    let done = scrollers.length >= target.offsets.length;
    target.offsets.forEach((y, i) => {
      const el = scrollers[i];
      if (!el) return;
      if (Math.abs(el.scrollTop - y) >= 2) el.scrollTop = y;
      if (Math.abs(el.scrollTop - y) >= 2) done = false;
    });
    if (!done && Date.now() - started < 4000) frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);

  return () => {
    cancelled = true;
    cancelAnimationFrame(frame);
    events.forEach((e) => window.removeEventListener(e, cancel));
  };
}
