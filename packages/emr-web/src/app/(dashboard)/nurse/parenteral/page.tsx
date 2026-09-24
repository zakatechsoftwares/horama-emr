"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { SearchableSelect } from "@/components/SearchableSelect";

interface DeviceLine {
  id: string;
  drugName: string;
  quantity: number;
  dispensedQty: number;
  status: string;
  drugItem?: { baseUnit?: string | null };
}

interface Administration {
  id: string;
  status: string;
  notes: string | null;
  administeredAt: string;
  administeredBy?: { firstName: string; lastName: string };
}

interface ParenteralLine {
  id: string;
  drugName: string;
  dose: string;
  frequency: string;
  duration: string;
  route: string;
  status: string;
  drugItem?: { baseUnit?: string | null };
  deviceLines: DeviceLine[];
  administrations: Administration[];
  regimenGroupId?: string | null;
  regimenStep?: string | null;
  prescription: {
    createdAt: string;
    doctor?: { firstName: string; lastName: string };
    encounter: {
      patient: { id: string; firstName: string; lastName: string; hospitalNumber: string };
    };
  };
}

type DateMode = "ALL" | "RANGE" | "WEEK" | "MONTH" | "YEAR";

// Parsed as a LOCAL midnight (new Date("YYYY-MM-DD") would be UTC), so the filter
// lines up with the calendar day the nurse sees printed on each card.
function parseLocalDate(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

// [start, end) bounds of the week (Mon–Sun) / month / year containing `anchor`.
function getPeriodBounds(mode: "WEEK" | "MONTH" | "YEAR", anchor: Date): { start: Date; end: Date } {
  if (mode === "WEEK") {
    const start = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - ((anchor.getDay() + 6) % 7));
    return { start, end: new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7) };
  }
  if (mode === "MONTH") {
    return { start: new Date(anchor.getFullYear(), anchor.getMonth(), 1), end: new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1) };
  }
  return { start: new Date(anchor.getFullYear(), 0, 1), end: new Date(anchor.getFullYear() + 1, 0, 1) };
}

function shiftAnchor(mode: "WEEK" | "MONTH" | "YEAR", anchor: Date, dir: 1 | -1): Date {
  if (mode === "WEEK") return new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + 7 * dir);
  if (mode === "MONTH") return new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1);
  return new Date(anchor.getFullYear() + dir, 0, 1);
}

function periodLabel(mode: "WEEK" | "MONTH" | "YEAR", anchor: Date): string {
  const { start, end } = getPeriodBounds(mode, anchor);
  if (mode === "WEEK") {
    const last = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1);
    const fmt = (d: Date, withYear: boolean) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}) });
    return `${fmt(start, false)} – ${fmt(last, true)}`;
  }
  if (mode === "MONTH") return start.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  return String(start.getFullYear());
}

const routeBadge: Record<string, string> = { IV: "badge-teal", IM: "badge-amber" };

