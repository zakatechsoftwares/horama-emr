"use client";
import React, { useState, lazy, Suspense, useEffect } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { consentApi } from "@/lib/api/consents";
import { api } from "@/lib/api";
import toast from "react-hot-toast";
import { SearchableSelect } from "@/components/SearchableSelect";
import { saveDemoThumbprint } from "@/lib/demoThumbprint";

const SignaturePadComponent = lazy(() => import("./SignaturePad"));
const BiometricCapture = lazy(() => import("./BiometricCapture"));

type CaptureMode = "DIGITAL_SIGNATURE" | "BIOMETRIC_THUMB" | "UNSIGNED";

interface Props {
  patientId: string;
  patientName: string;
  admissionId?: string;
  encounterId?: string;
  onClose: () => void;
  onSaved?: (consent: any) => void;
}

export default function ConsentFormModal({
  patientId,
  patientName,
  admissionId,
  encounterId,
  onClose,
  onSaved,
}: Props) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    procedureName: "",
    procedureDetails: "",
    risksAndComplications: "",
    alternatives: "",
    patientName: patientName,
    relationship: "Self",
    witnessName: "",
    consentGiven: false,
    consentDate: new Date().toISOString().slice(0, 10),
    anaesthesiaTypes: [] as string[],
  });
  const [captureMode, setCaptureMode] = useState<CaptureMode>("DIGITAL_SIGNATURE");
  const [signatureImage, setSignatureImage] = useState<string | null>(null);
  const [thumbprintImage, setThumbprintImage] = useState<string | null>(null);
  const [demoImage, setDemoImage] = useState<string | null>(null); // kept in the browser only, for the printout
  const readiness=useQuery({queryKey:["consent-reader-ready"],enabled:captureMode==="BIOMETRIC_THUMB",
    queryFn:async()=> (await api.get("/consents/capture/readiness")).data.ready===true,retry:false});
  const [permission,permit]=useState(false);
  const revision=JSON.stringify([patientId,admissionId,encounterId,form,captureMode]);
  useEffect(()=>{permit(false);setThumbprintImage(null);setDemoImage(null)},[revision]);
  const [witnessSignatureImage, setWitnessSignatureImage] = useState<string | null>(null);
  const [printAfterSave, setPrintAfterSave] = useState(false);
  const [savedConsent, setSavedConsent] = useState<any>(null);
  const [mounted, setMounted] = useState(false);

  const { data: fetchedPatient } = useQuery({
    queryKey: ["patient", patientId],
    queryFn: () => api.get(`/patients/${patientId}`).then((r) => r.data),
    enabled: !patientName && !!patientId,
  });

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const nameToSet = patientName || (fetchedPatient ? `${fetchedPatient.firstName} ${fetchedPatient.lastName}` : "");
    if (nameToSet && !form.patientName) {
      setForm((f) => ({ ...f, patientName: nameToSet }));
    }
  }, [patientName, fetchedPatient]);

  const mutation = useMutation({
    mutationFn: () =>
      consentApi.create({
        patientId,
        admissionId,
        encounterId,
        ...form,
        captureMethod: captureMode,
        signatureImage: captureMode === "DIGITAL_SIGNATURE" ? signatureImage || undefined : undefined,
        thumbprintImage: captureMode === "BIOMETRIC_THUMB" ? thumbprintImage || undefined : undefined,
        witnessSignatureImage: captureMode === "DIGITAL_SIGNATURE" ? witnessSignatureImage || undefined : undefined,
        consentDate: new Date(form.consentDate).toISOString(),
      }),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ["consents", patientId] });
      qc.invalidateQueries({ queryKey: ["consents-admission", admissionId] });
      toast.success("Consent saved successfully!");
      setSavedConsent(data);
      if (captureMode === "BIOMETRIC_THUMB" && demoImage && data?.id) saveDemoThumbprint(data.id, demoImage);
      if (onSaved) onSaved(data);
      if (printAfterSave) {
        // open print dialog
        setTimeout(() => {
          window.open(`/consent/print/${data.id}`, "_blank");
        }, 300);
      }
      onClose();
    },
    onError: (e: any) => {
      toast.error(e.response?.data?.error || "Failed to save consent");
    },
  });

  const field = (label: string, key: keyof typeof form, type = "text", required = false) => (
    <div style={{ marginBottom: 14 }}>
      <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, marginBottom: 4, color: "#555" }}>
        {label}{required && <span style={{ color: "#ef4444" }}> *</span>}
      </label>
      {type === "textarea" ? (
        <textarea
          value={form[key] as string}
          onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
          rows={3}
          style={{ width: "100%", padding: "8px 12px", border: "1px solid #ddd", borderRadius: 6, resize: "vertical", fontSize: "0.9rem" }}
          required={required}
        />
      ) : (
        <input
          type={type}
          value={form[key] as string}
          onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
          style={{ width: "100%", padding: "8px 12px", border: "1px solid #ddd", borderRadius: 6, fontSize: "0.9rem" }}
          required={required}
        />
      )}
    </div>
  );

  const isValid =
    form.procedureName.trim() &&
    form.procedureDetails.trim() &&
    form.risksAndComplications.trim() &&
    form.patientName.trim() &&
    (captureMode === "UNSIGNED" ||
      (captureMode === "DIGITAL_SIGNATURE" && signatureImage && (!form.witnessName.trim() || witnessSignatureImage)) ||
      (captureMode === "BIOMETRIC_THUMB" && permission && form.consentGiven && form.witnessName.trim() && thumbprintImage));

  const modalContent = (
    <div className="modal-backdrop">
      <div
        style={{
          background: "#fff",
          borderRadius: 12,
          width: "100%",
          maxWidth: 720,
          boxShadow: "0 24px 80px rgba(0,0,0,0.2)",
          color: "#111",
          overflow: "hidden",
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: "20px 28px",
            background: "linear-gradient(135deg, #1e3a5f, #2563eb)",
            color: "#fff",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: "1.2rem", fontWeight: 700 }}>📋 Procedure Consent Form</h2>
            <p style={{ margin: "4px 0 0", fontSize: "0.85rem", opacity: 0.8 }}>Patient: {patientName}</p>
          </div>
          <button
            onClick={onClose}
            style={{ background: "none", border: "none", color: "#fff", fontSize: "1.5rem", cursor: "pointer", lineHeight: 1 }}
          >
            ×
          </button>
        </div>

        <div style={{ padding: "24px 28px" }}>
          {/* Procedure Info */}
          <div style={{ marginBottom: 20 }}>
            <h3 style={{ margin: "0 0 12px", fontSize: "0.95rem", fontWeight: 700, color: "#1e3a5f", borderBottom: "2px solid #e5e7eb", paddingBottom: 6 }}>
              🏥 Procedure Information
            </h3>
            {field("Procedure Name", "procedureName", "text", true)}
            {field("Procedure Details & Description", "procedureDetails", "textarea", true)}
            {field("Risks & Complications Disclosed", "risksAndComplications", "textarea", true)}
            {field("Alternative Treatments Discussed", "alternatives", "textarea")}

            <div style={{ marginBottom: 14 }}>
              <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, marginBottom: 8, color: "#555" }}>
                Anaesthesia Type(s)
              </label>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                {["General Anaesthesia", "Regional (Spinal/Epidural)", "Local Anaesthesia", "Sedation / MAC", "None"].map((type) => (
                  <label key={type} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.85rem", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={form.anaesthesiaTypes.includes(type)}
                      onChange={(e) => {
                        setForm((f) => {
                          if (e.target.checked) return { ...f, anaesthesiaTypes: [...f.anaesthesiaTypes, type] };
                          return { ...f, anaesthesiaTypes: f.anaesthesiaTypes.filter((t) => t !== type) };
                        });
                      }}
                      style={{ cursor: "pointer" }}
                    />
                    {type}
                  </label>
                ))}
              </div>
            </div>
          </div>

          {/* Patient Info */}
          <div style={{ marginBottom: 20 }}>
            <h3 style={{ margin: "0 0 12px", fontSize: "0.95rem", fontWeight: 700, color: "#1e3a5f", borderBottom: "2px solid #e5e7eb", paddingBottom: 6 }}>
              👤 Consenting Party
            </h3>
            <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0 16px" }}>
              {field("Name of Patient / Consenting Relative", "patientName", "text", true)}
              <div style={{ marginBottom: 14 }}>
                <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, marginBottom: 4, color: "#555" }}>Relationship to Patient</label>
                <SearchableSelect
                  value={form.relationship}
                  onChange={(e) => setForm((f) => ({ ...f, relationship: e.target.value }))}
                  style={{ width: "100%", padding: "8px 12px", border: "1px solid #ddd", borderRadius: 6, fontSize: "0.9rem" }}
                >
                  {["Self", "Spouse", "Parent", "Child", "Sibling", "Guardian", "Other"].map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </SearchableSelect>
              </div>
            </div>
            {field("Witness Name (Optional)", "witnessName")}
            <div style={{ marginBottom: 14 }}>
              <label style={{ display: "block", fontSize: "0.82rem", fontWeight: 600, marginBottom: 4, color: "#555" }}>Consent Date</label>
              <input
                type="date"
                value={form.consentDate}
                onChange={(e) => setForm((f) => ({ ...f, consentDate: e.target.value }))}
                style={{ padding: "8px 12px", border: "1px solid #ddd", borderRadius: 6, fontSize: "0.9rem" }}
              />
            </div>
            <div style={{ marginBottom: 14, display: "flex", alignItems: "center", gap: 10 }}>
              <input
                id="consentGiven"
                type="checkbox"
                checked={form.consentGiven}
                onChange={(e) => setForm((f) => ({ ...f, consentGiven: e.target.checked }))}
                style={{ width: 18, height: 18, cursor: "pointer" }}
              />
              <label htmlFor="consentGiven" style={{ fontSize: "0.9rem", fontWeight: 600, cursor: "pointer", color: form.consentGiven ? "#16a34a" : "#555" }}>
                ✅ I confirm that consent has been given by the patient / relative
              </label>
            </div>
          </div>

          {/* Capture Mode */}
          <div style={{ marginBottom: 20 }}>
            <h3 style={{ margin: "0 0 12px", fontSize: "0.95rem", fontWeight: 700, color: "#1e3a5f", borderBottom: "2px solid #e5e7eb", paddingBottom: 6 }}>
              ✍️ Signature / Biometric Capture
            </h3>

            {/* Mode tabs */}
            <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
              {(["DIGITAL_SIGNATURE", "BIOMETRIC_THUMB", "UNSIGNED"] as CaptureMode[]).map((mode) => {
                const labels: Record<CaptureMode, string> = {
                  DIGITAL_SIGNATURE: "✍️ Digital Signature",
                  BIOMETRIC_THUMB: "👍 Biometric Thumbprint",
                  UNSIGNED: "📄 Physical (Unsigned)",
                };
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      setCaptureMode(mode);
                      setSignatureImage(null);
                      setThumbprintImage(null);
                      setWitnessSignatureImage(null);
                    }}
                    style={{
                      padding: "8px 14px",
                      borderRadius: 6,
                      border: captureMode === mode ? "2px solid #2563eb" : "1px solid #ddd",
                      background: captureMode === mode ? "#eff6ff" : "#fff",
                      color: captureMode === mode ? "#2563eb" : "#555",
                      fontWeight: captureMode === mode ? 700 : 400,
                      cursor: "pointer",
                      fontSize: "0.82rem",
                    }}
                  >
                    {labels[mode]}
                  </button>
                );
              })}
            </div>

            {/* Capture area */}
            <Suspense fallback={<div style={{ padding: 20, color: "#888" }}>Loading...</div>}>
              {captureMode === "DIGITAL_SIGNATURE" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                  <div>
                    <div style={{ fontSize: "0.85rem", fontWeight: 600, marginBottom: 8, color: "#1e3a5f" }}>Patient / Relative Signature</div>
                    <SignaturePadComponent
                      onCapture={(data) => setSignatureImage(data)}
                      height={140}
                    />
                    {signatureImage && (
                      <div style={{ marginTop: 8, padding: "6px 10px", background: "#f0fdf4", border: "1px solid #86efac", borderRadius: 6, fontSize: "0.82rem", color: "#16a34a" }}>
                        ✅ Patient Signature captured
                      </div>
                    )}
                  </div>
                  {form.witnessName.trim() && (
                    <div style={{ borderTop: "1px dashed #ccc", paddingTop: 16 }}>
                      <div style={{ fontSize: "0.85rem", fontWeight: 600, marginBottom: 8, color: "#1e3a5f" }}>Witness Signature ({form.witnessName})</div>
                      <SignaturePadComponent
                        onCapture={(data) => setWitnessSignatureImage(data)}
                        height={140}
                      />
                      {witnessSignatureImage && (
                        <div style={{ marginTop: 8, padding: "6px 10px", background: "#f0fdf4", border: "1px solid #86efac", borderRadius: 6, fontSize: "0.82rem", color: "#16a34a" }}>
                          ✅ Witness Signature captured
                        </div>
                      )}
                    </div>
                  )}
                  <div style={{ fontSize: "0.85rem", color: "#1e3a5f", background: "#eff6ff", padding: "10px", borderRadius: 6, border: "1px solid #bfdbfe" }}>
                    ℹ️ <strong>Doctor's Signature:</strong> As the logged-in provider creating this record, your digital stamp will automatically be applied to the consent document.
                  </div>
                </div>
              )}

              {captureMode === "BIOMETRIC_THUMB" && (
                <div key={revision}>
                  {!readiness.data ? <p>{readiness.isLoading?"Checking encryption…":"Fingerprint capture unavailable. Use paper consent."}</p> : !form.consentGiven || !form.witnessName.trim() ? <p>Confirm consent and enter the witness name first.</p> : <>
                    <label><input type="checkbox" checked={permission} onChange={e=>{permit(e.target.checked);setThumbprintImage(null)}} /> Demo only. I agree to test locally. Only a test marker will be saved.</label>
                    {permission && <>
                      <Suspense fallback={<p>Loading reader…</p>}><BiometricCapture onCapture={image=>{setDemoImage(image);setThumbprintImage(image?"DEMO_ONLY":null)}}/></Suspense>
                      <button type="button" className="btn btn-secondary" onClick={()=>{setDemoImage(null);setThumbprintImage("DEMO_ONLY")}}>Simulate scan without reader</button>
                      {thumbprintImage && <p>Demo marker ready. No fingerprint will be sent.{demoImage ? " The scan stays in this browser tab only, so you can see it on the printout." : ""}</p>}
                    </>}
                  </>}
                </div>
              )}

              {captureMode === "UNSIGNED" && (
                <div style={{ padding: "16px", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 8, fontSize: "0.85rem", color: "#78350f" }}>
                  ⚠️ No digital capture — the patient/relative has signed the <strong>physical printed form</strong>. This record will be marked as <strong>Physical Signature Only</strong>.
                </div>
              )}
            </Suspense>
          </div>

          {/* Action buttons */}
          <div style={{ display: "flex", gap: 10, paddingTop: 16, borderTop: "1px solid #e5e7eb" }}>
            <button
              type="button"
              onClick={onClose}
              style={{ flex: 1, padding: "10px 0", borderRadius: 8, border: "1px solid #ddd", background: "#fff", cursor: "pointer", fontSize: "0.9rem" }}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!isValid || mutation.isPending}
              onClick={() => { setPrintAfterSave(false); mutation.mutate(); }}
              style={{
                flex: 2,
                padding: "10px 0",
                borderRadius: 8,
                border: "none",
                background: isValid ? "#2563eb" : "#93c5fd",
                color: "#fff",
                fontWeight: 700,
                cursor: isValid ? "pointer" : "not-allowed",
                fontSize: "0.9rem",
              }}
            >
              {mutation.isPending ? "Saving..." : "💾 Save Consent"}
            </button>
            <button
              type="button"
              disabled={!isValid || mutation.isPending}
              onClick={() => { setPrintAfterSave(true); mutation.mutate(); }}
              style={{
                flex: 2,
                padding: "10px 0",
                borderRadius: 8,
                border: "none",
                background: isValid ? "#16a34a" : "#86efac",
                color: "#fff",
                fontWeight: 700,
                cursor: isValid ? "pointer" : "not-allowed",
                fontSize: "0.9rem",
              }}
            >
              {mutation.isPending ? "Saving..." : "🖨️ Save & Print"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  if (!mounted) return null;
  return createPortal(modalContent, document.body);
}
