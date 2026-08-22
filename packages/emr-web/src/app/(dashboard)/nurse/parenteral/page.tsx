"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";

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
  prescription: {
    doctor?: { firstName: string; lastName: string };
    encounter: {
      patient: { id: string; firstName: string; lastName: string; hospitalNumber: string };
    };
  };
}

const routeBadge: Record<string, string> = { IV: "badge-teal", IM: "badge-amber" };

export default function ParenteralAdministrationPage() {
  const qc = useQueryClient();
  const [administering, setAdministering] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const { data: lines = [], isLoading } = useQuery<ParenteralLine[]>({
    queryKey: ["parenteral-queue"],
    queryFn: () => api.get("/prescriptions/parenteral-queue").then((r) => r.data),
    refetchInterval: 20_000,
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
  const groupedByPatient = lines.reduce((acc: Record<string, { patient: ParenteralLine["prescription"]["encounter"]["patient"]; lines: ParenteralLine[] }>, line) => {
    const patient = line.prescription.encounter.patient;
    if (!acc[patient.id]) acc[patient.id] = { patient, lines: [] };
    acc[patient.id].lines.push(line);
    return acc;
  }, {});
  const groups = Object.values(groupedByPatient);

  return (
    <>
      <TopBar title="IV/IM Administration" subtitle="Outpatient parenteral medications ready to give" />
      <div className="page-content">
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
            No IV/IM medications waiting to be administered.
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
                  {patientLines.map((line) => {
                    const fullyDispensedDevices = line.deviceLines.every((d) => d.status === "DISPENSED");
                    return (
                      <div key={line.id} style={{ padding: 16, background: "rgba(255,255,255,0.02)", border: "1px solid var(--border-color)", borderRadius: "var(--radius-md)" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                          <div>
                            <div style={{ fontWeight: 700 }}>
                              {line.drugName} <span className={`badge ${routeBadge[line.route] || "badge-slate"}`} style={{ marginLeft: 6 }}>{line.route}</span>
                            </div>
                            <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginTop: 2 }}>
                              {line.dose} · {line.frequency} · {line.duration}
                              {line.prescription.doctor && <> · Prescribed by Dr. {line.prescription.doctor.firstName} {line.prescription.doctor.lastName}</>}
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
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
