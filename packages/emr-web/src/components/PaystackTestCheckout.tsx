"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

type Link = { reference: string; amount: string; status: string; url: string | null; createdAt: string; paidAt: string | null };

// Cashier: a Paystack TEST payment link for this bill's balance, with "Check payment" and "Cancel".
export function PaystackTestCheckout({ invoiceId }: { invoiceId: string }) {
  const qc = useQueryClient();
  const status = useQuery<{ connected: boolean }>({ queryKey: ["paystack-status"], queryFn: () => api.get("/paystack/status").then(r => r.data) });
  const links = useQuery<Link[]>({ queryKey: ["paystack-links", invoiceId], queryFn: () => api.get(`/paystack/invoices/${invoiceId}`).then(r => r.data), enabled: !!status.data?.connected, refetchInterval: 15000 });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  if (!status.data?.connected) return null;
  const open = links.data?.find(l => l.status === "PENDING");

  async function act(path: string, ok: (d: any) => string) {
    setBusy(true); setNote(null);
    try {
      const { data } = await api.post(path);
      setNote({ ok: data?.status !== "FAILED", text: ok(data) });
      await links.refetch();
      qc.invalidateQueries({ queryKey: ["invoice", invoiceId] });
    } catch (err: any) {
      const r = err?.response;
      setNote({ ok: false, text: r?.data?.error || (r ? `The server could not finish (error ${r.status}).` : "No answer from the server.") });
    } finally { setBusy(false); }
  }

  return <div className="glass animate-fade-up" style={{ padding: 20, borderLeft: "3px solid #0ba4db" }}>
    <div style={{ fontWeight: 700, marginBottom: 6 }}>Paystack TEST payment</div>
    <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: 12 }}>Test mode: pay with a Paystack test card. No real money moves.</div>
    {open ? <>
      <div style={{ fontSize: "0.85rem", marginBottom: 8 }}>Link open for ₦{Number(open.amount).toLocaleString()}:</div>
      <a href={open.url!} target="_blank" rel="noreferrer" className="btn btn-primary" style={{ width: "100%", justifyContent: "center", marginBottom: 8 }}>Open Paystack payment page</a>
      <button type="button" className="btn btn-secondary btn-sm" style={{ marginRight: 8 }} onClick={() => { void navigator.clipboard?.writeText(open.url!); setNote({ ok: true, text: "Link copied. You can send it to the patient." }); }}>Copy link</button>
      <button type="button" className="btn btn-secondary btn-sm" style={{ marginRight: 8 }} disabled={busy} onClick={() => act(`/paystack/links/${open.reference}/check`, d => d.message)}>Check payment</button>
      <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => act(`/paystack/links/${open.reference}/cancel`, d => d.message)}>Cancel link</button>
    </> : <button type="button" className="btn btn-primary" style={{ width: "100%", justifyContent: "center" }} disabled={busy}
        onClick={() => act(`/paystack/invoices/${invoiceId}/link`, () => "Payment link ready. Open it and pay with a Paystack test card.")}>
        {busy ? "Making link…" : "Create Paystack test link"}</button>}
    {note && <div role={note.ok ? "status" : "alert"} style={{ marginTop: 10, padding: 10, borderRadius: 8, fontSize: "0.85rem",
      border: "1px solid " + (note.ok ? "#16a34a" : "#dc2626"), background: note.ok ? "rgba(22,163,74,0.08)" : "rgba(220,38,38,0.08)" }}>{note.text}</div>}
    {links.data?.some(l => l.status === "PAID") && <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 10 }}>
      {links.data.filter(l => l.status === "PAID").map(l => <div key={l.reference}>Paid ₦{Number(l.amount).toLocaleString()} · {l.paidAt ? new Date(l.paidAt).toLocaleString("en-GB") : ""}</div>)}
    </div>}
  </div>;
}
