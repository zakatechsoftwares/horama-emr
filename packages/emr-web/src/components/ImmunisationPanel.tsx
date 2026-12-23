"use client";
/**
 * A child's immunisation record against the Nigerian NPI schedule: each dose with
 * its due date and status (given / due / overdue / upcoming / missed window).
 * Nurses (canRecord) record doses — batch number required when given here, "given
 * elsewhere" for doses copied from the child's card — and can correct or remove a
 * record for 24 hours after entering it; after that it is permanent. Doctors see the
 * record read-only. Also: WhatsApp reminder to the parent (nurses), printable card.
 */
import { Fragment, useRef, useState } from "react";
import { LetterheadHeader, LetterheadFooter } from "@/components/print/HoramaLetterhead";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useReactToPrint } from "react-to-print";
import toast from "react-hot-toast";
import { api } from "@/lib/api";
import { formatAge, type ImmunisationEntry, type VaccineStatus } from "@emr/shared";

interface ImmRecord {
  id: string; code: string; givenAt: string; batchNo: string | null; site: string | null; notes?: string | null; givenElsewhere: boolean;
  createdAt: string; editable: boolean; editableUntil: string;
  givenBy?: { firstName: string; lastName: string } | null;
}
interface ImmData {
  patient: { id: string; firstName: string; lastName: string; hospitalNumber: string; dob: string | null; dobEstimated: boolean; gender: string | null; phone: string | null; nextOfKinFirstName: string | null; nextOfKinLastName: string | null; nextOfKinPhone: string | null };
  schedule: ImmunisationEntry[];
  records: ImmRecord[];
}

const STATUS: Record<VaccineStatus, { label: string; color: string; icon: string }> = {
  GIVEN: { label: "Given", color: "var(--green-400)", icon: "✅" },
  DUE: { label: "Due", color: "var(--teal-400)", icon: "🔔" },
  OVERDUE: { label: "Overdue", color: "var(--red-400)", icon: "⚠️" },
  UPCOMING: { label: "Upcoming", color: "var(--text-muted)", icon: "🗓️" },
  MISSED_WINDOW: { label: "Past age limit", color: "var(--text-muted)", icon: "⛔" },
};

const ukDate = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString("en-GB", { timeZone: "UTC" }) : "—");
const todayIso = () => new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 10);

