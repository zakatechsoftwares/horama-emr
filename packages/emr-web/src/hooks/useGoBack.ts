"use client";
import { useCallback } from "react";
import { useRouter, usePathname } from "next/navigation";
import { canGoBackInApp } from "@/lib/navHistory";

/**
 * Returns a function that goes back to the page the user came from — with its
 * scroll position, filters and tabs restored (see navHistory/useSessionState).
 * If there is no in-app page to go back to (detail page opened by refresh, a
 * pasted link, a new tab), navigates to `fallback` instead, defaulting to the
 * current role's dashboard home (e.g. /cashier). A fallback passed to the
 * returned function wins over the one given to the hook.
 */
export function useGoBack(fallback?: string) {
  const router = useRouter();
  const pathname = usePathname();
  return useCallback((fallbackOverride?: string) => {
    if (canGoBackInApp()) router.back();
    else router.push(fallbackOverride || fallback || `/${pathname.split("/").filter(Boolean)[0] || ""}`);
  }, [router, pathname, fallback]);
}
