"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { useGoBack } from "@/hooks/useGoBack";
import { useAuthStore } from "@/store/authStore";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { NotificationType, UserRole } from "@emr/shared";
import { useWebSocket } from "@/hooks/useWebSocket";
import { useUIStore } from "@/store/uiStore";
import { playAlertTone, unlockAudioAlert } from "@/lib/audioAlert";
import { X, ArrowLeft } from "lucide-react";

interface Notification {
  id: string;
  title: string;
  message: string;
  type: NotificationType;
  isRead: boolean;
  createdAt: string;
  payload?: Record<string, any> | null;
}

// Per-role list/detail page for each entity a notification's payload can carry.
// Only roles with an actual page to land on are listed — anything else falls
// through to no link rather than guessing a URL that doesn't exist.
const INVOICE_PATH_BY_ROLE: Partial<Record<UserRole, string>> = {
  [UserRole.CASHIER]: "/cashier/invoices",
  [UserRole.ACCOUNTANT]: "/accountant/invoices",
  [UserRole.PROPRIETOR]: "/proprietor/invoices",
  [UserRole.RECEPTIONIST]: "/reception/hmo/invoices",
};
const REQUISITIONS_PATH_BY_ROLE: Partial<Record<UserRole, string>> = {
  [UserRole.ADMIN]: "/admin/requisitions",
  [UserRole.PROPRIETOR]: "/proprietor/requisitions",
  [UserRole.ACCOUNTANT]: "/accountant/requisitions",
  [UserRole.PHARMACIST]: "/pharmacy/requisitions",
  [UserRole.PHARMACY_TECH]: "/pharmacy/requisitions",
  [UserRole.NURSE]: "/nurse/requisitions",
  [UserRole.LAB_SCIENTIST]: "/laboratory/requisitions",
  [UserRole.LAB_TECHNICIAN]: "/laboratory/requisitions",
};
const FAMILY_PATH_BY_ROLE: Partial<Record<UserRole, string>> = {
  [UserRole.PROPRIETOR]: "/proprietor/family",
  [UserRole.ACCOUNTANT]: "/accountant/family",
  [UserRole.CASHIER]: "/cashier/family",
};
const WALLETS_PATH_BY_ROLE: Partial<Record<UserRole, string>> = {
  [UserRole.CASHIER]: "/cashier/patient-wallets",
  [UserRole.ACCOUNTANT]: "/accountant/patient-wallets",
  [UserRole.PROPRIETOR]: "/proprietor/patient-wallets",
  [UserRole.ADMIN]: "/admin/patient-wallets",
};

