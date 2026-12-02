"use client";
/**
 * Vaccines due: every child (under 16) with NPI vaccines due, overdue, or coming up
 * within the chosen window — open a child to record doses, or send the parent a
 * WhatsApp reminder.
 */
import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { ImmunisationPanel } from "@/components/ImmunisationPanel";
import { matchesSearch } from "@/lib/search";

interface DueRow {
  patient: { id: string; firstName: string; lastName: string; hospitalNumber: string; phone: string | null; nextOfKinFirstName: string | null; nextOfKinLastName: string | null; nextOfKinPhone: string | null };
  age: string;
  overdue: number;
  earliestDue: string;
  due: { code: string; vaccine: string; dose: string; dueDate: string; status: string }[];
}

const ukDate = (d: string) => new Date(d).toLocaleDateString("en-GB", { timeZone: "UTC" });

export default function NurseImmunisationsPage() {
  const [within, setWithin] = useState(7);
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const { data: rows = [], isLoading, refetch } = useQuery<DueRow[]>({
    queryKey: ["immunisations-due", within],
    queryFn: () => api.get(`/immunizations/due?within=${within}`).then((r) => r.data),
  });
  const filtered = rows.filter((r) => matchesSearch(search, [r.patient.firstName, r.patient.lastName, r.patient.hospitalNumber, r.patient.nextOfKinFirstName, r.patient.nextOfKinLastName]));

  const remind = async (patientId: string) => {
    setSending(patientId);
    try {
      const r = await api.post(`/immunizations/patient/${patientId}/remind`);
      toast.success(`Reminder sent on WhatsApp to ${r.data.sentTo}`);
    } catch (e: any) {
      toast.error(e.response?.data?.error || "Could not send the reminder");
    } finally {
      setSending(null);
    }
  };

  return (
    <>
      <TopBar title="Immunisations" subtitle="Children with vaccines due (Nigerian NPI schedule)" />
      <div className="page-content">
        <div className="glass" style={{ padding: 16, marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
          <input className="form-control" style={{ maxWidth: 320 }} placeholder="Search child, hospital no. or parent…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div style={{ display: "flex", gap: 6 }}>
            {[[0, "Due & overdue"], [7, "+ next 7 days"], [30, "+ next 30 days"]].map(([v, label]) => (
              <button key={v} type="button" className={`btn btn-sm ${within === v ? "btn-primary" : "btn-secondary"}`} onClick={() => setWithin(v as number)}>{label}</button>
            ))}
          </div>
          <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{filtered.length} child{filtered.length === 1 ? "" : "ren"}</span>
        </div>

        <div className="glass" style={{ padding: 0, overflowX: "auto" }}>
          <table className="emr-table">
            <thead>
              <tr><th>Child</th><th>Age</th><th>Parent / phone</th><th>Vaccines</th><th /></tr>
            </thead>
            <tbody>
              {isLoading && <tr><td colSpan={5} style={{ textAlign: "center", padding: 32, color: "var(--text-muted)" }}>Loading…</td></tr>}
              {!isLoading && filtered.length === 0 && <tr><td colSpan={5} style={{ textAlign: "center", padding: 32, color: "var(--text-muted)" }}>No children with vaccines due in this period.</td></tr>}
              {filtered.map((r) => (
                <Fragment key={r.patient.id}>
                  <tr>
                    <td>
                      <strong>{r.patient.firstName} {r.patient.lastName}</strong>
                      <div style={{ fontSize: "0.75rem", color: "var(--teal-400)", fontFamily: "monospace" }}>{r.patient.hospitalNumber}</div>
                    </td>
                    <td>{r.age}</td>
                    <td style={{ fontSize: "0.8rem" }}>
                      {[r.patient.nextOfKinFirstName, r.patient.nextOfKinLastName].filter(Boolean).join(" ") || "—"}
                      <div style={{ color: "var(--text-muted)" }}>{r.patient.nextOfKinPhone || r.patient.phone || "no phone"}</div>
                    </td>
                    <td style={{ fontSize: "0.78rem" }}>
                      {r.due.map((d) => (
                        <div key={d.code} style={{ color: d.status === "OVERDUE" ? "var(--red-400)" : d.status === "DUE" ? "var(--teal-400)" : "var(--text-muted)" }}>
                          {d.status === "OVERDUE" ? "⚠️" : d.status === "DUE" ? "🔔" : "🗓️"} {d.vaccine} ({d.dose}) — {d.status === "OVERDUE" ? "overdue since" : "due"} {ukDate(d.dueDate)}
                        </div>
                      ))}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpenId(openId === r.patient.id ? null : r.patient.id)}>
                        {openId === r.patient.id ? "Close" : "Open"}
                      </button>{" "}
                      <button type="button" className="btn btn-secondary btn-sm" disabled={sending === r.patient.id} onClick={() => remind(r.patient.id)}>
                        {sending === r.patient.id ? "Sending…" : "💬 Remind"}
                      </button>
                    </td>
                  </tr>
                  {openId === r.patient.id && (
                    <tr>
                      <td colSpan={5} style={{ background: "rgba(255,255,255,0.02)" }}>
                        <ImmunisationPanel patientId={r.patient.id} canRecord />
                        <div style={{ textAlign: "right", marginTop: 8 }}>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => refetch()}>↻ Refresh list</button>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
