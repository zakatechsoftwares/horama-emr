import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { api } from "@/lib/api";
import { SearchableSelect } from "@/components/SearchableSelect";
import { getBookableEncounters, getBookablePatients, bookTheaterCase, getTheaterRooms, BookableEncounter } from "@/lib/api/theater";

interface Patient {
  id: string;
  hospitalNumber: string;
  firstName: string;
  lastName: string;
}

interface Staff {
  id: string;
  firstName: string;
  lastName: string;
  role: string;
}

const STEPS = ["Patient", "Procedure", "Case Details"];

function initials(firstName: string, lastName: string) {
  return `${firstName?.[0] || ""}${lastName?.[0] || ""}`.toUpperCase();
}

function Avatar({ label, size = 38 }: { label: string; size?: number }) {
  return (
    <div
      style={{
        width: size, height: size, borderRadius: "50%", flexShrink: 0,
        background: "rgba(42,125,183,0.16)", color: "var(--teal-300)",
        display: "flex", alignItems: "center", justifyContent: "center",
        fontWeight: 700, fontSize: size * 0.4,
      }}
    >
      {label}
    </div>
  );
}

function StepIndicator({ step }: { step: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", padding: "14px 24px", borderBottom: "1px solid var(--border-color)" }}>
      {STEPS.map((label, i) => {
        const state = i < step ? "done" : i === step ? "active" : "upcoming";
        return (
          <React.Fragment key={label}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div
                style={{
                  width: 24, height: 24, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: "0.75rem", fontWeight: 700, flexShrink: 0,
                  background: state === "upcoming" ? "transparent" : "var(--teal-500)",
                  color: state === "upcoming" ? "var(--text-muted)" : "#fff",
                  border: state === "upcoming" ? "1.5px solid var(--border-color)" : "none",
                }}
              >
                {state === "done" ? "✓" : i + 1}
              </div>
              <span style={{ fontSize: "0.8rem", fontWeight: state === "active" ? 700 : 500, color: state === "upcoming" ? "var(--text-muted)" : "var(--text-primary)" }}>
                {label}
              </span>
            </div>
            {i < STEPS.length - 1 && (
              <div style={{ flex: 1, height: 1, margin: "0 12px", background: i < step ? "var(--teal-500)" : "var(--border-color)" }} />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ fontSize: "0.72rem", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--text-muted)", marginBottom: 10 }}>
      {children}
    </div>
  );
}

// `labour` is set when booking from a labour record: the patient is fixed, there is no
// pre-existing surgical order to pick, and the procedure is chosen here and ordered onto
// the patient's encounter at booking time.
export function TheaterCaseModal({ onClose, onSuccess, labour }: {
  onClose: () => void;
  onSuccess: () => void;
  labour?: { patient: Patient; labourRecordId: string };
}) {
  const [selectedPatientId, setSelectedPatientId] = useState("");
  const [patient, setPatient] = useState<Patient | null>(labour?.patient ?? null);
  const [encounter, setEncounter] = useState<BookableEncounter | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    theaterRoomId: "",
    priority: "ELECTIVE",
    scheduledStart: "",
    surgeonId: "",
    anaesthetistId: "",
    scrubNurseId: "",
    circulatingNurseId: "",
    surgicalServiceId: "",
  });

  const { data: surgicalServices = [] } = useQuery<{ id: string; name: string; category: string; isActive: boolean }[]>({
    queryKey: ["services"],
    queryFn: () => api.get("/services").then((r) => r.data),
    enabled: !!labour,
    select: (all) => all.filter((s) => s.category === "SURGICAL_PROCEDURE" && s.isActive),
  });

  const { data: rooms = [] } = useQuery({ queryKey: ["theater-rooms"], queryFn: getTheaterRooms });
  const { data: bookablePatients = [], isLoading: loadingBookablePatients } = useQuery({
    queryKey: ["bookable-patients"],
    queryFn: getBookablePatients,
  });
  const { data: bookableEncounters = [], isLoading: loadingEncounters } = useQuery({
    queryKey: ["bookable-encounters", patient?.id],
    queryFn: () => getBookableEncounters(patient!.id),
    enabled: !!patient,
  });
  const { data: staff = [] } = useQuery<Staff[]>({
    queryKey: ["theater-staff"],
    queryFn: () => api.get("/users").then((r) => r.data),
  });
  const doctors = staff.filter((s) => s.role === "DOCTOR");
  const anaesthetists = staff.filter((s) => s.role === "DOCTOR" || s.role === "NURSE");
  const nurses = staff.filter((s) => s.role === "NURSE");

  const step = !patient ? 0 : (labour || encounter) ? 2 : 1;
  const selectedSurgicalService = surgicalServices.find((s) => s.id === form.surgicalServiceId);

  const handleSelectPatient = (id: string) => {
    setSelectedPatientId(id);
    const p = bookablePatients.find((bp) => bp.id === id);
    if (p) setPatient(p);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patient || (!encounter && !labour)) return;
    if (!form.surgeonId || !form.scheduledStart) {
      toast.error("Surgeon and scheduled time are required");
      return;
    }
    if (labour && !selectedSurgicalService) {
      toast.error("Select the surgical procedure");
      return;
    }
    setSaving(true);
    try {
      await bookTheaterCase({
        patientId: patient.id,
        ...(labour
          ? {
              labourRecordId: labour.labourRecordId,
              surgicalServiceId: selectedSurgicalService!.id,
              procedureName: selectedSurgicalService!.name,
            }
          : {
              encounterId: encounter!.id,
              admissionId: encounter!.admissionId,
              procedureName: encounter!.surgicalServices.map((s) => s.name).join(", "),
            }),
        theaterRoomId: form.theaterRoomId || null,
        priority: form.priority,
        scheduledStart: new Date(form.scheduledStart).toISOString(),
        surgeonId: form.surgeonId,
        anaesthetistId: form.anaesthetistId || undefined,
        scrubNurseId: form.scrubNurseId || undefined,
        circulatingNurseId: form.circulatingNurseId || undefined,
      });
      toast.success("Theater case booked");
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to book theater case");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-content glass animate-fade-up" style={{ maxWidth: 660, padding: 0, overflow: "hidden" }}>
        <div className="modal-header" style={{ padding: "20px 24px 16px" }}>
          <div>
            <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>🔪 Book Theater Case</h3>
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 2 }}>Schedule a surgical case against an existing procedure order</div>
          </div>
          <button className="btn-icon" onClick={onClose}>×</button>
        </div>

        <StepIndicator step={step} />

        <div style={{ padding: "22px 24px 24px" }}>
          {step === 0 ? (
            <div>
              <SectionLabel>Find Patient</SectionLabel>
              <div style={{ marginBottom: 4 }}>
                <SearchableSelect
                  className="form-control"
                  value={selectedPatientId}
                  onChange={(e) => handleSelectPatient(e.target.value)}
                  disabled={loadingBookablePatients}
                >
                  <option value="">
                    {loadingBookablePatients ? "Loading patients..." : "-- Select a patient with a paid, un-booked surgical procedure order --"}
                  </option>
                  {bookablePatients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.firstName} {p.lastName} ({p.hospitalNumber}) — {p.doctor ? `Dr. ${p.doctor.firstName} ${p.doctor.lastName}` : "Unknown doctor"} — {new Date(p.encounterDate).toLocaleDateString()}
                    </option>
                  ))}
                </SearchableSelect>
              </div>

              {!loadingBookablePatients && bookablePatients.length === 0 && (
                <div style={{ padding: "32px 16px", textAlign: "center", color: "var(--text-muted)", fontSize: "0.85rem", border: "1px dashed var(--border-color)", borderRadius: "var(--radius-md)", marginTop: 14 }}>
                  No patients currently have a paid, un-booked surgical procedure order from the last 7 days. A doctor must order a surgical procedure and it must be paid/cleared before it can be booked into theater.
                </div>
              )}
            </div>
          ) : step === 1 ? (
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20, padding: 12, background: "var(--bg-tertiary, rgba(255,255,255,0.04))", border: "1px solid var(--border-color)", borderRadius: "var(--radius-md)" }}>
                <Avatar label={initials(patient!.firstName, patient!.lastName)} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600 }}>{patient!.firstName} {patient!.lastName}</div>
                  <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>{patient!.hospitalNumber}</div>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setPatient(null); setSelectedPatientId(""); }}>Change</button>
              </div>

              <SectionLabel>Select Surgical Order</SectionLabel>

              {loadingEncounters && (
                <div style={{ padding: "24px 0", textAlign: "center", color: "var(--text-muted)", fontSize: "0.85rem" }}>Loading surgical orders...</div>
              )}
              {!loadingEncounters && bookableEncounters.length === 0 && (
                <div style={{ padding: 20, color: "var(--text-muted)", fontSize: "0.85rem", border: "1px dashed var(--border-color)", borderRadius: "var(--radius-md)", lineHeight: 1.5 }}>
                  This patient has no un-booked surgical procedure orders yet. A doctor must order a surgical procedure on an encounter before it can be booked into theater.
                </div>
              )}
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {bookableEncounters.map((enc) => (
                  <div
                    key={enc.id}
                    className="hover-bg"
                    style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 14, border: "1px solid var(--border-color)", borderRadius: "var(--radius-md)", cursor: "pointer" }}
                    onClick={() => setEncounter(enc)}
                  >
                    <div style={{ fontSize: "1.1rem", lineHeight: 1 }}>🩺</div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600 }}>{enc.surgicalServices.map((s) => s.name).join(", ")}</div>
                      <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: 2 }}>
                        Ordered {new Date(enc.createdAt).toLocaleDateString()} by {enc.doctor ? `Dr. ${enc.doctor.firstName} ${enc.doctor.lastName}` : "unknown doctor"}
                        {enc.admissionId && <span className="badge badge-teal" style={{ marginLeft: 8 }}>Admitted</span>}
                      </div>
                    </div>
                    <span style={{ color: "var(--text-muted)" }}>→</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20, padding: 12, background: "var(--bg-tertiary, rgba(255,255,255,0.04))", border: "1px solid var(--border-color)", borderRadius: "var(--radius-md)" }}>
                <Avatar label={initials(patient!.firstName, patient!.lastName)} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600 }}>{patient!.firstName} {patient!.lastName}</div>
                  <div style={{ fontSize: "0.78rem", color: "var(--teal-300)" }}>
                    {labour ? (selectedSurgicalService?.name ?? "Labour ward — choose the procedure below") : encounter!.surgicalServices.map((s) => s.name).join(", ")}
                  </div>
                </div>
                {!labour && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEncounter(null)}>Change</button>}
              </div>

              {labour && (
                <>
                  <SectionLabel>Surgical Procedure</SectionLabel>
                  <div style={{ marginBottom: 20 }}>
                    <SearchableSelect className="form-control" required value={form.surgicalServiceId} onChange={(e) => setForm((p) => ({ ...p, surgicalServiceId: e.target.value }))}>
                      <option value="">-- Select procedure --</option>
                      {surgicalServices.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </SearchableSelect>
                    <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: 6 }}>
                      The chosen procedure is added to this patient's encounter and billed. Payment clearance is skipped for emergencies.
                    </div>
                  </div>
                </>
              )}

              <SectionLabel>Priority</SectionLabel>
              <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
                <button
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, priority: "ELECTIVE" }))}
                  style={{
                    flex: 1, padding: "10px 14px", borderRadius: "var(--radius-md)", cursor: "pointer", fontWeight: 600, fontSize: "0.85rem",
                    border: `1.5px solid ${form.priority === "ELECTIVE" ? "var(--teal-500)" : "var(--border-color)"}`,
                    background: form.priority === "ELECTIVE" ? "rgba(26,94,140,0.15)" : "transparent",
                    color: form.priority === "ELECTIVE" ? "var(--teal-300)" : "var(--text-muted)",
                  }}
                >
                  🗓️ Elective
                </button>
                <button
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, priority: "EMERGENCY" }))}
                  style={{
                    flex: 1, padding: "10px 14px", borderRadius: "var(--radius-md)", cursor: "pointer", fontWeight: 600, fontSize: "0.85rem",
                    border: `1.5px solid ${form.priority === "EMERGENCY" ? "var(--red-500)" : "var(--border-color)"}`,
                    background: form.priority === "EMERGENCY" ? "rgba(239,68,68,0.15)" : "transparent",
                    color: form.priority === "EMERGENCY" ? "var(--red-400)" : "var(--text-muted)",
                  }}
                >
                  🚨 Emergency
                </button>
              </div>

              <SectionLabel>Schedule</SectionLabel>
              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 20 }}>
                <div style={{ gridColumn: "1 / -1" }}>
                  <label className="form-label">Date &amp; Time *</label>
                  <input type="datetime-local" className="form-control" required value={form.scheduledStart} onChange={(e) => setForm((p) => ({ ...p, scheduledStart: e.target.value }))} />
                </div>
                <div style={{ gridColumn: "1 / -1" }}>
                  <label className="form-label">Theater Room</label>
                  <SearchableSelect className="form-control" value={form.theaterRoomId} onChange={(e) => setForm((p) => ({ ...p, theaterRoomId: e.target.value }))}>
                    <option value="">-- Unassigned --</option>
                    {rooms.filter((r) => r.isActive).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </SearchableSelect>
                </div>
              </div>

              <SectionLabel>Surgical Team</SectionLabel>
              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 24 }}>
                <div>
                  <label className="form-label">Surgeon *</label>
                  <SearchableSelect className="form-control" required value={form.surgeonId} onChange={(e) => setForm((p) => ({ ...p, surgeonId: e.target.value }))}>
                    <option value="">-- Select --</option>
                    {doctors.map((d) => <option key={d.id} value={d.id}>{d.firstName} {d.lastName}</option>)}
                  </SearchableSelect>
                </div>
                <div>
                  <label className="form-label">Anaesthetist</label>
                  <SearchableSelect className="form-control" value={form.anaesthetistId} onChange={(e) => setForm((p) => ({ ...p, anaesthetistId: e.target.value }))}>
                    <option value="">-- Select --</option>
                    {anaesthetists.map((d) => <option key={d.id} value={d.id}>{d.firstName} {d.lastName}</option>)}
                  </SearchableSelect>
                </div>
                <div>
                  <label className="form-label">Scrub Nurse</label>
                  <SearchableSelect className="form-control" value={form.scrubNurseId} onChange={(e) => setForm((p) => ({ ...p, scrubNurseId: e.target.value }))}>
                    <option value="">-- Select --</option>
                    {nurses.map((n) => <option key={n.id} value={n.id}>{n.firstName} {n.lastName}</option>)}
                  </SearchableSelect>
                </div>
                <div>
                  <label className="form-label">Circulating Nurse</label>
                  <SearchableSelect className="form-control" value={form.circulatingNurseId} onChange={(e) => setForm((p) => ({ ...p, circulatingNurseId: e.target.value }))}>
                    <option value="">-- Select --</option>
                    {nurses.map((n) => <option key={n.id} value={n.id}>{n.firstName} {n.lastName}</option>)}
                  </SearchableSelect>
                </div>
              </div>

              <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", borderTop: "1px solid var(--border-color)", paddingTop: 18 }}>
                <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? "Booking..." : "✅ Book Case"}</button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
