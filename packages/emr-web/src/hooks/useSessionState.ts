"use client";
import { useEffect, useRef, useState, Dispatch, SetStateAction } from "react";
import { usePathname } from "next/navigation";
import { isReturningNavigation } from "@/lib/navHistory";

/**
 * Drop-in replacement for useState for a list page's *view* state (search box,
 * filters, active tab, page number) so that coming Back from a detail page
 * (an invoice, a lab result...) shows the list exactly as the user left it.
 *
 * The value is remembered per page (pathname) for the browser tab's session,
 * but only restored on Back/Forward — opening the page fresh (sidebar, link)
 * still starts from `initial`, so old filters don't silently stick around.
 *
 * Only use for plain JSON-serialisable values.
 */
export function useSessionState<T>(name: string, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const pathname = usePathname();
  const storageKey = `emr_view_state:${pathname}:${name}`;

  const [value, setValue] = useState<T>(() => {
    const fallback = typeof initial === "function" ? (initial as () => T)() : initial;
    if (typeof window === "undefined" || !isReturningNavigation()) return fallback;
    try {
      const raw = sessionStorage.getItem(storageKey);
      return raw !== null ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  });

  const keyRef = useRef(storageKey);
  keyRef.current = storageKey;
  useEffect(() => {
    try { sessionStorage.setItem(keyRef.current, JSON.stringify(value)); } catch { /* best-effort */ }
  }, [value]);

  return [value, setValue];
}
