"use client";
import { ShowOlderToggle, recentDaysParam } from "@/components/ShowOlderToggle";
import { usePagedList, loadMoreLabel } from "@/hooks/usePagedList";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { DebtBadge } from "@/components/DebtBadge";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType, getPacksNeeded } from "@emr/shared";
import Link from "next/link";
import { format } from "date-fns";
import { useSessionState } from "@/hooks/useSessionState";
import { matchesSearch } from "@/lib/search";

interface Prescription {
  id: string;
  status: string;
  createdAt: string;
  doctor?: { firstName: string; lastName: string };
  encounter: { patient: { id: string; firstName: string; lastName: string; hospitalNumber: string; paymentType: string } };
  lines: { id: string; drugName: string; dose: string; frequency: string; duration: string; route: string; quantity: number; dispensedQty: number; status: string; isCleared?: boolean; drugItem?: { conversionFactor?: number | null; baseUnit?: string | null; brandName?: string | null; form?: string | null; strength?: string | null; sellingPrice?: string | number | null } }[];
}

// Same formula billing uses for a drug invoice line (invoiceService.generateInvoiceForEncounter):
// whole packs needed × the drug's selling price per pack.
function linePrice(line: Prescription["lines"][number]): number | null {
  const price = line.drugItem?.sellingPrice;
  if (price === null || price === undefined) return null;
  return Number(price) * getPacksNeeded(line.quantity, line.drugItem?.conversionFactor ?? null);
}

const naira = (n: number) => `₦${n.toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;

function formLabel(f: string) {
  return f.split("_").map((w) => w.charAt(0) + w.slice(1).toLowerCase()).join(" ");
}

function drugDetails(drugItem?: { form?: string | null; strength?: string | null }): string {
  if (!drugItem) return "";
  return [drugItem.form ? formLabel(drugItem.form) : null, drugItem.strength]
    .filter(Boolean)
    .join(" · ");
}

const STATUS_TABS = ["PENDING", "PARTIAL", "DISPENSED"] as const;

const payColor: Record<string, string> = {
  OUT_OF_POCKET: "badge-slate",
  INSURANCE: "badge-teal",
  FAMILY_DEFERRED: "badge-amber", CORPORATE_DEFERRED: "badge-amber",
};

const statusColor: Record<string, string> = {
  PENDING: "badge-amber",
  PARTIAL: "badge-teal",
  DISPENSED: "badge-green",
};

function timeAgo(dateStr: string) {
  const mins = Math.floor((Date.now() - new Date(dateStr).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ${mins % 60}m ago`;
}

function waitColor(dateStr: string) {
  const mins = Math.floor((Date.now() - new Date(dateStr).getTime()) / 60000);
  if (mins > 30) return "var(--red-400)";
  if (mins > 15) return "var(--amber-400)";
  return "var(--green-400)";
}

