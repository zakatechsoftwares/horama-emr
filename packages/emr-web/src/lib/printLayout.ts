/**
 * Page layout for printed lab reports: fits a report onto at most N A4 pages and
 * pins its closing block (signature + footnote) to the bottom of the last page.
 *
 * The browser decides page breaks only when printing, so this works them out in
 * advance from the report's own structure, on a copy laid out at A4 width
 * off-screen:
 *   - `.print-block`   units that must not be split across pages (a test's
 *                      result table, the header). `data-keep-with-next` keeps a
 *                      heading on the same page as the block after it.
 *   - `.print-spacer`  empty space, sized here so that...
 *   - `.print-bottom`  ...the closing block ends exactly at the foot of the last
 *                      page instead of straight after the last result.
 * The matching CSS (break-inside: avoid etc.) is in globals.css.
 */

// A4 with 10mm margins, in CSS px (96 per inch): 190mm x 277mm printable.
export const PAGE_WIDTH_PX = 718;
export const PAGE_HEIGHT_PX = 1047;
export const PRINT_PAGE_STYLE = `
  @page { size: A4; margin: 10mm; }
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
`;
// Keeps room at each page foot (about 8mm) so the browser's own rounding never pushes
// content onto an extra, blank page.
const PAGE_FILL = 0.97;

/** Height the content would take when printed, in layout px, with page-break gaps. */
function simulate(el: HTMLElement, pageHeight: number) {
  const spacer = el.querySelector<HTMLElement>(".print-spacer");
  const bottom = el.querySelector<HTMLElement>(".print-bottom");
  if (spacer) spacer.style.height = "0px";
  const top0 = el.getBoundingClientRect().top;
  const blocks = Array.from(el.querySelectorAll<HTMLElement>(".print-block"));
  let shift = 0;
  let end = 0;
  blocks.forEach((b, i) => {
    const r = b.getBoundingClientRect();
    const top = r.top - top0 + shift;
    let unit = r.height;
    const next = blocks[i + 1];
    if (b.dataset.keepWithNext !== undefined && next) unit = next.getBoundingClientRect().bottom - r.top;
    const pageEnd = (Math.floor(top / pageHeight) + 1) * pageHeight;
    // A block that would straddle a page break moves to the next page (if it fits on one).
    if (top + unit > pageEnd && unit <= pageHeight) shift += pageEnd - top;
    end = Math.max(end, r.bottom - top0 + shift);
  });
  // The spacer's own position is where content really ends (it includes any bottom
  // margin of the last block, which doesn't show up in the block's box).
  if (spacer) end = Math.max(end, spacer.getBoundingClientRect().top - top0 + shift);
  if (blocks.length === 0 && !spacer) end = el.scrollHeight;
  const bottomHeight = bottom ? bottom.getBoundingClientRect().height : 0;
  return { end, bottomHeight };
}

/**
 * Lays `el` out to print on at most `maxPages` pages with its `.print-bottom` block at
 * the foot of the last page. Sets el's width/zoom and the spacer height, and returns
 * the scale used (1 = full size). The element must be rendered (not display:none).
 */
export function layoutForPrint(el: HTMLElement, maxPages: number): number {
  el.style.removeProperty("zoom");
  let scale = 1;
  let pageHeight = PAGE_HEIGHT_PX;
  let fit = { end: 0, bottomHeight: 0 };
  // Measured unzoomed: laid out at width PAGE_WIDTH/scale, everything prints at
  // `scale` times its layout size, and a page holds PAGE_HEIGHT/scale layout px.
  for (let pass = 0; pass < 8; pass++) {
    el.style.width = `${PAGE_WIDTH_PX / scale}px`;
    // Verification QR codes (.print-qr) are kept at full printed size whatever the
    // report's scale: they're sized for a phone camera to read off paper.
    el.style.setProperty("--print-unzoom", String(1 / scale));
    pageHeight = PAGE_HEIGHT_PX / scale;
    fit = simulate(el, pageHeight);
    const needed = fit.end + fit.bottomHeight;
    const capacity = maxPages * pageHeight * PAGE_FILL;
    if (needed <= capacity) break;
    scale = scale * (capacity / needed) * 0.995;
  }
  const usable = pageHeight * PAGE_FILL;
  const pages = Math.min(maxPages, Math.max(1, Math.ceil((fit.end + fit.bottomHeight) / usable)));
  const spacer = el.querySelector<HTMLElement>(".print-spacer");
  if (spacer) {
    // Space up to the point where the closing block ends at the foot of the last page.
    const room = (pages - 1) * pageHeight + usable - fit.end - fit.bottomHeight;
    spacer.style.height = `${Math.max(0, Math.floor(room))}px`;
  }
  el.style.setProperty("--print-unzoom", String(1 / scale));
  el.style.setProperty("zoom", String(scale));
  return scale;
}
