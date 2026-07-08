"use client";
import { useEffect, useRef } from "react";

/**
 * Hook to listen for barcode scanner input globally.
 * Scanners typically emit characters rapidly (e.g. < 50ms between keys) 
 * followed by an "Enter" key.
 */
export function useBarcodeScanner(onScan: (barcode: string) => void, active: boolean = true) {
  const barcodeBuffer = useRef("");
  const lastKeyTime = useRef(Date.now());

  useEffect(() => {
    if (!active) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const currentTime = Date.now();
      const timeDiff = currentTime - lastKeyTime.current;

      // If more than 50ms elapsed, it's likely human typing. Reset buffer.
      if (timeDiff > 50) {
        barcodeBuffer.current = "";
      }

      if (e.key === "Enter") {
        if (barcodeBuffer.current.length > 2 && timeDiff <= 50) {
          onScan(barcodeBuffer.current);
          e.preventDefault(); // Prevent accidental form submissions
        }
        barcodeBuffer.current = "";
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        // Accumulate standard printable characters
        barcodeBuffer.current += e.key;
      }

      lastKeyTime.current = currentTime;
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [onScan, active]);
}