export default function ParenteralAdministrationPage() {
  const qc = useQueryClient();
  const [administering, setAdministering] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [routeFilter, setRouteFilter] = useState("ALL");
  const [dateMode, setDateMode] = useState<DateMode>("ALL");
  const [rangeFrom, setRangeFrom] = useState("");
  const [rangeTo, setRangeTo] = useState("");
  const [anchor, setAnchor] = useState(() => new Date());

  const { data: lines = [], isLoading } = useQuery<ParenteralLine[]>({
    queryKey: ["parenteral-queue"],
    queryFn: () => api.get("/prescriptions/parenteral-queue").then((r) => r.data),
    refetchInterval: 20_000,
  });

  const filteredLines = lines.filter((line) => {
    if (routeFilter !== "ALL" && line.route !== routeFilter) return false;
    if (dateMode !== "ALL") {
      const created = new Date(line.prescription.createdAt).getTime();
      let start: Date | null = null;
      let end: Date | null = null;
      if (dateMode === "RANGE") {
        if (rangeFrom) start = parseLocalDate(rangeFrom);
        if (rangeTo) {
          const to = parseLocalDate(rangeTo);
          end = new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1);
        }
      } else {
        ({ start, end } = getPeriodBounds(dateMode, anchor));
      }
      if (start && created < start.getTime()) return false;
      if (end && created >= end.getTime()) return false;
    }
    if (search) {
      const q = search.trim().toLowerCase();
      const patient = line.prescription.encounter.patient;
      const patientName = `${patient.firstName} ${patient.lastName}`.toLowerCase();
      const hospitalNumber = patient.hospitalNumber.toLowerCase();
      const drugName = line.drugName.toLowerCase();
      if (!patientName.includes(q) && !hospitalNumber.includes(q) && !drugName.includes(q)) return false;
    }
    return true;
  });

  const handleAdminister = async (line: ParenteralLine) => {
    if (!confirm(`Confirm ${line.drugName} was administered to ${line.prescription.encounter.patient.firstName} ${line.prescription.encounter.patient.lastName}?`)) return;
    setAdministering((p) => ({ ...p, [line.id]: true }));
    setError("");
    setSuccess("");
    try {
      await api.post(`/prescriptions/lines/${line.id}/administer`, { status: "GIVEN" });
      setSuccess(`✅ Recorded administration of ${line.drugName}`);
      qc.invalidateQueries({ queryKey: ["parenteral-queue"] });
    } catch (err: any) {
      setError(err.response?.data?.error || "Failed to record administration");
    } finally {
      setAdministering((p) => ({ ...p, [line.id]: false }));
    }
  };

  // Group by patient so a nurse working through the queue sees one patient's items together.
  const groupedByPatient = filteredLines.reduce((acc: Record<string, { patient: ParenteralLine["prescription"]["encounter"]["patient"]; lines: ParenteralLine[] }>, line) => {
    const patient = line.prescription.encounter.patient;
    if (!acc[patient.id]) acc[patient.id] = { patient, lines: [] };
    acc[patient.id].lines.push(line);
    return acc;
  }, {});
  const groups = Object.values(groupedByPatient);

  const renderLineCard = (line: ParenteralLine) => {
    const fullyDispensedDevices = line.deviceLines.every((d) => d.status === "DISPENSED");
    return (
      <div key={line.id} style={{ padding: 16, background: "rgba(255,255,255,0.02)", border: "1px solid var(--border-color)", borderRadius: "var(--radius-md)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div>
            <div style={{ fontWeight: 700 }}>
              {line.regimenStep ? (line.regimenStep === "Maintenance" ? "Then" : `At ${line.regimenStep}`) : line.drugName} <span className={`badge ${routeBadge[line.route] || "badge-slate"}`} style={{ marginLeft: 6 }}>{line.route}</span>
            </div>
            <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginTop: 2 }}>
              {line.dose} · {line.frequency} · {line.duration} · Prescribed {new Date(line.prescription.createdAt).toLocaleDateString("en-GB")}
              {line.prescription.doctor && <> by Dr. {line.prescription.doctor.firstName} {line.prescription.doctor.lastName}</>}
            </div>
          </div>
          <button
            className="btn btn-primary btn-sm"
            onClick={() => handleAdminister(line)}
            disabled={administering[line.id]}
          >
            {administering[line.id] ? "..." : "💉 Administer"}
          </button>
        </div>

        {line.deviceLines.length > 0 && (
          <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--border-color)" }}>
            <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>
              Devices {!fullyDispensedDevices && <span style={{ color: "var(--amber-400)" }}>(some not yet dispensed)</span>}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {line.deviceLines.map((d) => (
                <span key={d.id} style={{ fontSize: "0.75rem", padding: "3px 10px", borderRadius: 20, background: d.status === "DISPENSED" ? "rgba(34,197,94,0.12)" : "rgba(245,158,11,0.12)", color: d.status === "DISPENSED" ? "var(--green-400)" : "var(--amber-400)" }}>
                  {d.status === "DISPENSED" ? "✓" : "⏳"} {d.drugName} × {d.quantity} {d.drugItem?.baseUnit || "unit"}(s)
                </span>
              ))}
            </div>
          </div>
        )}

        {line.administrations.length > 0 && (
          <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--border-color)" }}>
            <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>
              Administration History
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {line.administrations.map((a) => (
                <div key={a.id} style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>
                  ✓ Given {new Date(a.administeredAt).toLocaleString("en-GB")}
                  {a.administeredBy && <> by {a.administeredBy.firstName} {a.administeredBy.lastName}</>}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <TopBar title="IV/IM Administration" subtitle="Outpatient parenteral medications ready to give" />
      <div className="page-content">
        <div className="sticky-toolbar" style={{ display: "flex", gap: 12, marginBottom: 16, padding: "12px 4px", flexWrap: "wrap" }}>
          <input
            type="text"
            className="form-control"
            placeholder="Search patient or drug name..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ flex: 1, minWidth: 220, maxWidth: 400 }}
          />
          <SearchableSelect className="form-control" value={routeFilter} onChange={(e) => setRouteFilter(e.target.value)} style={{ width: 160 }}>
            <option value="ALL">All Routes</option>
            <option value="IV">IV</option>
            <option value="IM">IM</option>
          </SearchableSelect>
          <SearchableSelect
            className="form-control"
            value={dateMode}
            onChange={(e) => {
              setDateMode(e.target.value as DateMode);
              setAnchor(new Date());
            }}
            style={{ width: 160 }}
          >
            <option value="ALL">All Dates</option>
            <option value="RANGE">Date Range</option>
            <option value="WEEK">Week</option>
            <option value="MONTH">Month</option>
            <option value="YEAR">Year</option>
          </SearchableSelect>
          {dateMode === "RANGE" && (
            <>
              <input
                type="date"
                className="form-control"
                value={rangeFrom}
                max={rangeTo || undefined}
                onChange={(e) => setRangeFrom(e.target.value)}
                title="From (date prescribed)"
                style={{ width: 160 }}
              />
              <span style={{ alignSelf: "center", color: "var(--text-muted)" }}>to</span>
              <input
                type="date"
                className="form-control"
                value={rangeTo}
                min={rangeFrom || undefined}
                onChange={(e) => setRangeTo(e.target.value)}
                title="To (date prescribed)"
                style={{ width: 160 }}
              />
              {(rangeFrom || rangeTo) && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setRangeFrom(""); setRangeTo(""); }}>
                  Clear
                </button>
              )}
            </>
          )}
          {(dateMode === "WEEK" || dateMode === "MONTH" || dateMode === "YEAR") && (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAnchor(shiftAnchor(dateMode, anchor, -1))} aria-label="Previous period">
                ◀
              </button>
              <span style={{ minWidth: 150, textAlign: "center", fontWeight: 600, fontSize: "0.9rem" }}>{periodLabel(dateMode, anchor)}</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAnchor(shiftAnchor(dateMode, anchor, 1))} aria-label="Next period">
                ▶
              </button>
            </div>
          )}
        </div>

        {error && (
          <div style={{ padding: "12px 16px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-md)", color: "var(--red-400)", marginBottom: 16, fontSize: "0.875rem" }}>
            ⚠️ {error}
          </div>
        )}
        {success && (
          <div style={{ padding: "12px 16px", background: "rgba(34,197,94,0.1)", border: "1px solid rgba(34,197,94,0.2)", borderRadius: "var(--radius-md)", color: "var(--green-400)", marginBottom: 16, fontSize: "0.875rem" }}>
            {success}
          </div>
        )}

        {isLoading ? (
          <div style={{ color: "var(--text-muted)", padding: 40, textAlign: "center" }}>Loading queue...</div>
        ) : groups.length === 0 ? (
          <div className="glass animate-fade-up" style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>
            {lines.length === 0 ? "No IV/IM medications waiting to be administered." : "No medications match your search/filter."}
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {groups.map(({ patient, lines: patientLines }) => (
              <div key={patient.id} className="glass animate-fade-up" style={{ padding: 20 }}>
                <div style={{ fontWeight: 700, fontSize: "1rem", marginBottom: 12 }}>
                  {patient.firstName} {patient.lastName}
                  <span style={{ fontWeight: 400, color: "var(--text-muted)", fontSize: "0.82rem" }}> — {patient.hospitalNumber}</span>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {(() => {
                    const byGroupId = new Map<string, ParenteralLine[]>();
                    const orderedGroups: { groupId: string; lines: ParenteralLine[] }[] = [];
                    for (const line of patientLines) {
                      if (line.regimenGroupId) {
                        if (!byGroupId.has(line.regimenGroupId)) {
                          const arr: ParenteralLine[] = [];
                          byGroupId.set(line.regimenGroupId, arr);
                          orderedGroups.push({ groupId: line.regimenGroupId, lines: arr });
                        }
                        byGroupId.get(line.regimenGroupId)!.push(line);
                      } else {
                        orderedGroups.push({ groupId: line.id, lines: [line] });
                      }
                    }
                    return orderedGroups.map((group) =>
                      group.lines.length > 1 ? (
                        <div key={group.groupId} style={{ padding: 16, border: "1px solid var(--amber-400)", borderRadius: "var(--radius-md)" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
                            <span className="badge badge-amber">🕐 Loading Dose Regimen</span>
                            <span style={{ fontWeight: 700 }}>{group.lines[0].drugName}</span>
                          </div>
                          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                            {group.lines.map((line) => renderLineCard(line))}
                          </div>
                        </div>
                      ) : (
                        renderLineCard(group.lines[0])
                      )
                    );
                  })()}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
