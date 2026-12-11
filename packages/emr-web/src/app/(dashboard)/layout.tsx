"use client";
import { specialistModulesEnabled } from "@/lib/specialistModules";
import { useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useAuthStore } from "@/store/authStore";
import { useUIStore } from "@/store/uiStore";
import { Sidebar } from "@/components/Sidebar";
import { UserRole } from "@emr/shared";
import { useInactivityTimeout } from "@/hooks/useInactivityTimeout";
import { useTheaterActivityKeepAlive } from "@/hooks/useTheaterActivityKeepAlive";
import { installNavHistory, restoreScrollIfReturning } from "@/lib/navHistory";

// Installed at module load (before any client-side navigation can happen) so
// Back from a detail page can restore the list's scroll position and filters.
if (typeof window !== "undefined") installNavHistory();

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, fetchMe } = useAuthStore();
  const { isSidebarOpen } = useUIStore();
  const router = useRouter();
  const pathname = usePathname();

  // Enforce 7-minute inactivity timeout across all dashboard routes
  useInactivityTimeout(7);
  // ...except while the current user is running a theater case that's actually
  // in progress — see the hook for why this doesn't just exempt DOCTOR/NURSE outright.
  useTheaterActivityKeepAlive();

  useEffect(() => {
    if (!user) {
      fetchMe().then(() => {
        if (!useAuthStore.getState().user) {
          router.replace("/login");
        }
      });
    } else {
      if (user.role === UserRole.DOCTOR && pathname.startsWith("/reception")) {
        router.replace("/doctor");
      }
      if (user.role === UserRole.ACCOUNTANT && pathname.startsWith("/cashier")) {
        router.replace("/accountant");
      }
      if (user.role === UserRole.ADMIN && pathname.startsWith("/doctor")) {
        router.replace("/admin");
      }
      if (user.role === UserRole.NURSE && (pathname.startsWith("/doctor/patients") || pathname.startsWith("/doctor/queue") || pathname.startsWith("/doctor/encounter"))) {
        router.replace("/nurse");
      }
      if (user.role === UserRole.RECEPTIONIST && pathname.startsWith("/doctor/certificates")) {
        router.replace("/reception/certificates");
      }
    }
  }, [user, fetchMe, router, pathname]);

  // Back/Forward: put .main-area's scroll back where the user left this page.
  // Depends on `user` too, since the content (and .main-area) only mounts
  // once the auth check has resolved.
  useEffect(() => restoreScrollIfReturning(), [pathname, user]);

  useEffect(() => {
    // Inputs that don't bring up an on-screen keyboard. Scrolling these on focus moved
    // them out from under the pointer mid-click (e.g. ticking a checkbox in the lab
    // Results Archive scrolled the page instead of ticking the box).
    const NO_KEYBOARD_TYPES = new Set(["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image", "hidden"]);
    const handleFocus = (e: FocusEvent) => {
      const target = e.target as HTMLElement;
      if (target instanceof HTMLInputElement && NO_KEYBOARD_TYPES.has(target.type)) return;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")
      ) {
        setTimeout(() => {
          target.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 150);
      }
    };

    document.addEventListener("focusin", handleFocus);
    return () => document.removeEventListener("focusin", handleFocus);
  }, []);

  if (!user) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100vh" }}>
        <div style={{
          width: 40, height: 40, borderRadius: "50%",
          border: "3px solid var(--teal-500)", borderTopColor: "transparent",
          animation: "spin 0.8s linear infinite",
        }} />
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  const isPhysioPath = pathname === "/physiotherapist" || pathname.startsWith("/physiotherapist/");
  const isImplantPath = pathname === "/admin/implants" || pathname.startsWith("/admin/implants/");
  const specialistDenied = (isPhysioPath && (!specialistModulesEnabled || user.role !== UserRole.PHYSIOTHERAPIST)) ||
    (isImplantPath && (!specialistModulesEnabled || ![UserRole.ADMIN, UserRole.PROPRIETOR].includes(user.role)));

  return (
    <div className={`dashboard-layout ${isSidebarOpen ? "sidebar-open" : ""}`}>
      <Sidebar />
      <div className="main-area">
        {specialistDenied ? <div className="page-content" role="alert">This module is unavailable or you do not have permission to access it.</div> : children}
      </div>
    </div>
  );
}