export default function PharmacyPage() {
  const qc = useQueryClient();
  const [activeStatus, setActiveStatus] = useSessionState<string>("activeStatus", "PENDING");
  const [search, setSearch] = useSessionState("search", "");
  const [dispensingAll, setDispensingAll] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");

  // Dispensed prescriptions grow forever, so that tab is paged (newest first,
  // searched on the server); the pending / partial queues stay whole.
  const isDispensedTab = activeStatus === "DISPENSED";
  const [showOlder, setShowOlder] = useSessionState("showOlder", false);
  const { data: openPrescriptions = [], refetch: refetchOpen } = useQuery<Prescription[]>({
    queryKey: ["pharmacy-queue", activeStatus, showOlder],
    queryFn: () => api.get(`/prescriptions?status=${activeStatus}${recentDaysParam(showOlder)}`).then((r) => r.data),
    refetchInterval: 15_000,
    enabled: !isDispensedTab,
  });
  const dispensed = usePagedList<Prescription>({
    key: ["pharmacy-queue", "DISPENSED"],
    url: `/prescriptions?status=DISPENSED`,
    search,
    enabled: isDispensedTab,
    refetchInterval: 60_000,
  });
  const prescriptions = isDispensedTab ? dispensed.items : openPrescriptions;
  const refetch = () => (isDispensedTab ? dispensed.refetch() : refetchOpen());

  const { data: alerts = [] } = useQuery({
    queryKey: ["stock-alerts"],
    queryFn: () => api.get("/pharmacy/alerts").then((r) => r.data),
    refetchInterval: 60_000,
  });

  const { data: dashboard } = useQuery({
    queryKey: ["pharmacy-dashboard-mini"],
    queryFn: () => api.get("/pharmacy/dashboard").then((r) => r.data),
    refetchInterval: 60_000,
  });

  useWebSocket({ [NotificationType.PRESCRIPTION_READY]: () => refetch() });

  const filtered = prescriptions.filter((rx) => {
    return matchesSearch(search, rx.encounter.patient.firstName, rx.encounter.patient.lastName, rx.encounter.patient.hospitalNumber);
  }).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const handleDispenseAll = async (rxId: string) => {
    setDispensingAll((p) => ({ ...p, [rxId]: true }));
    setError("");
    try {
      const res = await api.post("/pharmacy/dispense-all", { prescriptionId: rxId });
      if (res.data.errors?.length > 0) {
        setError(res.data.errors.join("; "));
      }
      qc.invalidateQueries({ queryKey: ["pharmacy-queue"] });
    } catch (err: any) {
      setError(err.response?.data?.error || "Failed to dispense all");
    } finally {
      setDispensingAll((p) => ({ ...p, [rxId]: false }));
    }
  };

  const pendingCount = prescriptions.length;

  return (
    <>
      <TopBar title="Pharmacy" subtitle="Prescription queue & dispensing" />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">

        {/* Stats Bar */}
        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 12, marginBottom: 12 }}>
          <div className="glass animate-fade-up" style={{ padding: 12 }}>
            <div style={{ fontSize: "0.68rem", textTransform: "uppercase", fontWeight: 600, color: "var(--text-muted)", marginBottom: 4, letterSpacing: "0.06em" }}>Pending RX</div>
            <div style={{ fontSize: "1.4rem", fontWeight: 800, color: "var(--amber-400)" }}>{dashboard?.pendingRx ?? "—"}</div>
          </div>
          <div className="glass animate-fade-up" style={{ padding: 12 }}>
            <div style={{ fontSize: "0.68rem", textTransform: "uppercase", fontWeight: 600, color: "var(--text-muted)", marginBottom: 4, letterSpacing: "0.06em" }}>Dispensed Today</div>
            <div style={{ fontSize: "1.4rem", fontWeight: 800, color: "var(--teal-400)" }}>{dashboard?.dispensedToday ?? "—"}</div>
          </div>
          <div className="glass animate-fade-up" style={{ padding: 12 }}>
            <div style={{ fontSize: "0.68rem", textTransform: "uppercase", fontWeight: 600, color: "var(--text-muted)", marginBottom: 4, letterSpacing: "0.06em" }}>Stock Alerts</div>
            <div style={{ fontSize: "1.4rem", fontWeight: 800, color: alerts.length > 0 ? "var(--red-400)" : "var(--green-400)" }}>{alerts.length}</div>
          </div>
          <div className="glass animate-fade-up" style={{ padding: 12, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
            <div style={{ fontSize: "0.68rem", textTransform: "uppercase", fontWeight: 600, color: "var(--text-muted)", marginBottom: 4, letterSpacing: "0.06em" }}>Quick Access</div>
            <div style={{ display: "flex", gap: 6 }}>
              <Link href="/pharmacy/stock" className="btn btn-secondary btn-sm" style={{ flex: 1, justifyContent: "center" }}>📦 Stock</Link>
              <Link href="/pharmacy/dashboard" className="btn btn-secondary btn-sm" style={{ flex: 1, justifyContent: "center" }}>📊 Report</Link>
            </div>
          </div>
        </div>

        {error && (
          <div style={{ padding: "12px 16px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-md)", color: "var(--red-400)", marginBottom: 16, fontSize: "0.875rem" }}>
            ⚠️ {error}
          </div>
        )}
        </div>

        {/* Queue List */}
        <div className="table-scroll-container animate-fade-up">
          {/* Header */}
          <div className="sticky-toolbar-inner" style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
            <div style={{ flex: 1 }}>
              <div className="section-title">Prescription Queue</div>
              <div className="section-subtitle">
                {isDispensedTab ? dispensed.total : filtered.length} {activeStatus.toLowerCase()} prescription{(isDispensedTab ? dispensed.total : filtered.length) !== 1 ? "s" : ""}
              </div>
            </div>

            {/* Search */}
            <input
              className="form-control"
              style={{ width: 240 }}
              placeholder="Search patient name / HN..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />

            {!isDispensedTab && <ShowOlderToggle checked={showOlder} onChange={setShowOlder} />}

            <button className="btn btn-secondary btn-sm" onClick={() => refetch()}>↻ Refresh</button>
          </div>

          {/* Status Tabs */}
          <div style={{ display: "flex", gap: 0, borderBottom: "1px solid var(--border-color)", background: "rgba(0,0,0,0.1)" }}>
            {STATUS_TABS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setActiveStatus(s)}
                style={{
                  padding: "10px 20px",
                  border: "none",
                  borderBottom: activeStatus === s ? "2px solid var(--teal-500)" : "2px solid transparent",
                  background: "transparent",
                  color: activeStatus === s ? "var(--teal-400)" : "var(--text-muted)",
                  fontWeight: 600,
                  fontSize: "0.82rem",
                  cursor: "pointer",
                  transition: "all 0.15s",
                }}
              >
                {s === "PENDING" ? "⏳ Pending" : s === "PARTIAL" ? "🔄 Partial" : "✅ Dispensed"}
              </button>
            ))}
          </div>

          {/* Prescription Cards */}
          {filtered.length === 0 ? (
            <div style={{ textAlign: "center", color: "var(--text-muted)", padding: "60px 0", fontSize: "0.875rem" }}>
              {search ? "No prescriptions match your search" : `No ${activeStatus.toLowerCase()} prescriptions`}
            </div>
          ) : (
            filtered.map((rx) => (
              <div key={rx.id} style={{ padding: "20px 24px", borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
                {/* Prescription header */}
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12, flexWrap: "wrap", gap: 8 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <div style={{
                      width: 8, height: 8, borderRadius: "50%",
                      background: waitColor(rx.createdAt),
                      boxShadow: `0 0 6px ${waitColor(rx.createdAt)}`,
                      flexShrink: 0,
                    }} />
                    <div>
                      <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>{rx.encounter.patient.firstName + ' ' + rx.encounter.patient.lastName}<DebtBadge patientId={rx.encounter.patient.id} /></div>
                      <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                        {rx.encounter.patient.hospitalNumber}
                        {rx.doctor && <> · Dr. {(rx.doctor.firstName + ' ' + rx.doctor.lastName)}</>}
                        · <span style={{ color: waitColor(rx.createdAt) }}>{timeAgo(rx.createdAt)}</span>
                        <span style={{ color: "var(--amber-400)", marginLeft: 8 }}>
                          · {rx.encounter.patient.paymentType}
                        </span>
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "var(--teal-400)", marginTop: 4 }}>
                        🕒 Arrived: {format(new Date(rx.createdAt), "PPP p")}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <span className={`badge ${payColor[rx.encounter.patient.paymentType] || "badge-slate"}`}>
                      {rx.encounter.patient.paymentType.replace(/_/g, " ")}
                    </span>
                    <span className={`badge ${statusColor[rx.status] || "badge-slate"}`}>{rx.status}</span>
                    {rx.status !== "DISPENSED" && (
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleDispenseAll(rx.id)}
                        disabled={dispensingAll[rx.id] || !rx.lines.some(l => l.isCleared)}
                        title={!rx.lines.some(l => l.isCleared) ? "Awaiting Payment/Clearance" : "Dispense all pending drugs at once"}
                      >
                        {dispensingAll[rx.id] ? "..." : "⚡ Dispense All"}
                      </button>
                    )}
                    <Link href={`/pharmacy/dispense/${rx.id}`} className="btn btn-primary btn-sm">
                      💊 {rx.status === "DISPENSED" ? "View" : "Dispense"}
                    </Link>
                  </div>
                </div>

                {/* Drug lines preview */}
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  {rx.lines.map((line) => {
                    const done = line.status === "DISPENSED";
                    const partial = line.status === "PARTIAL";
                    const notCleared = !line.isCleared && !done;
                    return (
                      <div key={line.id} style={{
                        display: "flex", alignItems: "center", gap: 12,
                        padding: "6px 12px", borderRadius: "var(--radius-sm)",
                        background: done ? "rgba(34,197,94,0.06)" : notCleared ? "rgba(245,158,11,0.04)" : "rgba(255,255,255,0.03)",
                        fontSize: "0.82rem",
                        opacity: done ? 0.7 : notCleared ? 0.6 : 1,
                      }}>
                        <span style={{ fontSize: "0.75rem", minWidth: 16 }}>{done ? "✅" : partial ? "🔄" : notCleared ? "🔒" : "⏳"}</span>
                        <span style={{ flex: 1 }}>
                          <span style={{ fontWeight: 600, color: notCleared ? "var(--amber-500)" : "inherit" }}>
                            {line.drugName} {notCleared && "(Awaiting Payment)"}
                          </span>
                          {line.drugItem?.brandName && (
                            <span style={{ fontWeight: 700, color: "var(--teal-400)" }}> · {line.drugItem.brandName}</span>
                          )}
                          {drugDetails(line.drugItem) && (
                            <span style={{ color: "var(--text-muted)", fontWeight: 400 }}> ({drugDetails(line.drugItem)})</span>
                          )}
                        </span>
                        <span style={{ color: "var(--text-muted)" }}>{line.dose}</span>
                        <span style={{ color: "var(--text-muted)" }}>{line.frequency}</span>
                        <span style={{ color: "var(--text-muted)" }}>{line.duration}</span>
                        <span style={{ color: "var(--text-muted)" }}>{line.route}</span>
                        <span style={{
                          fontWeight: 700, minWidth: 60, textAlign: "right",
                          color: done ? "var(--green-400)" : partial ? "var(--teal-400)" : "var(--text-muted)",
                        }}>
                          {line.dispensedQty}/{getPacksNeeded(line.quantity, line.drugItem?.conversionFactor ?? null)}
                        </span>
                        <span style={{ fontWeight: 600, minWidth: 90, textAlign: "right", color: linePrice(line) === null ? "var(--text-muted)" : "var(--teal-400)" }}>
                          {linePrice(line) === null ? "—" : naira(linePrice(line)!)}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8, fontSize: "0.85rem" }}>
                  <span style={{ color: "var(--text-muted)" }}>Total</span>
                  <span style={{ fontWeight: 700, color: "var(--teal-400)" }}>
                    {naira(rx.lines.reduce((sum, l) => sum + (linePrice(l) ?? 0), 0))}
                  </span>
                </div>
              </div>
            )))}
          {isDispensedTab && dispensed.hasMore && (
            <div style={{ textAlign: "center", padding: 16 }}>
              <button className="btn btn-secondary btn-sm" disabled={dispensed.loadingMore} onClick={() => dispensed.loadMore()}>
                {dispensed.loadingMore ? "Loading…" : loadMoreLabel(dispensed.items.length, dispensed.total)}
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
