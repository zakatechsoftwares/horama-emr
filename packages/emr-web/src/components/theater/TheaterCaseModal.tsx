import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { api } from "@/lib/api";
import { SearchableSelect } from "@/components/SearchableSelect";
import { getBookableEncounters, bookTheaterCase, getTheaterRooms, BookableEncounter } from "@/lib/api/theater";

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
        background: "rgba(65,105,196,0.16)", color: "var(--teal-300)",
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

export function TheaterCaseModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: () => void }) {
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState<Patient[]>([]);
  const [patient, setPatient] = useState<Patient | null>(null);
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
  });

  const { data: rooms = [] } = useQuery({ queryKey: ["theater-rooms"], queryFn: getTheaterRooms });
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

  const step = !patient ? 0 : !encounter ? 1 : 2;

  const handleSearch = async () => {
    if (!search.trim()) return;
    try {
      const res = await api.get(`/patients?q=${search}`);
      setSearchResults(res.data?.data || []);
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Search failed");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patient || !encounter) return;
    if (!form.surgeonId || !form.scheduledStart) {
      toast.error("Surgeon and scheduled time are required");
      return;
    }
    setSaving(true);
    try {
      await bookTheaterCase({
        patientId: patient.id,
        encounterId: encounter.id,
        admissionId: encounter.admissionId,
        theaterRoomId: form.theaterRoomId || null,
        procedureName: encounter.surgicalServices.map((s) => s.name).join(", "),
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
              <div style={{ display: "flex", gap: 10, marginBottom: 18 }}>
                <div style={{ position: "relative", flex: 1 }}>
                  <span style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", opacity: 0.5, pointerEvents: "none" }}>🔍</span>
                  <input
                    type="text"
                    className="form-control"
                    style={{ paddingLeft: 34 }}
                    placeholder="Search by name or hospital number..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleSearch()}
                    autoFocus
                  />
                </div>
                <button className="btn btn-primary" type="button" onClick={handleSearch}>Search</button>
              </div>

              {searchResults.length > 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 320, overflowY: "auto" }}>
                  {searchResults.map((p) => (
                    <div
                      key={p.id}
                      className="hover-bg"
                      style={{ display: "flex", alignItems: "center", gap: 12, padding: 12, border: "1px solid var(--border-color)", borderRadius: "var(--radius-md)", cursor: "pointer" }}
                      onClick={() => setPatient(p)}
                    >
                      <Avatar label={initials(p.firstName, p.lastName)} />
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 600 }}>{p.firstName} {p.lastName}</div>
                        <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>{p.hospitalNumber}</div>
                      </div>
                      <span style={{ color: "var(--text-muted)" }}>→</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ padding: "32px 16px", textAlign: "center", color: "var(--text-muted)", fontSize: "0.85rem", border: "1px dashed var(--border-color)", borderRadius: "var(--radius-md)" }}>
                  Search for the patient you want to book a theater case for.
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
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPatient(null)}>Change</button>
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
                        Ordered {new Date(enc.createdAt).toLocaleDateString()}{enc.admissionId && <span className="badge badge-teal" style={{ marginLeft: 8 }}>Admitted</span>}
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
                  <div style={{ fontSize: "0.78rem", color: "var(--teal-300)" }}>{encounter!.surgicalServices.map((s) => s.name).join(", ")}</div>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEncounter(null)}>Change</button>
              </div>

              <SectionLabel>Priority</SectionLabel>
              <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
                <button
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, priority: "ELECTIVE" }))}
                  style={{
                    flex: 1, padding: "10px 14px", borderRadius: "var(--radius-md)", cursor: "pointer", fontWeight: 600, fontSize: "0.85rem",
                    border: `1.5px solid ${form.priority === "ELECTIVE" ? "var(--teal-500)" : "var(--border-color)"}`,
                    background: form.priority === "ELECTIVE" ? "rgba(46,74,158,0.15)" : "transparent",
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
