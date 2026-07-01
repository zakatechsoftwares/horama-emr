"use client";
import { useState } from "react";
import { useParams } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { Tab1Booking } from "./components/Tab1Booking";
import { Tab2Assessment } from "./components/Tab2Assessment";
import { Tab3Visits } from "./components/Tab3Visits";
import { Tab4Pelvic } from "./components/Tab4Pelvic";

export default function MaternityPatientBinder() {
  const { patientId } = useParams();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState(1);

  // 1. Fetch Patient
  const { data: patient, isLoading: loadingPatient } = useQuery({
    queryKey: ["patient", patientId],
    queryFn: () => api.get(`/patients/${patientId}`).then((r) => r.data),
  });

  // 2. Fetch Active Booking
  const { data: bookings = [], isLoading: loadingBooking } = useQuery({
    queryKey: ["anc-bookings", patientId],
    queryFn: () => api.get(`/maternity/bookings/patient/${patientId}`).then((r) => r.data),
  });

  const activeBookingMeta = bookings.find((b: any) => b.status === "ACTIVE") || bookings[0];

  // 3. If active booking, fetch full booking details
  const { data: bookingDetails } = useQuery({
    queryKey: ["anc-booking", activeBookingMeta?.id],
    queryFn: () => api.get(`/maternity/bookings/${activeBookingMeta.id}`).then((r) => r.data),
    enabled: !!activeBookingMeta?.id
  });

  const createBookingMutation = useMutation({
    mutationFn: (data: any) => api.post("/maternity/bookings", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["anc-bookings", patientId] });
    }
  });

  if (loadingPatient || loadingBooking) return <div style={{ padding: 40 }}>Loading...</div>;

  if (!patient) return <div style={{ padding: 40 }}>Patient not found.</div>;

  // Render "Create Booking" if none exists
  if (!activeBookingMeta) {
    return (
      <>
        <TopBar title={`ANC Booking: ${patient.firstName} ${patient.lastName}`} />
        <div className="page-content" style={{ display: "flex", justifyContent: "center", alignItems: "center", height: "60vh" }}>
          <div className="glass" style={{ padding: "40px", textAlign: "center", maxWidth: "500px" }}>
            <h2 style={{ marginBottom: "16px" }}>Not Enrolled in ANC</h2>
            <p style={{ color: "var(--text-muted)", marginBottom: "24px" }}>
              This patient does not have an active Antenatal Care booking.
            </p>
            <button 
              className="btn btn-primary" 
              onClick={() => createBookingMutation.mutate({ patientId })}
              disabled={createBookingMutation.isPending}
            >
              {createBookingMutation.isPending ? "Registering..." : "Start ANC Booking"}
            </button>
          </div>
        </div>
      </>
    );
  }

  // --- Determine High Risk Flags ---
  const flags = [];
  const pAss = bookingDetails?.primaryAssessment;
  if (pAss?.bp && parseInt(pAss.bp.split('/')[0]) >= 160) flags.push({ label: "High BP", color: "var(--red-400)", bg: "rgba(239,68,68,0.1)" });
  if (bookingDetails?.medicalHistory?.fhSickleCell) flags.push({ label: "Sickle Cell Risk", color: "var(--red-400)", bg: "rgba(239,68,68,0.1)" });
  if (pAss?.noOfFetuses > 1) flags.push({ label: "Multiple Gestation", color: "var(--amber-400)", bg: "rgba(245,158,11,0.1)" });
  const latestV = bookingDetails?.followupVisits?.slice(-1)[0];
  if (latestV?.bpMmhg && parseInt(latestV.bpMmhg.split('/')[0]) >= 160) flags.push({ label: "Severe Hypertension", color: "var(--red-400)", bg: "rgba(239,68,68,0.1)" });

  return (
    <>
      <TopBar title="ANC Patient Binder" />
      <div className="page-content">
        
        {/* PATIENT HEADER */}
        <div className="glass animate-fade-up" style={{ padding: "24px", marginBottom: "24px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <h2 style={{ fontSize: "1.5rem", fontWeight: 700, margin: 0 }}>
              {patient.firstName} {patient.lastName}
            </h2>
            <div style={{ color: "var(--text-muted)", marginTop: "4px" }}>
              {patient.hospitalNumber} | <strong>{activeBookingMeta.ancNumber}</strong>
            </div>
            
            {flags.length > 0 && (
              <div style={{ display: "flex", gap: "8px", marginTop: "12px" }}>
                {flags.map((f, i) => (
                  <span key={i} style={{ background: f.bg, color: f.color, padding: "4px 8px", borderRadius: 4, fontSize: "0.85rem", fontWeight: 600 }}>
                    {f.label}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: "1.8rem", fontWeight: 700, color: "var(--teal-400)" }}>
              {activeBookingMeta.egaAtBooking || "—"}
            </div>
            <div style={{ color: "var(--text-muted)" }}>
              EDD: {activeBookingMeta.edd ? new Date(activeBookingMeta.edd).toLocaleDateString() : "—"}
            </div>
          </div>
        </div>

        {/* TABS */}
        <div style={{ display: "flex", gap: "16px", marginBottom: "24px", borderBottom: "1px solid var(--border-color)" }}>
          {["1. Booking & History", "2. Primary Assessment", "3. Follow-up Visits", "4. Pelvic & Postnatal"].map((label, idx) => (
            <button
              key={idx}
              onClick={() => setActiveTab(idx + 1)}
              style={{
                background: "transparent",
                border: "none",
                padding: "12px 16px",
                color: activeTab === idx + 1 ? "var(--teal-400)" : "var(--text-muted)",
                fontWeight: activeTab === idx + 1 ? 600 : 400,
                borderBottom: activeTab === idx + 1 ? "2px solid var(--teal-400)" : "2px solid transparent",
                cursor: "pointer",
                transition: "all 0.2s"
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {/* TAB CONTENT */}
        {!bookingDetails ? (
          <div style={{ padding: 40, textAlign: "center" }}>Loading booking details...</div>
        ) : (
          <div className="animate-fade-up">
            {activeTab === 1 && <Tab1Booking booking={bookingDetails} patientId={patient.id} />}
            {activeTab === 2 && <Tab2Assessment booking={bookingDetails} patientId={patient.id} />}
            {activeTab === 3 && <Tab3Visits booking={bookingDetails} />}
            {activeTab === 4 && <Tab4Pelvic booking={bookingDetails} patientId={patient.id} />}
          </div>
        )}
      </div>
    </>
  );
}
