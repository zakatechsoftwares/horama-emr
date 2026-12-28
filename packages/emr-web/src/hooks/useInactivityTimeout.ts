"use client";
import { PAYMENT_TEST } from "@/lib/paymentTest";
import { useEffect, useRef } from "react";
import { useAuthStore } from "@/store/authStore";
import { api } from "@/lib/api";

const EXEMPT_ROLES = ["LAB_SCIENTIST", "LAB_TECHNICIAN", "PHARMACIST", "PHARMACY_TECHNICIAN", "RECEPTIONIST"];
const LAST_ACTIVITY_KEY = PAYMENT_TEST ? "payment-test-activity" : "emr_last_activity_timestamp";

// Lets other parts of the app (e.g. useTheaterActivityKeepAlive) register activity
// that isn't a literal mouse/keyboard event — this only touches the same timestamp
// and heartbeat call the DOM listeners below use, so it plugs into the exact same
// inactivity check with no separate code path to keep in sync.
export function markActivity() {
  (PAYMENT_TEST ? sessionStorage : localStorage).setItem(LAST_ACTIVITY_KEY, Date.now().toString());
  api.post("/auth/heartbeat").catch(() => {});
}

export function useInactivityTimeout(timeoutMinutes: number = 7) {
  const { user, logout } = useAuthStore();
  const checkIntervalId = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (!user) return;
    if (EXEMPT_ROLES.includes(user.role)) return;

    const timeoutMs = timeoutMinutes * 60 * 1000;
    const mountTime = Date.now();

    // Reset initial activity timestamp to NOW on session mount start
    (PAYMENT_TEST ? sessionStorage : localStorage).setItem(LAST_ACTIVITY_KEY, Date.now().toString());

    const updateActivity = () => {
      (PAYMENT_TEST ? sessionStorage : localStorage).setItem(LAST_ACTIVITY_KEY, Date.now().toString());
    };

    // Events to track user interaction on screen
    const events = [
      "mousedown",
      "mousemove",
      "keydown",
      "keyup",
      "scroll",
      "touchstart",
      "pointermove",
      "click",
      "wheel",
      "focus",
      "input",
      "change"
    ];

    let throttled = false;
    let heartbeatThrottled = false;

    const handleActivity = () => {
      if (!throttled) {
        updateActivity();
        throttled = true;
        setTimeout(() => {
          throttled = false;
        }, 1000);
      }

      if (!heartbeatThrottled) {
        api.post("/auth/heartbeat").catch(() => {});
        heartbeatThrottled = true;
        setTimeout(() => {
          heartbeatThrottled = false;
        }, 60000);
      }
    };

    events.forEach((event) => document.addEventListener(event, handleActivity, { passive: true }));
    window.addEventListener("focus", handleActivity);

    // Cross-tab synchronization via localStorage events
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === LAST_ACTIVITY_KEY) {
        // Activity occurred in another tab; timestamp updated automatically
      }
    };
    window.addEventListener("storage", handleStorageChange);

    // Interval checking: Verify strict inactivity (7 full minutes of zero activity across all tabs)
    checkIntervalId.current = setInterval(() => {
      // Safety guard: do not trigger auto-logout within first 30 seconds after mounting/signing in
      if (Date.now() - mountTime < 30000) return;

      const lastActivityStr = (PAYMENT_TEST ? sessionStorage : localStorage).getItem(LAST_ACTIVITY_KEY);
      const lastActivity = lastActivityStr ? parseInt(lastActivityStr, 10) : Date.now();
      const elapsed = Date.now() - lastActivity;

      if (elapsed >= timeoutMs) {
        console.log(`[AutoLogout] User inactive for ${Math.round(elapsed / 1000)}s (>= ${timeoutMinutes} minutes). Logging out.`);
        logout();
      }
    }, 5000);

    return () => {
      if (checkIntervalId.current) clearInterval(checkIntervalId.current);
      events.forEach((event) => document.removeEventListener(event, handleActivity));
      window.removeEventListener("focus", handleActivity);
      window.removeEventListener("storage", handleStorageChange);
    };
  }, [user, logout, timeoutMinutes]);
}
