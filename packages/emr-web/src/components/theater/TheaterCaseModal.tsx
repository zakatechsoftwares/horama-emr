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
      <div className="modal-content glass animate-fade-up" style={{ maxWidth: 620 }}>
        <div className="modal-header">
          <h3 style={{ margin: 0 }}>Book Theater Case</h3>
          <button className="btn-icon" onClick={onClose}>×</button>
        </div>

        <div style={{ padding: "20px 24px" }}>
          {!patient ? (
            <div>
              <div style={{ display: "flex", gap: 10, marginBottom: 20 }}>
                <input
                  type="text"
                  className="form-control"
                  placeholder="Search patient by name or hospital number..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleSearch()}
                />
                <button className="btn btn-primary" type="button" onClick={handleSearch}>Search</button>
              </div>
              {searchResults.length > 0 && (
                <div style={{ maxHeight: 300, overflowY: "auto", border: "1px solid var(--border-color)", borderRadius: 8 }}>
                  {searchResults.map((p) => (
                    <div
                      key={p.id}
                      style={{ padding: 12, borderBottom: "1px solid var(--border-color)", cursor: "pointer" }}
                      onClick={() => setPatient(p)}
                      className="hover-bg"
                    >
                      <div style={{ fontWeight: 600 }}>{p.firstName} {p.lastName}</div>
                      <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{p.hospitalNumber}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : !encounter ? (
            <div>
              <div style={{ marginBottom: 20, padding: 12, background: "rgba(255,255,255,0.05)", borderRadius: 8, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div style={{ fontWeight: 600 }}>{patient.firstName} {patient.lastName}</div>
                  <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{patient.hospitalNumber}</div>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPatient(null)}>Change</button>
              </div>

              <div style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginBottom: 12 }}>
                Select the surgical order to book this case against:
              </div>

              {loadingEncounters && <div style={{ color: "var(--text-muted)" }}>Loading surgical orders...</div>}
              {!loadingEncounters && bookableEncounters.length === 0 && (
                <div style={{ padding: 16, color: "var(--text-muted)", border: "1px dashed var(--border-color)", borderRadius: 8 }}>
                  This patient has no un-booked surgical procedure orders. A doctor must order a surgical procedure on an encounter before it can be booked into theater.
                </div>
              )}
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {bookableEncounters.map((enc) => (
                  <div
                    key={enc.id}
                    className="hover-bg"
                    style={{ padding: 12, border: "1px solid var(--border-color)", borderRadius: 8, cursor: "pointer" }}
                    onClick={() => setEncounter(enc)}
                  >
                    <div style={{ fontWeight: 600 }}>{enc.surgicalServices.map((s) => s.name).join(", ")}</div>
                    <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                      Ordered {new Date(enc.createdAt).toLocaleDateString()}{enc.admissionId ? " · Admitted patient" : ""}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit}>
              <div style={{ marginBottom: 20, padding: 12, background: "rgba(255,255,255,0.05)", borderRadius: 8, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div style={{ fontWeight: 600 }}>{patient.firstName} {patient.lastName}</div>
                  <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{encounter.surgicalServices.map((s) => s.name).join(", ")}</div>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEncounter(null)}>Change</button>
              </div>

              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
                <div>
                  <label className="form-label">Theater Room</label>
                  <SearchableSelect className="form-control" value={form.theaterRoomId} onChange={(e) => setForm((p) => ({ ...p, theaterRoomId: e.target.value }))}>
                    <option value="">-- Unassigned --</option>
                    {rooms.filter((r) => r.isActive).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </SearchableSelect>
                </div>
                <div>
                  <label className="form-label">Priority</label>
                  <SearchableSelect className="form-control" value={form.priority} onChange={(e) => setForm((p) => ({ ...p, priority: e.target.value }))}>
                    <option value="ELECTIVE">Elective</option>
                    <option value="EMERGENCY">Emergency</option>
                  </SearchableSelect>
                </div>
                <div style={{ gridColumn: "1 / -1" }}>
                  <label className="form-label">Scheduled Date &amp; Time *</label>
                  <input type="datetime-local" className="form-control" required value={form.scheduledStart} onChange={(e) => setForm((p) => ({ ...p, scheduledStart: e.target.value }))} />
                </div>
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

              <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
                <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? "Booking..." : "Book Case"}</button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