export function ImmunisationPanel({ patientId, canRecord = false }: { patientId: string; canRecord?: boolean }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery<ImmData>({
    queryKey: ["immunisations", patientId],
    queryFn: () => api.get(`/immunizations/patient/${patientId}`).then((r) => r.data),
    enabled: !!patientId,
  });
  const [open, setOpen] = useState<string | null>(null);
  // When set, the open form corrects this existing record instead of adding one.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({ givenAt: todayIso(), batchNo: "", site: "", notes: "", givenElsewhere: false });
  const [saving, setSaving] = useState(false);
  const [reminding, setReminding] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const print = useReactToPrint({ contentRef: cardRef, documentTitle: `Immunisation-card-${data?.patient.hospitalNumber ?? ""}` });

  if (isLoading || !data) return <div style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>Loading immunisations…</div>;
  if (!data.patient.dob) return <div style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>Record the child&apos;s date of birth to see the immunisation schedule.</div>;

  const recordByCode = new Map(data.records.map((r) => [r.code, r]));
  const visits = Array.from(new Set(data.schedule.map((e) => e.visit)));
  const dueCount = data.schedule.filter((e) => e.status === "DUE" || e.status === "OVERDUE").length;

  const save = async (code: string) => {
    if (!form.givenElsewhere && !form.batchNo.trim()) return toast.error("Enter the vaccine batch number");
    setSaving(true);
    try {
      if (editingId) {
        await api.patch(`/immunizations/${editingId}`, form);
        toast.success("Vaccine record corrected");
      } else {
        await api.post(`/immunizations/patient/${patientId}`, { code, ...form });
        toast.success("Vaccine recorded");
      }
      setOpen(null);
      setEditingId(null);
      setForm({ givenAt: todayIso(), batchNo: "", site: "", notes: "", givenElsewhere: false });
      qc.invalidateQueries({ queryKey: ["immunisations", patientId] });
      qc.invalidateQueries({ queryKey: ["immunisations-due"] });
    } catch (e: any) {
      toast.error(e.response?.data?.error || "Could not record the vaccine");
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (rec: ImmRecord) => {
    setEditingId(rec.id);
    setOpen(rec.code);
    setForm({ givenAt: new Date(rec.givenAt).toISOString().slice(0, 10), batchNo: rec.batchNo || "", site: rec.site || "", notes: rec.notes || "", givenElsewhere: rec.givenElsewhere });
  };
  const until = (rec: ImmRecord) => new Date(rec.editableUntil).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

  const remove = async (rec: ImmRecord) => {
    if (!confirm("Remove this vaccine record? Only do this if it was entered by mistake (possible within 24 hours of recording).")) return;
    try {
      await api.delete(`/immunizations/${rec.id}`);
      qc.invalidateQueries({ queryKey: ["immunisations", patientId] });
      qc.invalidateQueries({ queryKey: ["immunisations-due"] });
    } catch (e: any) {
      toast.error(e.response?.data?.error || "Could not remove the record");
    }
  };

  const remind = async () => {
    setReminding(true);
    try {
      const r = await api.post(`/immunizations/patient/${patientId}/remind`);
      toast.success(`Reminder sent on WhatsApp to ${r.data.sentTo}`);
    } catch (e: any) {
      toast.error(e.response?.data?.error || "Could not send the reminder");
    } finally {
      setReminding(false);
    }
  };

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
        <div style={{ fontSize: "0.82rem" }}>
          {dueCount > 0 ? <span style={{ color: "var(--red-400)", fontWeight: 700 }}>⚠️ {dueCount} vaccine{dueCount === 1 ? "" : "s"} due or overdue</span> : <span style={{ color: "var(--green-400)", fontWeight: 600 }}>✅ Up to date for age</span>}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          {canRecord && dueCount > 0 && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={remind} disabled={reminding}>
              {reminding ? "Sending…" : "💬 WhatsApp reminder"}
            </button>
          )}
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => print()}>🖨️ Print card</button>
        </div>
      </div>

      {!canRecord && (
        <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginBottom: 8 }}>
          Read-only — vaccines are given and recorded by the nurses (at vitals or on the Immunisations page).
        </div>
      )}
      <div style={{ overflowX: "auto" }}>
        <table className="emr-table" style={{ fontSize: "0.8rem" }}>
          <thead>
            <tr><th>Age</th><th>Vaccine</th><th>Due</th><th>Status</th><th>Given</th>{canRecord && <th />}</tr>
          </thead>
          <tbody>
            {data.schedule.map((e) => {
              const st = STATUS[e.status];
              const rec = recordByCode.get(e.code);
              return (
                <Fragment key={e.code}>
                  <tr>
                    <td style={{ color: "var(--text-muted)", whiteSpace: "nowrap" }}>{e.visit}</td>
                    <td><strong>{e.vaccine}</strong> <span style={{ color: "var(--text-muted)" }}>({e.dose})</span></td>
                    <td style={{ whiteSpace: "nowrap" }}>{ukDate(e.dueDate)}</td>
                    <td style={{ color: st.color, fontWeight: 600, whiteSpace: "nowrap" }}>{st.icon} {st.label}</td>
                    <td style={{ fontSize: "0.75rem" }}>
                      {rec ? (
                        <>
                          {ukDate(rec.givenAt)}{rec.batchNo ? ` · batch ${rec.batchNo}` : ""}{rec.givenElsewhere ? " · given elsewhere" : ""}
                          {rec.givenBy && <span style={{ color: "var(--text-muted)" }}> · recorded by {rec.givenBy.firstName} {rec.givenBy.lastName}</span>}
                        </>
                      ) : "—"}
                    </td>
                    {canRecord && (
                      <td style={{ whiteSpace: "nowrap" }}>
                        {rec ? (
                          rec.editable ? (
                            <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                              {open === e.code ? (
                                <button type="button" className="btn btn-secondary btn-sm" style={{ padding: "2px 8px", fontSize: "0.72rem" }} onClick={() => { setOpen(null); setEditingId(null); }}>Cancel</button>
                              ) : (
                                <button type="button" className="btn btn-secondary btn-sm" style={{ padding: "2px 8px", fontSize: "0.72rem" }} onClick={() => startEdit(rec)} title={`Editable until ${until(rec)}`}>Edit</button>
                              )}
                              <button type="button" onClick={() => remove(rec)} style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", fontSize: "0.72rem" }} title={`Remove (entered by mistake) — possible until ${until(rec)}`}>✕</button>
                            </span>
                          ) : (
                            <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }} title="Records can only be changed within 24 hours of being recorded">🔒 permanent</span>
                          )
                        ) : e.status !== "UPCOMING" || open === e.code ? (
                          <button type="button" className="btn btn-secondary btn-sm" style={{ padding: "2px 8px", fontSize: "0.72rem" }} onClick={() => { setEditingId(null); setForm({ givenAt: todayIso(), batchNo: "", site: "", notes: "", givenElsewhere: false }); setOpen(open === e.code ? null : e.code); }}>
                            {open === e.code ? "Cancel" : "Record"}
                          </button>
                        ) : null}
                      </td>
                    )}
                  </tr>
                  {open === e.code && (
                    <tr>
                      <td colSpan={canRecord ? 6 : 5} style={{ background: "rgba(56,189,248,0.05)" }}>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, alignItems: "end" }}>
                          <div>
                            <label className="form-label">Date given</label>
                            <input type="date" className="form-control" value={form.givenAt} max={todayIso()} onChange={(ev) => setForm((f) => ({ ...f, givenAt: ev.target.value }))} />
                          </div>
                          <div>
                            <label className="form-label">Batch no.{!form.givenElsewhere && " *"}</label>
                            <input className="form-control" value={form.batchNo} onChange={(ev) => setForm((f) => ({ ...f, batchNo: ev.target.value }))} placeholder="e.g. 4K21B" />
                          </div>
                          <div>
                            <label className="form-label">Site / route</label>
                            <input className="form-control" value={form.site} onChange={(ev) => setForm((f) => ({ ...f, site: ev.target.value }))} placeholder={e.route || ""} />
                          </div>
                          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: "0.75rem", cursor: "pointer" }}>
                            <input type="checkbox" checked={form.givenElsewhere} onChange={(ev) => setForm((f) => ({ ...f, givenElsewhere: ev.target.checked }))} />
                            Given elsewhere (from the child&apos;s card)
                          </label>
                          <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={() => save(e.code)}>
                            {saving ? "Saving…" : editingId ? `Save correction` : `Save ${e.vaccine} (${e.dose})`}
                          </button>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Printable immunisation card */}
      <div style={{ display: "none" }}>
        <div ref={cardRef} style={{ padding: 24, fontFamily: "Arial, sans-serif", color: "#111", fontSize: 12 }}>
          <LetterheadHeader compact />
          <h2 style={{ margin: "0 0 4px", fontSize: 18 }}>Child Immunisation Card</h2>
          <div style={{ marginBottom: 12 }}>
            <strong>{data.patient.firstName} {data.patient.lastName}</strong> · {data.patient.hospitalNumber} · {data.patient.gender === "MALE" ? "Male" : data.patient.gender === "FEMALE" ? "Female" : "—"}<br />
            Date of birth: {ukDate(data.patient.dob)}{data.patient.dobEstimated ? " (estimated)" : ""} · Age {formatAge(data.patient.dob, { estimated: data.patient.dobEstimated })}<br />
            Parent/guardian: {[data.patient.nextOfKinFirstName, data.patient.nextOfKinLastName].filter(Boolean).join(" ") || "—"} · {data.patient.nextOfKinPhone || data.patient.phone || "—"}
          </div>
          {visits.map((v) => (
            <div key={v} style={{ marginBottom: 8, breakInside: "avoid" }}>
              <div style={{ fontWeight: 700, borderBottom: "1px solid #999", marginBottom: 2 }}>{v}</div>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <tbody>
                  {data.schedule.filter((e) => e.visit === v).map((e) => {
                    const rec = recordByCode.get(e.code);
                    return (
                      <tr key={e.code}>
                        <td style={{ padding: "2px 4px", width: "40%" }}>{e.vaccine} ({e.dose})</td>
                        <td style={{ padding: "2px 4px", width: "20%" }}>Due {ukDate(e.dueDate)}</td>
                        <td style={{ padding: "2px 4px" }}>{rec ? `Given ${ukDate(rec.givenAt)}${rec.batchNo ? ` · batch ${rec.batchNo}` : ""}` : e.status === "MISSED_WINDOW" ? "Not given (past age limit)" : "____________________"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}
          <div style={{ marginTop: 12, fontSize: 10, color: "#555" }}>Nigerian National Programme on Immunization (NPI) routine schedule. Bring this card to every visit.</div>
          <LetterheadFooter />
        </div>
      </div>
    </div>
  );
}
