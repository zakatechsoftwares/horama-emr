// Opening a page in a new tab, honestly (review S7, second recheck).
// window.open(url, "_blank", "noopener") ALWAYS returns null (HTML standard), so it cannot tell a blocked
// popup from one that opened. Open without that feature, then cut the link back to this page at once:
// the new page has not loaded yet, so it never gets a handle on the EMR tab.
export function openNewTab(url: string, win: Pick<Window, "open"> = window): boolean {
  let w: Window | null = null;
  try { w = win.open(url, "_blank"); } catch { return false; }
  if (!w) return false;
  try { w.opener = null; } catch { /* some browsers forbid it; the page was still opened */ }
  return true;
}