// Resolves a notification to where its subject actually lives, for the role of
// whoever is currently viewing it (the same notification can go to several
// roles that each view the underlying record at a different URL — an invoice
// looks different to a CASHIER than to a RECEPTIONIST, say). Each backend call
// site's payload shape is what's switched on here; a new notification type or
// payload shape needs a matching case added below or it will just not be
// clickable (falls through to null), same convention as the other "new format
// needs a matching block" comments elsewhere in this codebase.
function getNotificationLink(n: Notification, role?: UserRole): string | null {
  const p = n.payload || {};
  if (typeof p.link === "string") return p.link; // explicit override set at the call site

  switch (n.type) {
    case NotificationType.APPROVAL_REQUEST:
      return p.invoiceId && role === UserRole.PROPRIETOR ? `/proprietor/invoices/${p.invoiceId}` : null;

    case NotificationType.INVOICE_GENERATED:
    case NotificationType.PAYMENT_RECEIVED: {
      if (!p.invoiceId || !role) return null;
      const base = INVOICE_PATH_BY_ROLE[role];
      return base ? `${base}/${p.invoiceId}` : null;
    }

    case NotificationType.PRESCRIPTION_READY:
      return p.prescriptionId ? `/pharmacy/dispense/${p.prescriptionId}` : null;

    case NotificationType.RESULT_AVAILABLE:
      return p.investigationId ? `/laboratory/result/${p.investigationId}` : null;

    case NotificationType.INVESTIGATION_ORDERED:
      if (role === UserRole.RADIOLOGIST) return "/radiology/queue";
      if (role === UserRole.LAB_SCIENTIST || role === UserRole.LAB_TECHNICIAN) return "/laboratory/queue";
      return null;

    case NotificationType.SYSTEM_MESSAGE:
      // Dispute / dispute-reply — doctor and lab staff both use the same result page.
      if (p.investigationId) return `/laboratory/result/${p.investigationId}`;
      // Blood transfusion request / cross-match / reaction — list-only pages, no per-request route.
      if (p.requestId) return role === UserRole.DOCTOR ? "/doctor/blood-transfusion" : "/laboratory/blood-bank";
      return null;

    case NotificationType.STOCK_ALERT:
      return role === UserRole.PHARMACIST || role === UserRole.PHARMACY_TECH ? "/pharmacy/alerts" : null;

    case NotificationType.QUEUE_UPDATE:
      if (p.status === "WAITING_TRIAGE" && p.visitId) return `/nurse/vitals/${p.visitId}`;
      if (p.status === "WAITING_DOCTOR" && p.visitId && p.patientId) return `/doctor/encounter/new?visitId=${p.visitId}&patientId=${p.patientId}`;
      if (p.status === "WAITING_PHARMACY") return "/pharmacy";
      if (p.status === "WAITING_PAYMENT") return "/cashier";
      return null;

    case NotificationType.GENERAL:
      if (p.admissionId) return "/nurse/admissions";
      if (p.invoiceId && role) {
        const base = INVOICE_PATH_BY_ROLE[role];
        return base ? `${base}/${p.invoiceId}` : null;
      }
      if (p.requisitionId && role) return REQUISITIONS_PATH_BY_ROLE[role] ?? null;
      if (p.payrollId) {
        if (role === UserRole.PROPRIETOR) return "/proprietor/payroll";
        if (role === UserRole.ACCOUNTANT) return "/accountant/payroll";
        return null;
      }
      if (p.familyProfileId && role) {
        if (role === UserRole.ADMIN) return `/admin/family/${p.familyProfileId}`;
        return FAMILY_PATH_BY_ROLE[role] ?? null;
      }
      if (p.walletPatientId && role) return WALLETS_PATH_BY_ROLE[role] ?? null;
      return null;

    default:
      return null;
  }
}

interface TopBarProps {
  title: string;
  subtitle?: string;
  /**
   * Show a "Back" button that returns to the previous page exactly as it was
   * left (scroll, filters, tab). Defaults to on for detail pages — any route
   * with a dynamic segment such as /cashier/invoices/[id] — and off elsewhere.
   */
  showBack?: boolean;
  /** Where Back goes when there's no previous in-app page (refresh, pasted link). */
  backFallback?: string;
}

// Notification types that mean "a new item landed in someone's queue" — these are
// what the repeating alert tone below rings for, as opposed to one-off info like
// STOCK_ALERT or PAYMENT_RECEIVED which the bell still surfaces but doesn't chase.
// SYSTEM_MESSAGE is included because every SYSTEM_MESSAGE a LAB_SCIENTIST/
// LAB_TECHNICIAN or DOCTOR actually receives is itself an actionable arrival —
// a new blood transfusion request, a disputed result, a cross-match ready for
// authorization — never a passive FYI, so it belongs with the chased types.
const QUEUE_ALERT_TYPES: NotificationType[] = [
  NotificationType.QUEUE_UPDATE,
  NotificationType.PRESCRIPTION_READY,
  NotificationType.INVESTIGATION_ORDERED,
  NotificationType.INVOICE_GENERATED,
  NotificationType.LABOUR_UPDATE,
  NotificationType.SYSTEM_MESSAGE,
];

