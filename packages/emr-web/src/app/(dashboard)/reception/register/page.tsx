"use client";
import { DobField } from "@/components/DobField";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { SearchableSelect } from "@/components/SearchableSelect";
import toast from "react-hot-toast";

import { DirectLabOrderModal } from "../patients/DirectLabOrderModal";

const SectionTitle = ({ children }: { children: React.ReactNode }) => (
  <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--teal-400)", textTransform: "uppercase", letterSpacing: "0.1em", margin: "28px 0 16px", display: "flex", alignItems: "center", gap: 8 }}>
    <div style={{ flex: 1, height: 1, background: "rgba(26,94,140,0.2)" }} />
    {children}
    <div style={{ flex: 1, height: 1, background: "rgba(26,94,140,0.2)" }} />
  </div>
);

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div>
    <label className="form-label">{label}</label>
    {children}
  </div>
);

interface HmoCompany { id: string; name: string; }

// FAMILY_ACCOUNT vs FAMILY_DEFERRED is no longer an independent choice — it's
// derived from whichever family gets picked (see the family dropdown below),
// since the backend now does the same derivation from that family's own
// creditLimit regardless of what's sent (patientsController's
// resolveFamilyPaymentType). This just keeps the UI from showing a choice
// that the backend would silently override anyway.
const isFamilyPaymentType = (t: string) => t === "FAMILY_DEFERRED" || t === "FAMILY_ACCOUNT";

