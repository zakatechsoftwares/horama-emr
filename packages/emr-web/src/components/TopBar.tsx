"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/store/authStore";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { NotificationType } from "@emr/shared";
import { useWebSocket } from "@/hooks/useWebSocket";
import { useUIStore } from "@/store/uiStore";

interface Notification {
  id: string;
  title: string;
  message: string;
  type: NotificationType;
  isRead: boolean;
  createdAt: string;
}

interface TopBarProps {
  title: string;
  subtitle?: string;
}

export function TopBar({ title, subtitle }: TopBarProps) {
  const { user } = useAuthStore();
  const router = useRouter();
  const [showNotifs, setShowNotifs] = useState(false);

  const { data: notifs = [], refetch } = useQuery<Notification[]>({
    queryKey: ["notifications"],
    queryFn: () => api.get("/notifications?unreadOnly=true").then((r) => r.data),
    enabled: !!user,
    refetchInterval: 60_000,
  });

  // Live WebSocket notifications
  useWebSocket({
    [NotificationType.QUEUE_UPDATE]: () => refetch(),
    [NotificationType.PRESCRIPTION_READY]: () => refetch(),
    [NotificationType.INVESTIGATION_ORDERED]: () => refetch(),
    [NotificationType.RESULT_AVAILABLE]: () => refetch(),
    [NotificationType.APPROVAL_REQUEST]: () => refetch(),
    [NotificationType.STOCK_ALERT]: () => refetch(),
    [NotificationType.INVOICE_GENERATED]: () => refetch(),
  });

  const unreadCount = notifs.filter((n) => !n.isRead).length;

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

  const { toggleSidebar, openSidebar } = useUIStore();

  return (
    <header className="top-bar">
      {/* Hamburger */}
      <button 
        onMouseEnter={openSidebar}
        onClick={toggleSidebar}
        style={{
          background: "transparent", border: "none", color: "white", fontSize: "1.5rem",
          cursor: "pointer", marginRight: 16, display: "flex", alignItems: "center"
        }}
      >
        ☰
      </button>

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
          onClick={() => setShowNotifs(!showNotifs)}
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
          <div className="glass" onMouseLeave={() => setShowNotifs(false)} style={{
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
            {notifs.length === 0 ? (
              <div style={{ padding: "24px 16px", textAlign: "center", color: "var(--text-muted)", fontSize: "0.875rem" }}>
                No new notifications
              </div>
            ) : (
              notifs.slice(0, 10).map((n) => (
                <div
                  key={n.id}
                  onClick={() => {
                    markRead(n.id);
                    if ((n as any).payload?.link) {
                      router.push((n as any).payload.link);
                      setShowNotifs(false);
                    }
                  }}
                  style={{
                    padding: "12px 16px",
                    borderBottom: "1px solid rgba(255,255,255,0.04)",
                    cursor: "pointer",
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
              ))
            )}
          </div>
        )}
      </div>

      {/* Avatar */}
      <div style={{
        width: 36, height: 36, borderRadius: "50%",
        background: "linear-gradient(135deg, var(--teal-500), var(--teal-600))",
        display: "flex", alignItems: "center", justifyContent: "center",
        fontWeight: 700, fontSize: "0.875rem",
        border: "2px solid rgba(26,94,140,0.3)",
        flexShrink: 0,
      }}>
        {(user?.firstName ? user.firstName + ' ' + user.lastName : '')?.charAt(0).toUpperCase()}
      </div>
    </header>
  );
}
