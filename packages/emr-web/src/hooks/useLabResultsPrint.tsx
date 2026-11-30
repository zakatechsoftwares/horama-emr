"use client";
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useReactToPrint } from "react-to-print";
import toast from "react-hot-toast";
import { api } from "@/lib/api";
import { PrintableLabReportBatch } from "@/components/print/PrintableLabReportBatch";
import { layoutForPrint, PAGE_WIDTH_PX, PRINT_PAGE_STYLE } from "@/lib/printLayout";
import { usePrintSettings } from "@/hooks/usePrintSettings";

export const MAX_PRINT_PAGES = 2;
// Below this the text is too small to read reliably; the user is asked to print
// fewer results instead of getting an unreadable page.
const MIN_SCALE = 0.55;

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
  const [job, setJob] = useState<{ patient: any; investigations: any[]; reportId: string | null } | null>(null);
  const [scale, setScale] = useState<number | null>(null);
  const [printingKey, setPrintingKey] = useState<string | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const { ready: settingsReady } = usePrintSettings();
  const settingsReadyRef = useRef(settingsReady);
  settingsReadyRef.current = settingsReady;

  const handlePrint = useReactToPrint({
    contentRef,
    pageStyle: PRINT_PAGE_STYLE,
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
      // Record the printout so its QR code can verify it (/verify/LAB_REPORT/<id>).
      // If recording fails the report still prints, just without the QR code.
      const reportId = await api
        .post("/investigations/report-prints", { investigationIds })
        .then((r) => r.data.id as string)
        .catch(() => {
          toast.error("Couldn't register this printout for QR verification; printing without the QR code.");
          return null;
        });
      setScale(null);
      setJob({ patient, investigations: full, reportId });
    } catch {
      toast.error("Failed to load results for printing.");
      setPrintingKey(null);
    }
  }, []);

  // Fit to MAX_PRINT_PAGES and pin the signature/footnote to the foot of the last
  // page (see layoutForPrint).
  useLayoutEffect(() => {
    if (!job || scale !== null) return;
    const el = contentRef.current;
    if (!el) return;
    const s = layoutForPrint(el, MAX_PRINT_PAGES);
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

  // Print once laid out — after the verification QR code has been generated (its
  // space is reserved meanwhile, so the layout doesn't change when it appears).
  useEffect(() => {
    if (!job || scale === null) return;
    let cancelled = false;
    const started = Date.now();
    const tick = () => {
      if (cancelled) return;
      const waiting = (!!contentRef.current?.querySelector("[data-qr-pending]") || !settingsReadyRef.current) && Date.now() - started < 3000;
      if (waiting) {
        requestAnimationFrame(tick);
        return;
      }
      setPrintingKey(null);
      handlePrint();
    };
    requestAnimationFrame(tick);
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job, scale]);

  const printElement = job ? (
    // Laid out (not display:none) so it can be measured, but kept off-screen.
    <div aria-hidden style={{ position: "fixed", left: -10000, top: 0, visibility: "hidden", pointerEvents: "none" }}>
      <div ref={contentRef} style={{ width: PAGE_WIDTH_PX, background: "#fff" }} data-print-scale={scale ?? undefined}>
        <PrintableLabReportBatch patient={job.patient} investigations={job.investigations} reportId={job.reportId} compact />
      </div>
    </div>
  ) : null;

  return { printResults, printingKey, printElement };
}
