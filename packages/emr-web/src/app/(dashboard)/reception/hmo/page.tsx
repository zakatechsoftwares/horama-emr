"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import Link from "next/link";
import { Eye } from "lucide-react";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import toast from "react-hot-toast";
import { SearchableSelect } from "@/components/SearchableSelect";
import { useSessionState } from "@/hooks/useSessionState";

interface Invoice {
  id: string;
  invoiceNo: string;
  status: string;
  totalAmount: number;
  netAmount: number;
  paidAmount: number;
  balanceDue: number;
  paymentType: string;
  createdAt: string;
  patient: { firstName: string; lastName: string; hospitalNumber: string; hmoCompany?: { name: string } };
  isClearedToQueue?: boolean;
  isClearedForInpatient?: boolean;
  lines?: any[];
}

interface InsuranceClaim {
  id: string;
  insurerName: string;
  authCode: string | null;
  claimAmount: number;
  status: string;
  createdAt: string;
  invoice: {
    invoiceNo: string;
    patient: {
      firstName: string;
      lastName: string;
      hospitalNumber: string;
      insurancePolicyNo: string | null;
    };
    lines?: { description: string; quantity: number }[];
  } | null;
}

interface HmoAdmission {
  id: string;
  patientName: string;
  hospitalNumber: string;
  hmoCompany?: string;
  admissionDate: string;
  wardName: string;
  bedName: string;
  authorizedDays: number;
  authCode?: string;
  expirationDate?: string;
}

