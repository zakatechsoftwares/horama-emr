"use client";
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useReactToPrint } from "react-to-print";
import toast from "react-hot-toast";
import { api } from "@/lib/api";
import { PrintableLabReportBatch } from "@/components/print/PrintableLabReportBatch";

// A4 with 10mm margins, in CSS px (96 per inch): 190mm x 277mm of printable area.
const PAGE_WIDTH_PX = 718;
const PAGE_HEIGHT_PX = 1047;
export const MAX_PRINT_PAGES = 2;
// Leaves room for where the browser chooses to break the page (it won't split a
// table row), so content measured as "fits" really does fit.
const FIT_SAFETY = 0.94;
// Below this the text is too small to read reliably; the user is asked to print
// fewer results instead of getting an unreadable page.
const MIN_SCALE = 0.55;

const PAGE_STYLE = `
  @page { size: A4; margin: 10mm; }
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
`;

/**
 * Prints a chosen set of one patient's lab results as a single report that fits on
 * at most two A4 pages: the report is laid out at A4 width off-screen, measured,
 * and scaled down (CSS zoom) just enough to fit. If the selection would need to
 * be shrunk past legibility, nothing is printed and the user is asked to select
 * fewer results.
 *
 * Usage: const { printResults, printingKey, printElement } = useLabResultsPrint();
 * render {printElement} somewhere on the page, then printResults(key, patient, ids).
 */
export function useLabResultsPrint() {
  const [job, setJob] = useState<{ patient: any; investigations: any[] } | null>(null);
  const [scale, setScale] = useState<number | null>(null);
  const [printingKey, setPrintingKey] = useState<string | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const handlePrint = useReactToPrint({
    contentRef,
    pageStyle: PAGE_STYLE,
    documentTitle: job ? `LabReport-${job.patient.hospitalNumber}` : "LabReport",
    onAfterPrint: () => {
      setJob(null);
      setScale(null);
    },
  });

  const printResults = useCallback(async (key: string, patient: any, investigationIds: string[]) => {
    if (investigationIds.length === 0) {
      toast.error("Select at least one completed result to print.");
      return;
    }
    setPrintingKey(key);
    try {
      const full = await Promise.all(investigationIds.map((id) => api.get(`/investigations/${id}`).then((r) => r.data)));
      setScale(null);
      setJob({ patient, investigations: full });
    } catch {
      toast.error("Failed to load results for printing.");
      setPrintingKey(null);
    }
  }, []);

  // Fit to MAX_PRINT_PAGES: measure at A4 width, shrink, re-measure (narrower
  // effective text wraps less once zoomed out, so a couple of passes converge).
  useLayoutEffect(() => {
    if (!job || scale !== null) return;
    const el = contentRef.current;
    if (!el) return;
    const target = PAGE_HEIGHT_PX * MAX_PRINT_PAGES * FIT_SAFETY;
    // Measured without zoom applied (browsers differ in whether zoomed boxes report
    // zoomed sizes): laid out at width PAGE_WIDTH/s, the printed height is that
    // layout height times s.
    el.style.removeProperty("zoom");
    let s = 1;
    for (let pass = 0; pass < 6; pass++) {
      el.style.width = `${PAGE_WIDTH_PX / s}px`;
      const printedHeight = el.scrollHeight * s;
      if (printedHeight <= target) break;
      s = s * (target / printedHeight);
    }
    el.style.width = `${PAGE_WIDTH_PX / s}px`;
    el.style.setProperty("zoom", String(s));
    if (s < MIN_SCALE) {
      toast.error(
        `These results don't fit on ${MAX_PRINT_PAGES} pages at a readable size. Please select fewer results and print them in separate batches.`,
        { duration: 7000 }
      );
      setJob(null);
      setPrintingKey(null);
      return;
    }
    setScale(s);
  }, [job, scale]);

  useEffect(() => {
    if (job && scale !== null) {
      setPrintingKey(null);
      handlePrint();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job, scale]);

  const printElement = job ? (
    // Laid out (not display:none) so it can be measured, but kept off-screen.
    <div aria-hidden style={{ position: "fixed", left: -10000, top: 0, visibility: "hidden", pointerEvents: "none" }}>
      <div ref={contentRef} style={{ width: PAGE_WIDTH_PX, background: "#fff" }} data-print-scale={scale ?? undefined}>
        <PrintableLabReportBatch patient={job.patient} investigations={job.investigations} compact />
      </div>
    </div>
  ) : null;

  return { printResults, printingKey, printElement };
}
