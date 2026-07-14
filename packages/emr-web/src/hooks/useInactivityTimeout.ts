"use client";
import { useEffect, useRef } from "react";
import { useAuthStore } from "@/store/authStore";
import { api } from "@/lib/api";

const EXEMPT_ROLES = ["LAB_SCIENTIST", "LAB_TECHNICIAN", "PHARMACIST", "PHARMACY_TECHNICIAN", "RECEPTIONIST"];

export function useInactivityTimeout(timeoutMinutes: number = 7) {
  const { user, logout } = useAuthStore();
  const timeoutId = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (!user) return;
    
    if (EXEMPT_ROLES.includes(user.role)) return;

    const timeoutMs = timeoutMinutes * 60 * 1000;

    const resetTimer = () => {
      if (timeoutId.current) clearTimeout(timeoutId.current);
      timeoutId.current = setTimeout(() => {
        logout();
      }, timeoutMs);
    };

    // Initialize timer
    resetTimer();

    // Events to track user activity
    const events = ["mousedown", "mousemove", "keydown", "scroll", "touchstart"];

    // Throttle the event listeners
    let throttled = false;
    let heartbeatThrottled = false;

    const handleActivity = () => {
      if (!throttled) {
        resetTimer();
        throttled = true;
        setTimeout(() => {
          throttled = false;
        }, 1000); // Only reset timer at most once per second
      }

      if (!heartbeatThrottled) {
        api.post("/auth/heartbeat").catch(() => {});
        heartbeatThrottled = true;
        setTimeout(() => {
          heartbeatThrottled = false;
        }, 60000); // Ping backend once per minute at most
      }
    };

    events.forEach((event) => document.addEventListener(event, handleActivity, { passive: true }));

    return () => {
      if (timeoutId.current) clearTimeout(timeoutId.current);
      events.forEach((event) => document.removeEventListener(event, handleActivity));
    };
  }, [user, logout, timeoutMinutes]);
}