export default function HmoDashboard() {
  const { data: invoices = [], refetch } = useQuery<Invoice[]>({
    queryKey: ["hmo-invoices"],
    queryFn: () => api.get("/hmo/invoices").then((r) => r.data),
    refetchInterval: 20_000,
  });

  const { data: admissions = [], refetch: refetchAdmissions } = useQuery<HmoAdmission[]>({
    queryKey: ["hmo-admissions"],
    queryFn: () => api.get("/hmo/admissions").then((r) => r.data),
    refetchInterval: 30_000,
  });

  const { data: claimsData, refetch: refetchClaims } = useQuery({
    queryKey: ["hmo-claims"],
    queryFn: () => api.get("/hmo/claims").then((r) => r.data),
    refetchInterval: 30_000,
  });
  const claims: InsuranceClaim[] = claimsData?.claims || [];

  useWebSocket({ [NotificationType.INVOICE_GENERATED]: () => refetch() });

  const statusColor: Record<string, string> = { ISSUED: "badge-amber", PARTIAL: "badge-teal", PAID: "badge-green", WAIVED: "badge-slate" };
  const claimStatusColor: Record<string, string> = { DRAFT: "badge-slate", SUBMITTED: "badge-amber", ACKNOWLEDGED: "badge-teal", APPROVED: "badge-green", PAID: "badge-green", REJECTED: "badge-red" };

  const fmt = (n: number) => `₦${Number(n).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

  const [activeTab, setActiveTab] = useSessionState<"PENDING" | "CLEARED" | "ADMISSIONS" | "CLAIMS">("activeTab", "PENDING");
  const [searchQuery, setSearchQuery] = useSessionState("searchQuery", "");
  const [monthFilter, setMonthFilter] = useSessionState("monthFilter", "");
  const [companyFilter, setCompanyFilter] = useSessionState("companyFilter", "ALL");
  
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [selectedAdmission, setSelectedAdmission] = useState<HmoAdmission | null>(null);
  const [emailText, setEmailText] = useState("");
  const [sendingEmail, setSendingEmail] = useState(false);

  const distinctCompanies = Array.from(new Set(invoices.map(i => i.patient.hmoCompany?.name).filter(Boolean)));

  const filteredInvoices = invoices.filter((inv) => {
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const name = `${inv.patient.firstName} ${inv.patient.lastName}`.toLowerCase();
      if (!name.includes(q) &&
          !inv.patient.hospitalNumber.toLowerCase().includes(q) &&
          !inv.invoiceNo.toLowerCase().includes(q)) {
        return false;
      }
    }
    if (companyFilter !== "ALL" && inv.patient.hmoCompany?.name !== companyFilter) {
      return false;
    }
    if (monthFilter) {
      const invMonth = new Date(inv.createdAt).toISOString().slice(0, 7);
      if (invMonth !== monthFilter) return false;
    }
    return true;
  });

  const pendingInvoices = filteredInvoices.filter(inv => inv.lines && inv.lines.length > 0 && inv.lines.some((l: any) => l.approvalStatus === "PENDING"));
  const clearedInvoices = filteredInvoices.filter(inv => !inv.lines || inv.lines.length === 0 || !inv.lines.some((l: any) => l.approvalStatus === "PENDING"));
  
  const displayedInvoices = activeTab === "PENDING" ? pendingInvoices : clearedInvoices;

  const handleOpenExtensionModal = (adm: HmoAdmission) => {
    setSelectedAdmission(adm);
    const draft = `Hello ${adm.hmoCompany || "HMO"},\n\nPlease authorize an extension of admission for our patient:\nName: ${adm.patientName}\nHospital No: ${adm.hospitalNumber}\n\nCurrent Admission Date: ${new Date(adm.admissionDate).toLocaleDateString("en-GB")}\n\nWe are requesting an extension of ___ days because: \n\nPlease reply to this email to approve or reject the request and provide the new authorization code.\n\nRegards,\nHorama Specialist Hospital`;
    setEmailText(draft);
    setShowEmailModal(true);
  };

  const handleSendExtensionRequest = async () => {
    if (!selectedAdmission || !emailText) return;
    setSendingEmail(true);
    try {
      await api.post(`/hmo/admissions/${selectedAdmission.id}/request-extension`, { text: emailText });
      toast.success("Extension request sent successfully!");
      setShowEmailModal(false);
    } catch (e: any) {
      toast.error("Failed to send extension request: " + (e.response?.data?.error || e.message));
    } finally {
      setSendingEmail(false);
    }
  };

  return (
    <>
      <TopBar title="HMO Desk" subtitle="Insurance authorization & claims management" />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">

        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 12, marginBottom: 12 }}>
          {[
            { label: "Pending Auth Invoices", value: pendingInvoices.length, icon: "📋", color: "var(--amber-400)" },
            { label: "Total Pending Value", value: fmt(pendingInvoices.reduce((s, i) => s + Number(i.balanceDue), 0)), icon: "💰", color: "var(--red-400)" },
          ].map((s) => (
            <div key={s.label} className="glass stat-card animate-fade-up">
              <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 6 }}>
                <span style={{ fontSize: "1.1rem" }}>{s.icon}</span>
                <span style={{ fontSize: typeof s.value === "string" ? "1.05rem" : "1.5rem", fontWeight: 800, color: s.color }}>{s.value}</span>
              </div>
              <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", fontWeight: 600, textTransform: "uppercase" }}>{s.label}</div>
            </div>
          ))}
          <div className="glass animate-fade-up" style={{ padding: 14, display: "flex", flexDirection: "column", justifyContent: "center", gap: 8 }}>
            <Link href="/reception/hmo/claims" className="btn btn-secondary" style={{ width: "100%", justifyContent: "center" }}>📄 HMO Monthly Claims</Link>
          </div>
        </div>
        </div>

        <div className="glass animate-fade-up">
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", gap: 24, borderBottom: "2px solid transparent" }}>
              <div
                onClick={() => setActiveTab("PENDING")}
                style={{ cursor: "pointer", paddingBottom: 8, borderBottom: activeTab === "PENDING" ? "2px solid var(--teal-400)" : "2px solid transparent", color: activeTab === "PENDING" ? "var(--text-primary)" : "var(--text-muted)", fontWeight: activeTab === "PENDING" ? 700 : 500 }}
              >
                Requires Authorization <span className="badge badge-amber" style={{ marginLeft: 8 }}>{pendingInvoices.length}</span>
              </div>
              <div 
                onClick={() => setActiveTab("CLEARED")}
                style={{ cursor: "pointer", paddingBottom: 8, borderBottom: activeTab === "CLEARED" ? "2px solid var(--teal-400)" : "2px solid transparent", color: activeTab === "CLEARED" ? "var(--text-primary)" : "var(--text-muted)", fontWeight: activeTab === "CLEARED" ? 700 : 500 }}
              >
                Cleared (Authorized) <span className="badge badge-slate" style={{ marginLeft: 8 }}>{clearedInvoices.length}</span>
              </div>
              <div 
                onClick={() => setActiveTab("ADMISSIONS")}
                style={{ cursor: "pointer", paddingBottom: 8, borderBottom: activeTab === "ADMISSIONS" ? "2px solid var(--teal-400)" : "2px solid transparent", color: activeTab === "ADMISSIONS" ? "var(--text-primary)" : "var(--text-muted)", fontWeight: activeTab === "ADMISSIONS" ? 700 : 500 }}
              >
                Admitted HMO Patients <span className="badge badge-blue" style={{ marginLeft: 8 }}>{admissions.length}</span>
              </div>
              <div
                onClick={() => setActiveTab("CLAIMS")}
                style={{ cursor: "pointer", paddingBottom: 8, borderBottom: activeTab === "CLAIMS" ? "2px solid var(--teal-400)" : "2px solid transparent", color: activeTab === "CLAIMS" ? "var(--text-primary)" : "var(--text-muted)", fontWeight: activeTab === "CLAIMS" ? 700 : 500 }}
              >
                Claims Register <span className="badge badge-slate" style={{ marginLeft: 8 }}>{claims.length}</span>
              </div>
            </div>
            <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
              <button className="btn btn-secondary btn-sm" onClick={() => { refetch(); refetchAdmissions(); refetchClaims(); }}>↻ Refresh</button>
            </div>
          </div>
        </div>

        <div className="table-scroll-container animate-fade-up">
          <div className="sticky-toolbar-inner" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", padding: "16px 24px", borderBottom: "1px solid var(--border-color)" }}>
            <input 
              type="text" 
              className="form-control" 
              placeholder="Search patient or invoice no..." 
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              style={{ width: 250 }}
            />
            <SearchableSelect className="form-control" value={companyFilter} onChange={e => setCompanyFilter(e.target.value)} style={{ width: 220 }}>
              <option value="ALL">All HMO Companies</option>
              {distinctCompanies.map(c => typeof c === 'string' ? <option key={c} value={c}>{c}</option> : null)}
            </SearchableSelect>
            <input 
              type="month" 
              className="form-control" 
              value={monthFilter}
              onChange={e => setMonthFilter(e.target.value)}
              style={{ width: 180 }}
            />
            {monthFilter && (
              <button className="btn btn-secondary btn-sm" onClick={() => setMonthFilter("")}>Clear Month</button>
            )}
          </div>
            {activeTab === "ADMISSIONS" ? (
              <table className="emr-table">
                <thead>
                  <tr><th>Patient</th><th>HMO Company</th><th>Admission Date</th><th>Location</th><th>Auth Days</th><th>Status</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  {admissions.length === 0 && (
                    <tr><td colSpan={7} style={{ textAlign: "center", padding: 32, color: "var(--text-muted)" }}>No admitted HMO patients found</td></tr>
                  )}
                  {admissions.map((adm) => {
                    let isExpiringSoon = false;
                    let isExpired = false;
                    if (adm.expirationDate) {
                      const expDate = new Date(adm.expirationDate);
                      const now = new Date();
                      const hoursLeft = (expDate.getTime() - now.getTime()) / (1000 * 60 * 60);
                      if (hoursLeft <= 0) isExpired = true;
                      else if (hoursLeft <= 24) isExpiringSoon = true;
                    }
                    
                    return (
                      <tr key={adm.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{adm.patientName}</div>
                          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{adm.hospitalNumber}</div>
                        </td>
                        <td>{adm.hmoCompany || "—"}</td>
                        <td>{new Date(adm.admissionDate).toLocaleDateString("en-GB")}</td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{adm.wardName}</div>
                          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>Bed {adm.bedName}</div>
                        </td>
                        <td>
                          {adm.authorizedDays > 0 ? (
                            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                              <span className="badge badge-teal">{adm.authorizedDays} Days</span>
                              {adm.authCode && <span style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontFamily: "monospace" }}>{adm.authCode}</span>}
                            </div>
                          ) : (
                            <span className="badge badge-slate">Not Specified</span>
                          )}
                        </td>
                        <td>
                          {isExpired ? (
                            <span className="badge badge-red">🚨 Expired</span>
                          ) : isExpiringSoon ? (
                            <span className="badge badge-amber">⚠️ Expiring Soon</span>
                          ) : adm.authorizedDays > 0 ? (
                            <span className="badge badge-green">Valid</span>
                          ) : (
                            <span className="badge badge-slate">—</span>
                          )}
                        </td>
                        <td>
                          <button className="btn btn-primary btn-sm" onClick={() => handleOpenExtensionModal(adm)}>
                            Extend Admission
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : activeTab === "CLAIMS" ? (
              <table className="emr-table">
                <thead>
                  <tr><th>Date</th><th>Invoice No.</th><th>Patient</th><th>Insurer</th><th>Auth Code</th><th>Amount</th><th>Status</th><th style={{ textAlign: "right" }}>Actions</th></tr>
                </thead>
                <tbody>
                  {claims.length === 0 && (
                    <tr><td colSpan={8} style={{ textAlign: "center", padding: 32, color: "var(--text-muted)" }}>No claims found for this period.</td></tr>
                  )}
                  {claims.filter((c) => c.invoice).map((claim) => (
                    <tr key={claim.id}>
                      <td style={{ color: "var(--text-muted)", whiteSpace: "nowrap" }}>{new Date(claim.createdAt).toLocaleDateString()}</td>
                      <td style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{claim.invoice!.invoiceNo}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{claim.invoice!.patient.firstName} {claim.invoice!.patient.lastName}</div>
                        <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                          {claim.invoice!.patient.hospitalNumber} | Policy: {claim.invoice!.patient.insurancePolicyNo || "—"}
                        </div>
                      </td>
                      <td style={{ fontWeight: 600 }}>{claim.insurerName}</td>
                      <td style={{ color: "var(--text-muted)" }}>{claim.authCode || "—"}</td>
                      <td style={{ fontWeight: 700 }}>{fmt(claim.claimAmount)}</td>
                      <td><span className={`badge ${claimStatusColor[claim.status] || "badge-slate"}`}>{claim.status}</span></td>
                      <td style={{ textAlign: "right" }}>
                        <button
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            const detail = {
                              patientName: `${claim.invoice!.patient.firstName} ${claim.invoice!.patient.lastName}`,
                              policyNo: claim.invoice!.patient.insurancePolicyNo || claim.invoice!.patient.hospitalNumber,
                              authCode: claim.authCode,
                              claimAmount: claim.claimAmount,
                              lines: claim.invoice!.lines || [],
                            };
                            window.dispatchEvent(new CustomEvent("EMR_CLAIM_SELECTED", { detail }));
                            toast.success(`Claim details for ${detail.patientName} sent to HMO Extension!`);
                          }}
                        >
                          Send to HMO Extension
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="emr-table">
                <thead>
                  <tr><th>Date Raised</th><th>Invoice No.</th><th>Patient</th><th>HMO Company</th><th>Total</th><th>Status</th><th>Actions</th></tr>
                </thead>
                <tbody>
                  {displayedInvoices.length === 0 && (
                    <tr><td colSpan={7} style={{ textAlign: "center", padding: 32, color: "var(--text-muted)" }}>No invoices found</td></tr>
                  )}
                  {displayedInvoices.map((inv) => (
                    <tr key={inv.id}>
                      <td>{new Date(inv.createdAt).toLocaleString("en-GB")}</td>
                      <td style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{inv.invoiceNo}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{inv.patient.firstName} {inv.patient.lastName}</div>
                        <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{inv.patient.hospitalNumber}</div>
                      </td>
                      <td>{inv.patient.hmoCompany?.name || "—"}</td>
                      <td style={{ fontWeight: 700 }}>{fmt(inv.totalAmount)}</td>
                      <td>
                        <span className={`badge ${statusColor[inv.status] || "badge-slate"}`}>{inv.status}</span>
                      </td>
                      <td>
                        <Link href={`/reception/hmo/invoices/${inv.id}`} className="btn btn-secondary btn-sm" style={{ display: "inline-flex", gap: 6 }}>
                          <Eye size={16} /> Review
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
        </div>
      </div>

      {showEmailModal && selectedAdmission && (
        <div className="modal-overlay">
          <div className="modal-content animate-zoom-in" style={{ maxWidth: 600 }}>
            <h3 style={{ fontSize: "1.25rem", fontWeight: 700, marginBottom: 16 }}>Request Admission Extension</h3>
            <div style={{ marginBottom: 16 }}>
              <label style={{ display: "block", marginBottom: 8, fontWeight: 600, fontSize: "0.9rem" }}>Email Draft</label>
              <textarea 
                className="form-control" 
                rows={12} 
                value={emailText} 
                onChange={e => setEmailText(e.target.value)}
                style={{ fontFamily: "inherit" }}
              />
            </div>
            <div style={{ display: "flex", gap: 12, justifyContent: "flex-end" }}>
              <button className="btn btn-secondary" onClick={() => setShowEmailModal(false)} disabled={sendingEmail}>Cancel</button>
              <button className="btn btn-primary" onClick={handleSendExtensionRequest} disabled={sendingEmail}>
                {sendingEmail ? "Sending..." : "Send Request"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
