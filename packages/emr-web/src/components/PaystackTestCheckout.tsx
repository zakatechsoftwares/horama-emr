"use client";
import { useState } from "react";
import { openNewTab } from "@/lib/newTab";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

type Link = { reference: string; amount: string; status: string; channel?: string | null; needsReview?: boolean; reviewNote?: string | null; url: string | null; createdAt: string; paidAt: string | null };

// Nigerian number → WhatsApp international form (0803… → 234803…).
function waNumber(phone?: string | null) {
  const d = (phone || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("234")) return d;
  if (d.startsWith("0")) return "234" + d.slice(1);
  return d;
}

/**
 * Paystack payment link inside the cashier's Process Payment box (replaces the Moniepoint link).
 * Uses the amount typed in that box, or the full balance when it is empty. Test mode only.
 */
export function PaystackLinkActions({ invoiceId, balance, amount, phone }: {
  invoiceId: string; balance: number; amount: string; phone?: string | null; patientName?: string; invoiceNo?: string;
}) {
  const qc = useQueryClient();
  const status = useQuery<{ connected: boolean }>({ queryKey: ["paystack-status"], queryFn: () => api.get("/paystack/status").then(r => r.data) });
  const links = useQuery<Link[]>({ queryKey: ["paystack-links", invoiceId], queryFn: () => api.get(`/paystack/invoices/${invoiceId}`).then(r => r.data), enabled: !!status.data?.connected, refetchInterval: 15000 });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string; link?: { href: string; label: string } } | null>(null);

  if (status.isLoading) return null;
  if (!status.data?.connected) return <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", margin: 0 }}>
    Online payment links need Paystack. An administrator connects it in Settings → Paystack TEST.</p>;

  const open = links.data?.find(l => l.status === "PENDING");
  const chosen = amount ? Number(amount) : balance;
  // S6: confirm the number first and keep the message minimal (no name or bill number leaves the EMR).
  const whatsapp = (url: string, amt: number) => {
    const to = waNumber(phone);
    if (!to || !window.confirm(`Open WhatsApp to send this payment link to +${to}?`)) return false;
    const text = `Please pay ₦${amt.toLocaleString()} to the hospital here: ${url}`;
    const wa = `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
    if (!openNewTab(wa)) { setNote({ ok: false, text: "Your browser blocked WhatsApp from opening.", link: { href: wa, label: "Open WhatsApp" } }); return false; }
    return true;
  };
  // S7: only report success when it really happened.
  const copy = async (url: string) => {
    try { await navigator.clipboard.writeText(url); setNote({ ok: true, text: "Link copied." }); }
    catch { setNote({ ok: false, text: "Copying was blocked. Select the link on the Paystack page and copy it there." }); }
  };
  const openTab = (url: string) => {
    setNote(openNewTab(url)
      ? { ok: true, text: "Paystack payment page opened in a new tab.", link: { href: url, label: "Open it again" } }
      : { ok: false, text: "Your browser blocked the new tab.", link: { href: url, label: "Open payment page" } });
  };

  async function call(path: string, body?: unknown) {
    setBusy(true); setNote(null);
    try {
      const { data } = await api.post(path, body);
      await links.refetch();
      qc.invalidateQueries({ queryKey: ["invoice", invoiceId] });
      return data;
    } catch (err: any) {
      const r = err?.response;
      setNote({ ok: false, text: r?.data?.error || (r ? `The server could not finish (error ${r.status}).` : "No answer from the server.") });
      return null;
    } finally { setBusy(false); }
  }
  async function create(send: boolean) {
    const d = await call(`/paystack/invoices/${invoiceId}/link`, { amount: chosen });
    if (!d) return;
    if (send) { if (whatsapp(d.url, Number(d.amount))) setNote({ ok: true, text: "WhatsApp opened with the payment link. Press send there." }); }
    else openTab(d.url);
  }

  const btn = { width: "100%", justifyContent: "center" } as const;
  return <div>
    {open ? <div style={{ padding: 14, border: "1px solid var(--border-color)", borderLeft: "3px solid #0ba4db", borderRadius: "var(--radius-md)" }}>
      <div style={{ fontWeight: 600, fontSize: "0.85rem", marginBottom: 10 }}>{open.channel === "terminal"
        ? <>Waiting for the card on the Paystack terminal · ₦{Number(open.amount).toLocaleString()}</>
        : <>Paystack {open.channel === "card" ? "card payment" : open.channel === "bank_transfer" ? "bank transfer" : "link"} open for ₦{Number(open.amount).toLocaleString()}</>}</div>
      {open.channel !== "terminal" && <a href={open.url!} target="_blank" rel="noopener noreferrer" className="btn btn-primary" style={{ ...btn, marginBottom: 8 }}>Open payment page</a>}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        {open.channel !== "terminal" && <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copy(open.url!)}>Copy link</button>}
        {open.channel !== "terminal" && <button type="button" className="btn btn-secondary btn-sm" disabled={!waNumber(phone)} title={waNumber(phone) ? "" : "No phone number on file"} onClick={() => whatsapp(open.url!, Number(open.amount))}>Send on WhatsApp</button>}
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={async () => { const d = await call(`/paystack/links/${open.reference}/check`); if (d) setNote({ ok: d.status !== "FAILED", text: d.message }); }}>Check payment</button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={async () => { const d = await call(`/paystack/links/${open.reference}/cancel`); if (d) setNote({ ok: true, text: d.message }); }}>Cancel link</button>
      </div>
    </div> : <>
      <button type="button" className="btn btn-secondary" style={{ ...btn, marginBottom: 10 }} disabled={busy} onClick={() => create(false)}>
        {busy ? "Making link…" : `🔗 Generate Paystack payment link (₦${(Number.isFinite(chosen) ? chosen : 0).toLocaleString()})`}</button>
      <button type="button" className="btn btn-primary" style={{ ...btn, background: "var(--green-600)", borderColor: "var(--green-500)" }} disabled={busy || !waNumber(phone)}
        title={waNumber(phone) ? "" : "No phone number on file"} onClick={() => create(true)}>
        💬 Send Paystack link via WhatsApp</button>
      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 8, lineHeight: 1.45 }}>
        Uses the amount above, or the full balance if it is empty. Less than the balance is a part payment; anything above it goes into the patient's wallet. Test mode: no real money moves.
      </div>
    </>}
    {note && <div role={note.ok ? "status" : "alert"} style={{ marginTop: 10, padding: 10, borderRadius: 8, fontSize: "0.82rem",
      border: "1px solid " + (note.ok ? "#16a34a" : "#dc2626"), background: note.ok ? "rgba(22,163,74,0.08)" : "rgba(220,38,38,0.08)" }}>{note.text}
      {note.link && <> <a href={note.link.href} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 600, textDecoration: "underline" }}>{note.link.label}</a></>}</div>}
    {links.data?.filter(l => l.needsReview).map(l => <div key={"rv" + l.reference} role="alert" style={{ marginTop: 10, padding: 10, borderRadius: 8, fontSize: "0.82rem",
      border: "1px solid var(--amber-400)", background: "rgba(251,191,36,0.08)" }}>
      <strong>Check for a double payment.</strong> {l.reviewNote}
      <div><button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 8 }} disabled={busy}
        onClick={async () => { await call(`/paystack/links/${l.reference}/reviewed`); setNote({ ok: true, text: "Marked as checked." }); }}>Mark as checked</button></div>
    </div>)}
    {links.data?.some(l => l.status === "PAID") && <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 10 }}>
      {links.data.filter(l => l.status === "PAID").map(l => <div key={l.reference}>Paystack{l.channel === "terminal" ? " terminal" : l.channel === "card" ? " card" : l.channel === "bank_transfer" ? " transfer" : ""}: paid ₦{Number(l.amount).toLocaleString()} · {l.paidAt ? new Date(l.paidAt).toLocaleString("en-GB") : ""}</div>)}
    </div>}
  </div>;
}