export function TopBar({ title, subtitle, showBack, backFallback }: TopBarProps) {
  const { user } = useAuthStore();
  const router = useRouter();
  const params = useParams();
  const isDetailPage = !!params && Object.keys(params).length > 0;
  const backVisible = showBack ?? isDetailPage;
  const goBack = useGoBack(backFallback);
  const [showNotifs, setShowNotifs] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);

  const { data, refetch } = useQuery<{ notifications: Notification[]; unreadCount: number }>({
    queryKey: ["notifications"],
    queryFn: () => api.get("/notifications?unreadOnly=true").then((r) => r.data),
    enabled: !!user,
    refetchInterval: 60_000,
  });
  const notifs = data?.notifications ?? [];

  // A notification whose link can't be resolved for this user's role (see
  // getNotificationLink) is dead weight — clicking it does nothing, which just
  // reads as broken. Hidden from the bell entirely rather than shown disabled.
  const visibleNotifs = notifs
    .map((n) => ({ ...n, _link: getNotificationLink(n, user?.role) }))
    .filter((n) => !!n._link);

  // Live WebSocket notifications. GENERAL is included so a time-sensitive one
  // (e.g. a doctor calling a waiting patient — see visitsController's POST
  // /visits/:id/call) reaches the bell instantly rather than waiting for the
  // 60s poll below; every other GENERAL notice (admission ready, invoice,
  // payroll, family/wallet alerts) simply benefits from the same immediacy.
  useWebSocket({
    [NotificationType.QUEUE_UPDATE]: () => refetch(),
    [NotificationType.PRESCRIPTION_READY]: () => refetch(),
    [NotificationType.INVESTIGATION_ORDERED]: () => refetch(),
    [NotificationType.RESULT_AVAILABLE]: () => refetch(),
    [NotificationType.APPROVAL_REQUEST]: () => refetch(),
    [NotificationType.STOCK_ALERT]: () => refetch(),
    [NotificationType.INVOICE_GENERATED]: () => refetch(),
    [NotificationType.LABOUR_UPDATE]: () => refetch(),
    [NotificationType.SYSTEM_MESSAGE]: () => refetch(),
    [NotificationType.GENERAL]: () => refetch(),
  });

  // Derived from visibleNotifs (not data.unreadCount's true backend total) so the
  // badge always matches what's actually in the dropdown below it — a badge
  // count higher than the list under it (from non-linking notifications the user
  // can never see) would just look broken. Same caveat the old backend-total
  // comment called out still applies beyond the 50-row fetch cap either way.
  const unreadCount = visibleNotifs.filter((n) => !n.isRead).length;
  const queueUnreadCount = visibleNotifs.filter((n) => !n.isRead && QUEUE_ALERT_TYPES.includes(n.type)).length;

  // Repeating alert tone: rings every ~8s while there are unacknowledged queue
  // arrivals, and resumes automatically if a fresh one lands after the bell was
  // last opened. acknowledgedCountRef (not state) so silencing on dropdown-open
  // doesn't need to tear down/rebuild the interval itself.
  const acknowledgedCountRef = useRef(0);

  useEffect(() => {
    unlockAudioAlert();
    document.addEventListener("click", unlockAudioAlert, { once: true });
    return () => document.removeEventListener("click", unlockAudioAlert);
  }, []);

  useEffect(() => {
    if (queueUnreadCount <= acknowledgedCountRef.current) return;
    playAlertTone();
    const interval = setInterval(() => {
      if (queueUnreadCount > acknowledgedCountRef.current) {
        playAlertTone();
      }
    }, 8_000);
    return () => clearInterval(interval);
  }, [queueUnreadCount]);

  const markRead = async (id: string) => {
    await api.patch(`/notifications/${id}/read`);
    refetch();
  };

  const notifIcons: Record<string, string> = {
    QUEUE_UPDATE: "👤",
    PRESCRIPTION_READY: "💊",
    INVESTIGATION_ORDERED: "🔬",
    RESULT_AVAILABLE: "✅",
    APPROVAL_REQUEST: "🔔",
    STOCK_ALERT: "⚠️",
    INVOICE_GENERATED: "🧾",
    PAYMENT_RECEIVED: "💰",
    GENERAL: "ℹ️",
  };

  const { isSidebarOpen, toggleSidebar, openSidebar } = useUIStore();

  const canHover = () =>
    typeof window !== "undefined" &&
    window.matchMedia("(hover: hover) and (pointer: fine) and (min-width: 769px)").matches;

  return (
    <>
    <header className="top-bar">
      {/* Hamburger */}
      <button
        type="button"
        aria-label="Navigation menu"
        aria-expanded={isSidebarOpen}
        onMouseEnter={() => { if (canHover()) openSidebar(); }}
        onClick={toggleSidebar}
        style={{
          background: "transparent", border: "none", color: "white", fontSize: "1.5rem",
          cursor: "pointer", marginRight: 16, display: "flex", alignItems: "center"
        }}
      >
        ☰
      </button>

      {/* Back — returns to the previous page where the user left it */}
      {backVisible && (
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => goBack()}
          title="Back to previous page"
          aria-label="Back to previous page"
          style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}
        >
          <ArrowLeft size={16} /> <span className="topbar-back-label">Back</span>
        </button>
      )}

      {/* Title */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <h1 style={{ margin: 0, fontSize: "1.125rem", fontWeight: 700, lineHeight: 1.2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{title}</h1>
        {subtitle && <p style={{ margin: 0, fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{subtitle}</p>}
      </div>

      {/* Time */}
      <div className="topbar-time" style={{ color: "var(--text-muted)", fontSize: "0.8rem", fontFeatureSettings: '"tnum"' }}>
        {new Date().toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}
      </div>

      {/* Notifications Bell */}
      <div style={{ position: "relative" }}>
        <button
          onClick={() => {
            const opening = !showNotifs;
            setShowNotifs(opening);
            if (opening) {
              // Silences the repeating alert tone for whatever's unread right now
              // without marking anything read — opening the bell to glance at it
              // shouldn't clear every other pending item out of the list. Reading
              // (or "Mark all read" below) is the only thing that marks read.
              acknowledgedCountRef.current = queueUnreadCount;
            } else {
              refetch();
            }
          }}
          style={{
            width: 40, height: 40, borderRadius: "var(--radius-md)",
            background: "rgba(255,255,255,0.06)",
            border: "1px solid var(--border-color)",
            cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: "1.1rem", position: "relative", color: "white",
          }}
          aria-label="Notifications"
        >
          🔔
          {unreadCount > 0 && (
            <span style={{
              position: "absolute", top: -4, right: -4,
              width: 18, height: 18, borderRadius: "50%",
              background: "var(--red-500)", color: "white",
              fontSize: "0.65rem", fontWeight: 700,
              display: "flex", alignItems: "center", justifyContent: "center",
              border: "2px solid var(--navy-900)",
            }}>
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </button>

        {/* Dropdown */}
        {showNotifs && (
          <div className="glass max-md:!fixed max-md:!left-3 max-md:!right-3 max-md:!top-16 max-md:!w-auto" onMouseLeave={() => { setShowNotifs(false); refetch(); }} style={{
            position: "absolute", top: "calc(100% + 8px)", right: 0,
            width: 340, maxHeight: 420, overflowY: "auto",
            zIndex: 100, boxShadow: "var(--shadow-lg)",
          }}>
            <div style={{
              padding: "14px 16px", borderBottom: "1px solid var(--border-color)",
              display: "flex", alignItems: "center", justifyContent: "space-between",
            }}>
              <span style={{ fontWeight: 700, fontSize: "0.875rem", color: "var(--text-primary)" }}>Notifications</span>
              {unreadCount > 0 && (
                <button
                  onClick={() => { api.patch("/notifications/read-all"); refetch(); setShowNotifs(false); }}
                  style={{ background: "none", border: "none", color: "var(--teal-400)", cursor: "pointer", fontSize: "0.75rem", fontWeight: 600 }}
                >
                  Mark all read
                </button>
              )}
            </div>
            {visibleNotifs.length === 0 ? (
              <div style={{ padding: "24px 16px", textAlign: "center", color: "var(--text-muted)", fontSize: "0.875rem" }}>
                No new notifications
              </div>
            ) : (
              visibleNotifs.slice(0, 10).map((n) => {
                const link = n._link;
                return (
                <div
                  key={n.id}
                  onClick={() => {
                    markRead(n.id);
                    if (link) {
                      router.push(link);
                      setShowNotifs(false);
                    }
                  }}
                  style={{
                    padding: "12px 16px",
                    borderBottom: "1px solid rgba(255,255,255,0.04)",
                    cursor: link ? "pointer" : "default",
                    background: n.isRead ? "transparent" : "rgba(26,94,140,0.05)",
                    transition: "background 0.15s",
                  }}
                >
                  <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                    <span style={{ fontSize: "1.1rem", flexShrink: 0, marginTop: 2 }}>
                      {notifIcons[n.type] || "ℹ️"}
                    </span>
                    <div>
                      <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--text-primary)" }}>{n.title}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 2 }}>{n.message}</div>
                    </div>
                    {!n.isRead && (
                      <div style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--teal-400)", flexShrink: 0, marginTop: 4, marginLeft: "auto" }} />
                    )}
                  </div>
                </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* User Menu */}
      <div style={{ position: "relative" }}>
        <div 
          onClick={() => setShowUserMenu(!showUserMenu)}
          style={{
            width: 36, height: 36, borderRadius: "50%",
            background: "linear-gradient(135deg, var(--teal-500), var(--teal-600))",
            display: "flex", alignItems: "center", justifyContent: "center",
            fontWeight: 700, fontSize: "0.875rem",
            border: "2px solid rgba(26,94,140,0.3)",
            flexShrink: 0, cursor: "pointer", userSelect: "none"
          }}
        >
          {(user?.firstName ? user.firstName + ' ' + user.lastName : '')?.charAt(0).toUpperCase()}
        </div>

        {showUserMenu && (
          <div className="glass animate-fade-up max-md:!fixed max-md:!left-3 max-md:!right-3 max-md:!top-16 max-md:!w-auto" onMouseLeave={() => setShowUserMenu(false)} style={{
            position: "absolute", top: "calc(100% + 8px)", right: 0,
            width: 200, zIndex: 100, padding: "8px",
            boxShadow: "var(--shadow-lg)",
            display: "flex", flexDirection: "column", gap: 4
          }}>
            <div style={{ padding: "8px 12px", borderBottom: "1px solid rgba(255,255,255,0.05)", marginBottom: 4 }}>
              <div style={{ fontWeight: 600, fontSize: "0.85rem", color: "var(--text-primary)" }}>
                {user?.firstName} {user?.lastName}
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                {user?.role?.replace(/_/g, " ")}
              </div>
            </div>
            <button 
              className="btn btn-secondary btn-sm" 
              style={{ justifyContent: "flex-start", width: "100%", padding: "8px 12px", border: "none" }}
              onClick={() => { setShowUserMenu(false); setShowChangePassword(true); }}
            >
              🔒 Change Password
            </button>
            <button 
              className="btn btn-secondary btn-sm" 
              style={{ justifyContent: "flex-start", width: "100%", padding: "8px 12px", border: "none", color: "var(--red-400)" }}
              onClick={() => {
                setShowUserMenu(false);
                useAuthStore.getState().logout();
                router.push("/login");
              }}
            >
              🚪 Logout
            </button>
          </div>
        )}
      </div>

    </header>

    {/* Rendered as a sibling of <header>, not a child — the header's backdrop-filter
        creates a stacking context that would otherwise trap this modal's z-index
        (e.g. behind the sidebar's z-index: 50) despite modal-content's own
        z-index: 2147483647. */}
    {showChangePassword && (
      <ChangePasswordModal onClose={() => setShowChangePassword(false)} />
    )}
    </>
  );
}

function ChangePasswordModal({ onClose }: { onClose: () => void }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }
    if (newPassword.length < 6) {
      setError("New password must be at least 6 characters.");
      return;
    }
    
    setLoading(true);
    setError("");
    try {
      await api.post("/auth/change-password", { currentPassword, newPassword });
      alert("Password changed successfully! Please log in again.");
      useAuthStore.getState().logout();
      window.location.href = "/login";
    } catch (err: any) {
      setError(err.response?.data?.error || "Failed to change password");
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 400, padding: 24 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <h2 style={{ margin: 0, fontSize: "1.25rem" }}>Change Password</h2>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {error && (
          <div style={{ padding: "10px", background: "rgba(239,68,68,0.1)", color: "var(--red-400)", borderRadius: 6, marginBottom: 16, fontSize: "0.85rem" }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div>
            <label className="form-label">Current Password</label>
            <input 
              type="password" 
              className="form-control" 
              value={currentPassword}
              onChange={e => setCurrentPassword(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="form-label">New Password</label>
            <input 
              type="password" 
              className="form-control" 
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="form-label">Confirm New Password</label>
            <input 
              type="password" 
              className="form-control" 
              value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)}
              required
            />
          </div>

          <div style={{ display: "flex", gap: 12, marginTop: 8 }}>
            <button type="submit" className="btn btn-primary" disabled={loading} style={{ flex: 1 }}>
              {loading ? "Updating..." : "Update Password"}
            </button>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={loading} style={{ flex: 1 }}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
