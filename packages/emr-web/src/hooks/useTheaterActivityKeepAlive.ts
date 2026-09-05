"use client";
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { getTheaterCases } from "@/lib/api/theater";
import { markActivity } from "./useInactivityTimeout";
import { useAuthStore } from "@/store/authStore";

// The 7-minute inactivity auto-logout (useInactivityTimeout) only counts literal
// mouse/keyboard/touch/scroll events. During an actual operation the surgeon or
// anaesthetist can easily go several minutes without touching the keyboard —
// watching the patient, waiting for the next vitals interval — while very much
// still "at work." Rather than exempting DOCTOR/NURSE roles wholesale (which would
// remove the timeout for every other, unrelated screen they might leave open),
// this keeps the session alive only while the current user is specifically the
// surgeon, anaesthetist, scrub nurse, or circulating nurse on a case that is
// actually IN_PROGRESS right now — so it can't be used to indefinitely suppress
// the timeout on some other, genuinely unattended session.
//
// Queried independently of whatever theater queue tab (if any) is currently open,
// and mounted once in the dashboard layout, so it keeps working even if the
// clinician navigates elsewhere in the EMR while the case is still running.
export function useTheaterActivityKeepAlive() {
  const { user } = useAuthStore();
  const enabled = user?.role === "DOCTOR" || user?.role === "NURSE";

  const { data: inProgressCases = [] } = useQuery({
    queryKey: ["theater-cases-in-progress-keepalive"],
    queryFn: () => getTheaterCases({ status: "IN_PROGRESS" }),
    enabled,
    refetchInterval: enabled ? 60_000 : false,
  });

  useEffect(() => {
    if (!user) return;
    const isInvolved = inProgressCases.some(
      (c) =>
        c.surgeon.id === user.id ||
        c.anaesthetist?.id === user.id ||
        c.scrubNurse?.id === user.id ||
        c.circulatingNurse?.id === user.id
    );
    if (!isInvolved) return;

    markActivity();
    const interval = setInterval(markActivity, 60_000);
    return () => clearInterval(interval);
  }, [inProgressCases, user]);
}