export default function RegisterPatientPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [submitType, setSubmitType] = useState<"OUTPATIENT" | "DIRECT_LAB" | "REGISTER_ONLY">("OUTPATIENT");
  const [createdPatient, setCreatedPatient] = useState<{id: string; firstName: string; lastName: string} | null>(null);
  
  const [form, setForm] = useState({
    firstName: "", lastName: "", dob: "", dobEstimated: false, gender: "", phone: "", address: "", city: "", state: "", email: "",
    legacyHospitalNumber: "",
    nextOfKinFirstName: "", nextOfKinLastName: "", nextOfKinPhone: "", nextOfKinRelationship: "",
    paymentType: "OUT_OF_POCKET", hmoCompanyId: "", familyProfileId: "", corporateOrganizationId: "", corporateIdNumber: "", insurancePolicyNo: "", creditLimit: "",
    corporateRelationship: "", corporateStaffName: "", corporateCostCenter: "",
    registrationServiceId: "",
  });

  const { data: hmoCompanies = [] } = useQuery<HmoCompany[]>({
    queryKey: ["hmo-companies"],
    queryFn: () => api.get("/hmo/companies").then((r) => r.data),
  });

  // A brand-new patient (no legacy hospital number) must pay a one-time registration
  // fee, from this Registration-category catalog, before check-in moves them into the
  // nurses' queue — see visitsController's registrationServiceId branch.
  const { data: allServices = [] } = useQuery<{ id: string; name: string; category: string; price: number; isActive: boolean }[]>({
    queryKey: ["services"],
    queryFn: () => api.get("/services").then((r) => r.data),
  });
  const registrationServices = allServices.filter((s) => s.category === "REGISTRATION" && s.isActive);
  const needsRegistrationFee = submitType === "OUTPATIENT" && !form.legacyHospitalNumber.trim();

  const { data: familyProfiles = [] } = useQuery<{id: string, familyName: string, creditLimit: number | null}[]>({
    queryKey: ["family-profiles"],
    queryFn: () => api.get("/family").then((r) => r.data),
  });

  const { data: corporateOrgs = [] } = useQuery<{id: string, name: string, creditLimit: number | null}[]>({
    queryKey: ["corporate-organizations"],
    queryFn: () => api.get("/corporate").then((r) => r.data),
  });

  const set = (field: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((prev) => ({ ...prev, [field]: e.target.value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!form.dob) {
      setError(form.dobEstimated ? "Enter the patient's estimated age (years and/or months)." : "Date of birth is required. If the exact date isn't known, tick \"Exact date not known\" and enter an estimated age.");
      return;
    }
    
    if (form.paymentType === "INSURANCE" && !form.hmoCompanyId) {
      setError("Please select an HMO Company for Insurance patients.");
      return;
    }

    if (isFamilyPaymentType(form.paymentType) && !form.familyProfileId) {
      setError("Please select a family account.");
      return;
    }

    if (needsRegistrationFee && !form.registrationServiceId) {
      setError("This patient has no legacy hospital number — please select a Registration Fee service before checking them in.");
      return;
    }

    setLoading(true);
    try {
      const payload: any = { ...form };
      delete payload.registrationServiceId;
      if (!isFamilyPaymentType(form.paymentType)) {
        delete payload.familyProfileId;
        delete payload.creditLimit;
      }
      if (form.paymentType !== "CORPORATE_DEFERRED") {
        delete payload.corporateOrganizationId;
        delete payload.corporateIdNumber;
        delete payload.corporateRelationship;
        delete payload.corporateStaffName;
        delete payload.corporateCostCenter;
      } else if (form.corporateRelationship === "STAFF") {
        delete payload.corporateStaffName;
      }
      if (form.paymentType !== "INSURANCE") {
        delete payload.hmoCompanyId;
        delete payload.insurancePolicyNo;
      }
      const { data } = await api.post("/patients", payload);

      if (submitType === "DIRECT_LAB") {
        setCreatedPatient({ id: data.id, firstName: data.firstName, lastName: data.lastName });
        setLoading(false);
        return; // Don't redirect, open modal
      }

      if (submitType === "REGISTER_ONLY") {
        toast.success(`${data.firstName} ${data.lastName} registered — not checked in.`);
        router.push("/reception");
        return; // No visit created, no investigation queue
      }

      await api.post("/visits", {
        patientId: data.id,
        type: "OUTPATIENT",
        registrationServiceId: needsRegistrationFee ? form.registrationServiceId : undefined,
      });
      if (needsRegistrationFee) {
        toast.success(`${data.firstName} ${data.lastName} registered — awaiting registration fee payment at the cashier.`);
      }
      router.push("/reception");
    } catch (err: any) {
      setError(err.response?.data?.error || "Failed to register patient");
      setLoading(false);
    }
  };

  return (
    <>
      <TopBar title="Register Patient" subtitle="Create new patient record" />
      <div className="page-content">
        <form onSubmit={handleSubmit}>
          <div className="glass animate-fade-up" style={{ padding: 28, maxWidth: 960 }}>

            {error && (
              <div style={{ padding: "12px 16px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-md)", color: "var(--red-400)", marginBottom: 24, fontSize: "0.875rem" }}>
                ⚠️ {error}
              </div>
            )}

            <SectionTitle>Personal Information</SectionTitle>
            <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 16 }}>
              <Field label="First Name *">
                <input className="form-control" value={form.firstName} onChange={set("firstName")} placeholder="e.g. Amina" required />
              </Field>
              <Field label="Last Name *">
                <input className="form-control" value={form.lastName} onChange={set("lastName")} placeholder="e.g. Bello" required />
              </Field>
              <Field label="Date of Birth *">
                <DobField
                  dob={form.dob}
                  estimated={form.dobEstimated}
                  onChange={(dob, dobEstimated) => setForm((prev) => ({ ...prev, dob, dobEstimated }))}
                />
              </Field>
              <Field label="Gender *">
                <SearchableSelect className="form-control" value={form.gender} onChange={set("gender")} required>
                  <option value="">Select gender</option>
                  <option value="MALE">Male</option>
                  <option value="FEMALE">Female</option>
                  <option value="OTHER">Other</option>
                </SearchableSelect>
              </Field>
              <Field label="Phone Number *">
                <input type="tel" className="form-control" value={form.phone} onChange={set("phone")} placeholder="08012345678" required />
              </Field>
              <Field label="Email">
                <input type="email" className="form-control" value={form.email} onChange={set("email")} placeholder="patient@email.com" />
              </Field>
              <Field label="Address">
                <input className="form-control" value={form.address} onChange={set("address")} placeholder="House number, street" />
              </Field>
              <Field label="City">
                <input className="form-control" value={form.city} onChange={set("city")} placeholder="City" />
              </Field>
              <Field label="State">
                <input className="form-control" value={form.state} onChange={set("state")} placeholder="State" />
              </Field>
              <Field label="Legacy Hospital Number (Optional)">
                <input className="form-control" value={form.legacyHospitalNumber} onChange={set("legacyHospitalNumber")} placeholder="Old paper/folder number, if any" />
              </Field>
            </div>

            {needsRegistrationFee && (
              <div style={{ marginTop: 20, padding: 16, background: "rgba(245,158,11,0.06)", border: "1px solid rgba(245,158,11,0.25)", borderRadius: "var(--radius-md)" }}>
                <div style={{ fontWeight: 700, color: "var(--amber-400)", marginBottom: 4 }}>⚠️ Registration Fee Required</div>
                <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginBottom: 12 }}>
                  This patient has no legacy hospital number — select a registration fee below. They'll be checked in but held at the cashier until it's paid, before joining the nurses' queue.
                </div>
                <Field label="Registration Service *">
                  <SearchableSelect className="form-control" value={form.registrationServiceId} onChange={set("registrationServiceId")} required={needsRegistrationFee}>
                    <option value="">Select a registration fee...</option>
                    {registrationServices.map((s) => (
                      <option key={s.id} value={s.id}>{s.name} — ₦{Number(s.price).toLocaleString()}</option>
                    ))}
                  </SearchableSelect>
                  {registrationServices.length === 0 && (
                    <div style={{ fontSize: "0.78rem", color: "var(--red-400)", marginTop: 6 }}>
                      No active Registration services found — add one under Admin &gt; Service Prices first.
                    </div>
                  )}
                </Field>
              </div>
            )}

            <SectionTitle>Next of Kin</SectionTitle>
            <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 16 }}>
              <Field label="First Name">
                <input className="form-control" value={form.nextOfKinFirstName} onChange={set("nextOfKinFirstName")} placeholder="First name" />
              </Field>
              <Field label="Last Name">
                <input className="form-control" value={form.nextOfKinLastName} onChange={set("nextOfKinLastName")} placeholder="Last name" />
              </Field>
              <Field label="Phone Number">
                <input type="tel" className="form-control" value={form.nextOfKinPhone} onChange={set("nextOfKinPhone")} placeholder="08012345678" />
              </Field>
              <Field label="Relationship">
                <input className="form-control" value={form.nextOfKinRelationship} onChange={set("nextOfKinRelationship")} placeholder="e.g. Spouse, Parent" />
              </Field>
            </div>

            <SectionTitle>Payment Class</SectionTitle>

            {/* Visual Payment Type Selector */}
            <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 12, marginBottom: 20 }}>
              {[
                { type: "OUT_OF_POCKET", icon: "💵", label: "Out of Pocket", desc: "Pays by cash, POS, or bank transfer. Can request discounts or part-payments." },
                { type: "INSURANCE", icon: "🛡️", label: "Insurance (HMO)", desc: "Covered by insurance. Each service needs a WhatsApp auth code from the HMO." },
                { type: "FAMILY_DEFERRED", icon: "👨‍👩‍👧", label: "Family Account", desc: "Billed against a shared family account. Deferred (credit) vs Deposit (prepaid) is set by the family itself — pick the family below. Requires Proprietor approval." },
                { type: "CORPORATE_DEFERRED", icon: "🏢", label: "Corporate Deferred", desc: "Bills accumulate up to a credit limit and are paid at a later date." },
              ].map((opt) => {
                const isActive = opt.type === "FAMILY_DEFERRED" ? isFamilyPaymentType(form.paymentType) : form.paymentType === opt.type;
                return (
                <div
                  key={opt.type}
                  onClick={() => setForm((p) => ({ ...p, paymentType: opt.type }))}
                  style={{
                    padding: 16, borderRadius: "var(--radius-md)", cursor: "pointer",
                    border: `2px solid ${isActive ? "var(--teal-400)" : "var(--border-color)"}`,
                    background: isActive ? "rgba(26,94,140,0.08)" : "transparent",
                    transition: "all 0.2s ease",
                  }}
                >
                  <div style={{ fontSize: "1.4rem", marginBottom: 8 }}>{opt.icon}</div>
                  <div style={{ fontWeight: 700, marginBottom: 4, fontSize: "0.9rem" }}>{opt.label}</div>
                  <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", lineHeight: 1.5 }}>{opt.desc}</div>
                </div>
                );
              })}
            </div>

            {/* Conditional fields per payment type */}
            {form.paymentType === "INSURANCE" && (
              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 16 }}>
                <Field label="HMO Company *">
                  <SearchableSelect className="form-control" value={form.hmoCompanyId} onChange={set("hmoCompanyId")} required={form.paymentType === "INSURANCE"}>
                    <option value="">Select HMO company...</option>
                    {hmoCompanies.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </SearchableSelect>
                </Field>
                <Field label="Membership / Policy Number">
                  <input className="form-control" value={form.insurancePolicyNo} onChange={set("insurancePolicyNo")} placeholder="e.g. NHIS/2026/00123" />
                </Field>
              </div>
            )}

            {isFamilyPaymentType(form.paymentType) && (
              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 16 }}>
                <Field label="Family Account *">
                  <SearchableSelect
                    className="form-control"
                    value={form.familyProfileId}
                    onChange={(e) => {
                      const familyProfileId = e.target.value;
                      const family = familyProfiles.find((f) => f.id === familyProfileId);
                      setForm((p) => ({
                        ...p,
                        familyProfileId,
                        paymentType: family ? (family.creditLimit !== null ? "FAMILY_DEFERRED" : "FAMILY_ACCOUNT") : p.paymentType,
                      }));
                    }}
                  >
                    <option value="">Select account...</option>
                    {familyProfiles.map((f) => (
                      <option key={f.id} value={f.id}>{f.familyName} {f.creditLimit ? `(Limit: ₦${f.creditLimit})` : ""}</option>
                    ))}
                  </SearchableSelect>
                  {form.familyProfileId && (() => {
                    const family = familyProfiles.find((f) => f.id === form.familyProfileId);
                    if (!family) return null;
                    return family.creditLimit !== null ? (
                      <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: 6 }}>
                        👨‍👩‍👧 This family is set up as a Deferred/Credit account (limit ₦{family.creditLimit.toLocaleString()}) — bills accumulate against the family's shared balance.
                      </div>
                    ) : (
                      <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: 6 }}>
                        🏦 This family is set up as a Deposit account — bills are deducted from the family's prepaid balance.
                      </div>
                    );
                  })()}
                </Field>
              </div>
            )}

            {form.paymentType === "CORPORATE_DEFERRED" && (
              <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 16 }}>
                <Field label="Corporate Organization *">
                  <SearchableSelect className="form-control" value={form.corporateOrganizationId} onChange={set("corporateOrganizationId")}>
                    <option value="">Select organization...</option>
                    {corporateOrgs.map((c) => (
                      <option key={c.id} value={c.id}>{c.name} {c.creditLimit ? `(Limit: ₦${c.creditLimit})` : ""}</option>
                    ))}
                  </SearchableSelect>
                </Field>
                <Field label="Staff / ID Number">
                  <input className="form-control" value={form.corporateIdNumber} onChange={set("corporateIdNumber")} placeholder="e.g. Employee ID" />
                </Field>
                <Field label="Beneficiary Type">
                  <SearchableSelect className="form-control" value={form.corporateRelationship} onChange={set("corporateRelationship")}>
                    <option value="">Select...</option>
                    <option value="STAFF">Staff</option>
                    <option value="SPOUSE">Spouse</option>
                    <option value="CHILD">Child</option>
                  </SearchableSelect>
                </Field>
                {(form.corporateRelationship === "SPOUSE" || form.corporateRelationship === "CHILD") && (
                  <Field label="Name of Staff">
                    <input className="form-control" value={form.corporateStaffName} onChange={set("corporateStaffName")} placeholder="Principal staff member" />
                  </Field>
                )}
                <Field label="Cost Center">
                  <input className="form-control" value={form.corporateCostCenter} onChange={set("corporateCostCenter")} />
                </Field>
              </div>
            )}

            <div style={{ marginTop: 32, display: "flex", gap: 12 }}>
              <button type="submit" onClick={() => setSubmitType("OUTPATIENT")} className="btn btn-primary btn-lg" disabled={loading}>
                {loading && submitType === "OUTPATIENT" ? "Registering..." : "✅ Register & Send to Doctor"}
              </button>
              <button type="submit" onClick={() => setSubmitType("DIRECT_LAB")} className="btn btn-secondary btn-lg" disabled={loading} style={{ borderColor: "var(--teal-400)", color: "var(--teal-400)", background: "rgba(45,212,191,0.05)" }}>
                {loading && submitType === "DIRECT_LAB" ? "Registering..." : "🧪 Register & Direct Investigations"}
              </button>
              <button type="submit" onClick={() => setSubmitType("REGISTER_ONLY")} className="btn btn-secondary btn-lg" disabled={loading} title="Creates the patient record only — no visit is started, no queue is joined">
                {loading && submitType === "REGISTER_ONLY" ? "Registering..." : "📋 Register Only (No Check-In)"}
              </button>
              <button type="button" className="btn btn-secondary btn-lg" onClick={() => router.back()} style={{ marginLeft: "auto" }}>
                Cancel
              </button>
            </div>
          </div>
        </form>
      </div>

      {createdPatient && (
        <DirectLabOrderModal
          patient={createdPatient}
          onClose={() => router.push("/reception")}
          onSuccess={() => router.push("/reception")}
        />
      )}
    </>
  );
}
