"use client";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import toast from "react-hot-toast";

interface HmoAuthorization {
  id: string;
  membershipNo: string;
  verificationCode: string | null;
  serviceId: string | null;
  authorizedAt: string | null;
  createdAt: string;
  patient: { firstName: string; lastName: string; hospitalNumber: string };
  hmoCompany: { name: string };
}

interface HmoCompany {
  id: string;
  name: string;
  whatsappNumber: string | null;
}

export default function HmoAuthPage() {
  const qc = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [patientId, setPatientId] = useState("");
  const [hmoCompanyId, setHmoCompanyId] = useState("");
  const [membershipNo, setMembershipNo] = useState("");
  const [serviceDescription, setServiceDescription] = useState("");
  const [sendingHmoAuth, setSendingHmoAuth] = useState(false);
  const [hmoAuthFailed, setHmoAuthFailed] = useState(false);

  const { data: authorizations = [], refetch } = useQuery<HmoAuthorization[]>({
    queryKey: ["hmo-authorizations"],
    queryFn: () => api.get("/hmo/authorizations").then((r) => r.data),
    refetchInterval: 15_000,
  });

  const { data: companies = [] } = useQuery<HmoCompany[]>({
    queryKey: ["hmo-companies"],
    queryFn: () => api.get("/hmo/companies").then((r) => r.data),
  });

  const handleRequestAuth = async () => {
    if (!patientId || !hmoCompanyId || !membershipNo || !serviceDescription) {
      toast("All fields are required");
      return;
    }
    setSendingHmoAuth(true);
    setHmoAuthFailed(false);
    try {
      await api.post("/hmo/request-authorization", {
        patientId,
        hmoCompanyId,
        membershipNo,
        services: [{ description: serviceDescription }],
      });
      toast("Authorization requested via WhatsApp!");
      qc.invalidateQueries({ queryKey: ["hmo-authorizations"] });
      setShowForm(false);
      setPatientId("");
      setMembershipNo("");
      setServiceDescription("");
    } catch (e: any) {
      toast.error("Failed to request auth: " + (e.response?.data?.error || e.message));
      setHmoAuthFailed(true);
    } finally {
      setSendingHmoAuth(false);
    }
  };

  const pending = authorizations.filter((a) => !a.verificationCode);
  const authorized = authorizations.filter((a) => a.verificationCode);

  return (
    <>
      <TopBar title="HMO Authorization Centre" subtitle="Manage insurance service authorizations via WhatsApp" />
      <div className="page-content">

        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 16, marginBottom: 24 }}>
          {[
            { label: "Total Requests", value: authorizations.length, icon: "📋", color: "var(--text-primary)" },
            { label: "Pending Auth", value: pending.length, icon: "⏳", color: "var(--amber-400)" },
            { label: "Authorized", value: authorized.length, icon: "✅", color: "var(--green-400)" },
          ].map((s) => (
            <div key={s.label} className="glass stat-card animate-fade-up">
              <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 8 }}>
                <span style={{ fontSize: "1.5rem" }}>{s.icon}</span>
                <span style={{ fontSize: "2rem", fontWeight: 800, color: s.color }}>{s.value}</span>
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontWeight: 600, textTransform: "uppercase" }}>{s.label}</div>
            </div>
          ))}
        </div>

        {showForm && (
          <div className="glass animate-fade-up" style={{ padding: 24, marginBottom: 20, borderLeft: "4px solid var(--violet-400)" }}>
            <div style={{ fontWeight: 700, marginBottom: 20 }}>📲 New Authorization Request</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
              <div>
                <label className="form-label">Patient ID (Hospital Number)</label>
                <input className="form-control" value={patientId} onChange={(e) => setPatientId(e.target.value)} placeholder="Patient ID or hospital no..." />
              </div>
              <div>
                <label className="form-label">HMO Company</label>
                <select className="form-control" value={hmoCompanyId} onChange={(e) => setHmoCompanyId(e.target.value)}>
                  <option value="">Select HMO...</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="form-label">Membership No.</label>
                <input className="form-control" value={membershipNo} onChange={(e) => setMembershipNo(e.target.value)} placeholder="HMO membership number..." />
              </div>
              <div>
                <label className="form-label">Service Description</label>
                <input className="form-control" value={serviceDescription} onChange={(e) => setServiceDescription(e.target.value)} placeholder="e.g. Malaria RDT, Chest X-Ray..." />
              </div>
            </div>
            <div style={{ display: "flex", gap: 12, marginTop: 16 }}>
              <button className="btn btn-primary" onClick={handleRequestAuth} disabled={sendingHmoAuth}>
                {sendingHmoAuth ? "Sending..." : hmoAuthFailed ? "Resend to WhatsApp" : "Send WhatsApp Request"}
              </button>
              <button className="btn btn-secondary" onClick={() => setShowForm(false)}>Cancel</button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
