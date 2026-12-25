"use client";
import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useGoBack } from "@/hooks/useGoBack";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { ArrowLeft, Check, X, Mail, MessageSquare } from "lucide-react";
import toast from "react-hot-toast";
import { hospitalName } from "@/lib/hospital";

interface InvoiceLine {
  service?: {category:string} | null;
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  approvalStatus: string;
  authCode?: string;
  authorizedDays?: number;
  hmoAuthorization?: {
    status: string;
    rawMessage?: string;
  };
}

interface HmoEmailLog {
  id: string;
  type: "SENT" | "RECEIVED";
  subject: string;
  body: string;
  createdAt: string;
}

interface Invoice {
  id: string;
  invoiceNo: string;
  status: string;
  totalAmount: number;
  paymentType: string;
  patient: {
    id: string;
    firstName: string;
    lastName: string;
    hospitalNumber: string;
    insurancePolicyNo?: string;
    hmoCompany?: { id: string; name: string };
  };
  encounter?: {
    isObstetric?: boolean;
    lmp?: string;
    edd?: string;
    differentialDiagnoses?: string[];
  };
  lines: InvoiceLine[];
}

export default function HmoInvoicePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const goBack = useGoBack();
  const qc = useQueryClient();

  const { data: inv } = useQuery<Invoice>({
    queryKey: ["hmo-invoice", id],
    queryFn: () => api.get(`/billing/invoices/${id}`).then((r) => r.data),
  });

  const [linking,setLinking]=useState(false);
  const {data:link, isError:matchError}=useQuery({
    queryKey:["delivery-link",id],
    enabled:!!inv && !inv.encounter && inv.status==="DRAFT" && inv.lines.some(l=>l.service?.category==="LABOUR"),
    queryFn:()=>api.get(`/hmo/invoices/${id}/delivery-link`).then(r=>r.data.match??null)
  });
  async function attachDelivery(){
    if(!link || linking)return;
    setLinking(true);
    try{
      await api.post(`/hmo/invoices/${id}/delivery-link`,{admissionId:link.admissionId});
      await qc.invalidateQueries({queryKey:["hmo-invoice",id]});
      toast.success("Delivery linked. Approval and payment are unchanged.");
    }catch{toast.error("Could not link delivery. Refresh and check the invoice.")}
    finally{setLinking(false)}
  }

  const { data: emailLogs = [] } = useQuery<HmoEmailLog[]>({
    queryKey: ["hmo-email-logs", id],
    queryFn: () => api.get(`/hmo/invoices/${id}/email-logs`).then((r) => r.data),
  });

  const [reviewState, setReviewState] = useState<Record<string, "APPROVED" | "REJECTED" | null>>({});
  const [authCodeState, setAuthCodeState] = useState<Record<string, string>>({});
  const [durationState, setDurationState] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);
  
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [emailText, setEmailText] = useState("");
  const [sendingEmail, setSendingEmail] = useState(false);
  const [sendingWhatsapp, setSendingWhatsapp] = useState(false);

  if (!inv) return <div style={{ padding: 40 }}>Loading...</div>;

  const fmt = (n: number) => `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;

  const toggleLine = (lineId: string, status: "APPROVED" | "REJECTED") => {
    setReviewState(prev => ({
      ...prev,
      [lineId]: prev[lineId] === status ? null : status
    }));
  };

  // Shared authorization-request details — policy number, when the request was raised,
  // the working diagnosis, and (for ANC/obstetric encounters) the LMP and EDD — used by both
  // the WhatsApp message and the email draft below.
  const buildAuthDetailsText = () => {
    const requestDate = new Date().toLocaleDateString("en-GB");
    const diagnosisText = inv.encounter?.differentialDiagnoses && inv.encounter.differentialDiagnoses.length > 0
      ? inv.encounter.differentialDiagnoses.join(", ")
      : "Not specified";
    const lines = [
      `Policy Number: ${inv.patient.insurancePolicyNo || "N/A"}`,
      `Date of Request: ${requestDate}`,
      `Diagnosis: ${diagnosisText}`,
    ];
    if (inv.encounter?.isObstetric) {
      if (inv.encounter?.lmp) {
        lines.push(`Last Menstrual Period (LMP): ${new Date(inv.encounter.lmp).toLocaleDateString("en-GB")}`);
      }
      if (inv.encounter?.edd) {
        lines.push(`Estimated Date of Delivery (EDD): ${new Date(inv.encounter.edd).toLocaleDateString("en-GB")}`);
      }
    }
    return lines.join("\n");
  };

  const handleSendWhatsapp = async () => {
    setSendingWhatsapp(true);
    try {
      const services = inv.lines.filter(l => l.approvalStatus === "PENDING").map(l => ({
        invoiceLineId: l.id,
        description: l.description
      }));
      if (services.length === 0) {
         toast.error("No pending services to authorize.");
         setSendingWhatsapp(false);
         return;
      }

      await api.post(`/hmo/request-authorization`, {
        patientId: inv.patient.id,
        hmoCompanyId: inv.patient.hmoCompany?.id,
        membershipNo: inv.patient.insurancePolicyNo || inv.patient.hospitalNumber,
        services,
        message: buildAuthDetailsText()
      });
      toast.success("WhatsApp Request Sent!");
    } catch (e: any) {
      toast.error("Failed to send WhatsApp request: " + (e.response?.data?.error || e.message));
    } finally {
      setSendingWhatsapp(false);
    }
  };

  const handleSubmitReview = async () => {
    const approvedLines = Object.keys(reviewState)
      .filter(k => reviewState[k] === "APPROVED")
      .map(id => ({
        id,
        authCode: authCodeState[id] || undefined,
        authorizedDays: durationState[id] || undefined
      }));
    const rejectedLineIds = Object.keys(reviewState).filter(k => reviewState[k] === "REJECTED");
    
    if (approvedLines.length === 0 && rejectedLineIds.length === 0) {
      toast.error("Please mark at least one line as Approved or Rejected.");
      return;
    }

    if (!confirm(`Are you sure? You are approving ${approvedLines.length} items and rejecting ${rejectedLineIds.length} items.`)) return;

    setSubmitting(true);
    try {
      await api.post(`/hmo/invoices/${id}/approve`, { approvedLines, rejectedLineIds });
      toast.success("Invoice review submitted successfully.");
      qc.invalidateQueries({ queryKey: ["hmo-invoices"] });
      qc.invalidateQueries({ queryKey: ["hmo-invoice", id] });
      router.push("/reception/hmo");
    } catch (e: any) {
      toast.error("Failed to submit review: " + (e.response?.data?.error || e.message));
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenEmailModal = () => {
    const linesText = inv.lines.filter(l => l.approvalStatus === "PENDING").map(l => `- ${l.description}: ${fmt(l.totalPrice)}`).join("\n");
    const total = inv.lines.filter(l => l.approvalStatus === "PENDING").reduce((acc, l) => acc + Number(l.totalPrice), 0);

    const draft = `Hello ${inv.patient.hmoCompany?.name || "HMO"},\n\nPlease authorize the following services for our patient:\nName: ${inv.patient.firstName} ${inv.patient.lastName}\nHospital No: ${inv.patient.hospitalNumber}\n${buildAuthDetailsText()}\n\nRequested Services:\n${linesText}\n\nTotal Estimated Cost: ${fmt(total)}\n\nPlease reply to this email to approve or reject the request.\n\nRegards,\n${hospitalName()}`;

    setEmailText(draft);
    setShowEmailModal(true);
  };

  const handleSendEmail = async () => {
    if (!emailText) return;
    setSendingEmail(true);
    try {
      await api.post(`/hmo/invoices/${id}/send-email`, { text: emailText });
      toast.success("Email sent successfully!");
      setShowEmailModal(false);
    } catch (e: any) {
      toast.error("Failed to send email: " + (e.response?.data?.error || e.message));
    } finally {
      setSendingEmail(false);
    }
  };

  return (
    <>
      <TopBar title="Review HMO Invoice" subtitle={`Invoice #${inv.invoiceNo} - ${inv.patient.firstName} ${inv.patient.lastName}`} />
      
      <div className="page-content" style={{ maxWidth: 1000, margin: "0 auto" }}>
        <button onClick={() => goBack("/reception/hmo")} className="btn btn-secondary btn-sm" style={{ marginBottom: 20 }}>
          <ArrowLeft size={16} /> Back to HMO Desk
        </button>

        <div className="glass animate-fade-up" style={{ padding: 32, display: "flex", flexDirection: "column", gap: 24 }}>
          
          <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid var(--border-color)", paddingBottom: 20 }}>
            <div>
              <div style={{ fontSize: "1.5rem", fontWeight: 700 }}>HMO Invoice Details</div>
              {inv.lines.some(l=>l.service?.category==="LABOUR") && (inv.encounter ?
                <p>Delivery invoice linked to encounter</p> : link ?
                <div style={{padding:12,marginBlock:10,border:"1px solid var(--border-color)",borderRadius:8}}>
                  <strong>Matching delivery · {new Date(link.deliveryTime).toLocaleString("en-GB")}</strong>
                  <p>{link.ward || "Ward pending"} {link.bed} · Verify this stay before linking. The charge and review status stay unchanged.</p>
                  <button type="button" disabled={linking} className="btn btn-secondary" onClick={attachDelivery}>Link existing delivery invoice to admission</button>
                </div> : matchError ? <p>Could not verify delivery linkage.</p> : link===null ? <p>No unique admission match. Review manually.</p> : null)}
              <div style={{ color: "var(--text-muted)" }}>Patient: {inv.patient.firstName} {inv.patient.lastName} ({inv.patient.hospitalNumber})</div>
              <div style={{ color: "var(--text-muted)", marginTop: 4 }}>HMO: <strong>{inv.patient.hmoCompany?.name || "N/A"}</strong></div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: "2rem", fontWeight: 800, color: "var(--teal-400)" }}>{fmt(inv.totalAmount)}</div>
              <span className="badge badge-amber">{inv.status}</span>
            </div>
          </div>

          <div style={{ display: "flex", gap: 12, justifyContent: "flex-end" }}>
             <button className="btn btn-secondary" onClick={handleSendWhatsapp} disabled={sendingWhatsapp}>
               <MessageSquare size={16} style={{ marginRight: 8 }}/> {sendingWhatsapp ? "Sending..." : "WhatsApp Auth Request"}
             </button>
             <button className="btn btn-secondary" onClick={handleOpenEmailModal}>
               <Mail size={16} style={{ marginRight: 8 }}/> Email Auth Request
             </button>
          </div>

          <div className="overflow-x-auto"><table className="emr-table">
            <thead>
              <tr>
                <th>Service / Item</th>
                <th>Quantity</th>
                <th>Total Price</th>
                <th>Current Status</th>
                <th style={{ textAlign: "right" }}>Review Decision</th>
              </tr>
            </thead>
            <tbody>
              {inv.lines.map((l) => (
                <tr key={l.id}>
                  <td style={{ fontWeight: 600 }}>
                    {l.description}
                    {l.hmoAuthorization?.rawMessage && (
                      <div style={{ marginTop: 8, padding: 8, backgroundColor: "var(--bg-secondary)", borderRadius: 6, fontSize: "0.85rem", fontWeight: 400, color: "var(--text-color)" }}>
                        <div style={{ color: "var(--teal-400)", fontWeight: 600, marginBottom: 4 }}>HMO Reply (WhatsApp):</div>
                        <div style={{ whiteSpace: "pre-wrap", fontStyle: "italic" }}>{l.hmoAuthorization.rawMessage}</div>
                      </div>
                    )}
                  </td>
                  <td>{l.quantity}</td>
                  <td style={{ fontWeight: 600 }}>{fmt(l.totalPrice)}</td>
                  <td>
                    <span className={`badge ${l.approvalStatus === "APPROVED" ? "badge-green" : l.approvalStatus === "REJECTED" ? "badge-red" : "badge-amber"}`}>
                      {l.approvalStatus}
                    </span>
                  </td>
                  <td style={{ textAlign: "right" }}>
                    {l.approvalStatus === "PENDING" ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-end" }}>
                        <div style={{ display: "flex", gap: 8 }}>
                          <button 
                            className={`btn ${reviewState[l.id] === "APPROVED" ? "btn-primary" : "btn-secondary"} btn-sm`}
                            onClick={() => toggleLine(l.id, "APPROVED")}
                          >
                            <Check size={14} /> {reviewState[l.id] === "APPROVED" ? "Approved" : "Approve"}
                          </button>
                          <button 
                            className={`btn ${reviewState[l.id] === "REJECTED" ? "btn-danger" : "btn-secondary"} btn-sm`}
                            onClick={() => toggleLine(l.id, "REJECTED")}
                          >
                            <X size={14} /> {reviewState[l.id] === "REJECTED" ? "Rejected" : "Reject"}
                          </button>
                        </div>
                        {reviewState[l.id] === "APPROVED" && (
                          <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                            <input 
                              type="text" 
                              className="form-control" 
                              placeholder="Auth Code (Optional)" 
                              style={{ width: 140, fontSize: "0.8rem", padding: "4px 8px" }}
                              value={authCodeState[l.id] || ""}
                              onChange={e => setAuthCodeState(prev => ({...prev, [l.id]: e.target.value}))}
                            />
                            {l.description.toLowerCase().includes("admission") && (
                              <input 
                                type="number" 
                                className="form-control" 
                                placeholder="Days (Opt)" 
                                style={{ width: 90, fontSize: "0.8rem", padding: "4px 8px" }}
                                value={durationState[l.id] || ""}
                                onChange={e => setDurationState(prev => ({...prev, [l.id]: parseInt(e.target.value) || 0}))}
                              />
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
                        <span style={{ color: "var(--text-muted)", fontSize: "0.85rem", fontStyle: "italic" }}>Reviewed</span>
                        {l.authCode && <span className="badge badge-teal">Code: {l.authCode}</span>}
                        {l.authorizedDays && <span className="badge badge-blue">{l.authorizedDays} Days</span>}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>

          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 20 }}>
            <button 
              className="btn btn-primary" 
              onClick={handleSubmitReview}
              disabled={submitting || Object.keys(reviewState).length === 0}
            >
              {submitting ? "Submitting..." : "Submit Invoice Review"}
            </button>
          </div>

        </div>

        {/* Communication History Section */}
        <div className="glass animate-fade-up" style={{ padding: 32, marginTop: 24 }}>
          <h3 style={{ fontSize: "1.2rem", fontWeight: 700, marginBottom: 16 }}>Communication History</h3>
          {emailLogs.length === 0 ? (
            <div style={{ color: "var(--text-muted)", fontStyle: "italic" }}>No communications yet.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {emailLogs.map((log) => (
                  <div 
                  key={log.id} 
                  style={{ 
                    padding: 16, 
                    borderRadius: 8, 
                    backgroundColor: log.type === "SENT" ? "rgba(59, 130, 246, 0.08)" : "rgba(245, 158, 11, 0.08)",
                    border: `1px solid ${log.type === "SENT" ? "rgba(59, 130, 246, 0.3)" : "rgba(245, 158, 11, 0.3)"}`,
                    borderLeft: `4px solid ${log.type === "SENT" ? "var(--blue-400)" : "var(--amber-400)"}`
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                    <div style={{ fontWeight: 600, color: log.type === "SENT" ? "var(--blue-400)" : "var(--amber-400)" }}>
                      {log.type === "SENT" ? "You Sent (Authorization Request)" : "HMO Replied"}
                    </div>
                    <div style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
                      {new Date(log.createdAt).toLocaleString()}
                    </div>
                  </div>
                  <div style={{ fontSize: "0.9rem", fontWeight: 500, marginBottom: 8 }}>Subject: {log.subject}</div>
                  <pre style={{ 
                    margin: 0, 
                    whiteSpace: "pre-wrap", 
                    fontFamily: "inherit",
                    fontSize: "0.9rem",
                    color: "var(--text-color)"
                  }}>
                    {log.body}
                  </pre>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {showEmailModal && (
        <div className="modal-overlay">
          <div className="modal-content animate-fade-up" style={{ width: 600, padding: 32 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
              <h2 style={{ margin: 0, fontSize: "1.5rem", fontWeight: 700 }}>Send Email Request</h2>
              <button className="btn btn-secondary btn-sm" onClick={() => setShowEmailModal(false)}><X size={18} /></button>
            </div>
            
            <p style={{ color: "var(--text-muted)", marginBottom: 16 }}>Review and edit the email message before sending it to the HMO.</p>
            
            <textarea
              className="form-control"
              style={{ width: "100%", height: 300, fontFamily: "inherit" }}
              value={emailText}
              onChange={(e) => setEmailText(e.target.value)}
            />

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 24 }}>
              <button className="btn btn-secondary" onClick={() => setShowEmailModal(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={handleSendEmail} disabled={sendingEmail}>
                {sendingEmail ? "Sending..." : "Send Email"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
