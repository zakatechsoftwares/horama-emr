"use client";
/**
 * Next of kin on registration / patient edit. For a child (under 16) this becomes
 * "Parent / Guardian" with name, phone and relationship required (the server checks
 * the same), and the parent can optionally be linked to their own hospital record
 * (search by name, phone or hospital number) — picking them fills in the details.
 */
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { isPaediatric } from "@emr/shared";

export interface GuardianForm {
  dob: string;
  nextOfKinFirstName: string;
  nextOfKinLastName: string;
  nextOfKinPhone: string;
  nextOfKinRelationship: string;
  guardianPatientId: string;
}

interface Found { id: string; firstName: string; lastName: string; hospitalNumber: string; phone: string | null }

export function GuardianFields({
  form,
  onChange,
  linkedGuardian,
  selfId,
}: {
  form: GuardianForm;
  onChange: (fields: Partial<GuardianForm>) => void;
  /** The currently linked guardian record (edit page). */
  linkedGuardian?: Found | null;
  selfId?: string;
}) {
  const child = isPaediatric(form.dob || null);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Found[]>([]);
  const [linked, setLinked] = useState<Found | null>(linkedGuardian ?? null);
  useEffect(() => { if (linkedGuardian) setLinked(linkedGuardian); }, [linkedGuardian]);

  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return; }
    const t = setTimeout(() => {
      api.get(`/patients?q=${encodeURIComponent(q.trim())}&limit=6`)
        .then((r) => setResults((r.data?.data || []).filter((p: Found) => p.id !== selfId)))
        .catch(() => setResults([]));
    }, 300);
    return () => clearTimeout(t);
  }, [q, selfId]);

  const pick = (p: Found) => {
    setLinked(p);
    setQ("");
    setResults([]);
    onChange({
      guardianPatientId: p.id,
      nextOfKinFirstName: form.nextOfKinFirstName || p.firstName,
      nextOfKinLastName: form.nextOfKinLastName || p.lastName,
      nextOfKinPhone: form.nextOfKinPhone || p.phone || "",
    });
  };

  const req = child ? " *" : "";
  const field = (label: string, key: keyof GuardianForm, placeholder: string, type = "text") => (
    <div>
      <label className="form-label">{label}{req}</label>
      <input
        type={type} className="form-control" value={form[key]} placeholder={placeholder}
        onChange={(e) => onChange({ [key]: e.target.value } as Partial<GuardianForm>)}
        required={child && key !== "nextOfKinLastName"}
      />
    </div>
  );

  return (
    <div>
      <div style={{ fontWeight: 700, fontSize: "0.9rem", color: "var(--teal-400)", margin: "20px 0 12px", textTransform: "uppercase", letterSpacing: "0.05em" }}>
        {child ? "🧒 Parent / Guardian" : "Next of Kin"}
      </div>
      {child && (
        <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginBottom: 10 }}>
          This patient is a child (under 16): the parent/guardian&apos;s name, phone and relationship are required. Vaccine reminders go to this phone number.
        </div>
      )}
      <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 16 }}>
        {field("First Name", "nextOfKinFirstName", "First name")}
        <div>
          <label className="form-label">Last Name</label>
          <input className="form-control" value={form.nextOfKinLastName} placeholder="Last name" onChange={(e) => onChange({ nextOfKinLastName: e.target.value })} />
        </div>
        {field("Phone Number", "nextOfKinPhone", "08012345678", "tel")}
        <div>
          <label className="form-label">Relationship{req}</label>
          {child ? (
            <select className="form-control" value={form.nextOfKinRelationship} onChange={(e) => onChange({ nextOfKinRelationship: e.target.value })} required>
              <option value="">Select…</option>
              {["Mother", "Father", "Grandparent", "Aunt / Uncle", "Sibling", "Legal guardian", "Other"].map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          ) : (
            <input className="form-control" value={form.nextOfKinRelationship} placeholder="e.g. Spouse, Parent" onChange={(e) => onChange({ nextOfKinRelationship: e.target.value })} />
          )}
        </div>
      </div>
      {child && (
        <div style={{ marginTop: 12 }}>
          <label className="form-label">Parent/guardian is also a patient here? Link their record (optional)</label>
          {linked ? (
            <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: "0.85rem" }}>
              🔗 <strong>{linked.firstName} {linked.lastName}</strong> <span style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{linked.hospitalNumber}</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setLinked(null); onChange({ guardianPatientId: "" }); }}>Unlink</button>
            </div>
          ) : (
            <div style={{ position: "relative", maxWidth: 420 }}>
              <input className="form-control" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, phone or hospital number…" />
              {results.length > 0 && (
                <div className="glass" style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 20, marginTop: 4, padding: 4 }}>
                  {results.map((p) => (
                    <button key={p.id} type="button" onClick={() => pick(p)} className="hover-bg" style={{ display: "block", width: "100%", textAlign: "left", padding: "6px 10px", background: "none", border: "none", color: "inherit", cursor: "pointer", fontSize: "0.82rem" }}>
                      {p.firstName} {p.lastName} · <span style={{ fontFamily: "monospace" }}>{p.hospitalNumber}</span>{p.phone ? ` · ${p.phone}` : ""}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
