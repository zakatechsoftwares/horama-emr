"use client";
import { useEffect, useRef } from "react";
import { useAuthStore } from "@/store/authStore";

export function useInactivityTimeout(timeoutMinutes: number = 7) {
  const { user, logout } = useAuthStore();
  const timeoutId = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (!user) return;
    
    // Exempt LAB_TECHNICIAN and LAB_SCIENTIST from auto-logout
    if (user.role === "LAB_TECHNICIAN" || user.role === "LAB_SCIENTIST") return;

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

    // Throttle the event listeners slightly to avoid performance issues
    let throttled = false;
    const handleActivity = () => {
      if (!throttled) {
        resetTimer();
        throttled = true;
        setTimeout(() => {
          throttled = false;
        }, 1000); // Only reset timer at most once per second
      }
    };

    events.forEach((event) => document.addEventListener(event, handleActivity, { passive: true }));

    return () => {
      if (timeoutId.current) clearTimeout(timeoutId.current);
      events.forEach((event) => document.removeEventListener(event, handleActivity));
    };
  }, [user, logout, timeoutMinutes]);
}
