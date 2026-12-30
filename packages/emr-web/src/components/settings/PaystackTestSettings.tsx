"use client";
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

type Status = { available: boolean; connected: boolean; keyHint: string | null; verifiedAt: string | null; webhookUrl: string };

// Administrator: connect the hospital's Paystack account with its Test Secret Key (no real money).
export function PaystackTestSettings() {
  const q = useQuery<Status>({ queryKey: ["paystack-status"], queryFn: () => api.get("/paystack/status").then(r => r.data) });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>, path: "connect" | "disconnect") {
    e.preventDefault();
    const form = e.currentTarget, data = new FormData(form);
    setBusy(true); setResult(null);
    try {
      await api.post("/paystack/" + path, { secretKey: String(data.get("secretKey") || "").trim(), password: data.get("password") });
      setResult({ ok: true, text: path === "connect" ? "Connected. Paystack accepted your Test Secret Key. Now copy the webhook URL below into Paystack." : "Paystack disconnected. Payment links can no longer be made." });
      form.reset(); await q.refetch();
    } catch (err: any) {
      const r = err?.response;
      setResult({ ok: false, text: "Not done. " + (r?.data?.error || (r ? `The server could not finish (error ${r.status}).` : "No answer from the server. Check your internet connection.")) });
    } finally { setBusy(false); }
  }

  const s = q.data;
  return <div className="glass animate-fade-up" style={{ padding: 24, maxWidth: 760 }}>
    <h2 style={{ marginTop: 0 }}>Paystack TEST payments</h2>
    <p style={{ color: "var(--text-muted)" }}>Let patients pay a bill on Paystack's own page. Test mode only: use your Paystack <strong>Test Secret Key</strong> (starts with <code>sk_test_</code>). Live keys are refused, so no real money moves.</p>
    {q.isLoading && <p>Loading…</p>}
    {s && !s.available && <p role="alert">Paystack is not switched on for this server yet. Ask Zakatech.</p>}
    {s?.connected && <div style={{ padding: 12, border: "1px solid var(--border-color)", borderRadius: 8, marginBottom: 16 }}>
      <div><strong>Connected</strong> · key {s.keyHint} · {s.verifiedAt ? new Date(s.verifiedAt).toLocaleString("en-GB") : ""}</div>
      <div style={{ marginTop: 10 }}>Paste this into Paystack → Developers → API configuration → <strong>Test</strong> → Test webhook URL:</div>
      <div style={{ display: "flex", gap: 8, marginTop: 6, alignItems: "center", flexWrap: "wrap" }}>
        <code style={{ userSelect: "all", wordBreak: "break-all" }}>{s.webhookUrl}</code>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => { void navigator.clipboard?.writeText(s.webhookUrl); setResult({ ok: true, text: "Webhook URL copied." }); }}>Copy</button>
      </div>
    </div>}
    {s?.available && <form onSubmit={e => submit(e, "connect")}>
      <label className="form-label" htmlFor="ps-key">{s.connected ? "Replace with a new Test Secret Key" : "Paystack Test Secret Key"}</label>
      <input id="ps-key" name="secretKey" type="password" autoComplete="off" required maxLength={200} className="form-control" placeholder="sk_test_…" />
      <label className="form-label" htmlFor="ps-pass" style={{ marginTop: 12 }}>Your EMR password</label>
      <input id="ps-pass" name="password" type="password" autoComplete="current-password" required maxLength={128} className="form-control" />
      <button className="btn btn-primary" style={{ marginTop: 12 }} disabled={busy}>{busy ? "Checking with Paystack…" : "Verify and connect"}</button>
    </form>}
    {s?.connected && <form onSubmit={e => submit(e, "disconnect")} style={{ marginTop: 20, display: "flex", gap: 8, alignItems: "end", flexWrap: "wrap" }}>
      <div><label className="form-label" htmlFor="ps-pass2">Password to disconnect</label>
        <input id="ps-pass2" name="password" type="password" autoComplete="current-password" required maxLength={128} className="form-control" /></div>
      <button className="btn btn-secondary" disabled={busy}>Disconnect</button>
    </form>}
    {result && <div role={result.ok ? "status" : "alert"} style={{ marginTop: 14, padding: 12, borderRadius: 8, fontWeight: 500,
      border: "1px solid " + (result.ok ? "#16a34a" : "#dc2626"), background: result.ok ? "rgba(22,163,74,0.08)" : "rgba(220,38,38,0.08)", color: result.ok ? "#166534" : "#991b1b" }}>{result.text}</div>}
  </div>;
}
