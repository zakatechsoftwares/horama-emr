"use client";
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

type Status = { available: boolean; connected: boolean; keyHint: string | null; verifiedAt: string | null; webhookUrl: string; terminalFeature?: boolean; terminal: { id: string; name: string } | null };
type Terminal = { id: string; name: string; serial: string | null; status: string | null };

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
      setResult({ ok: true, text: path === "connect" ? "Connected. Paystack accepted your Test Secret Key. Now copy the webhook URL below into Paystack." : "Paystack disconnected. No new payments can be made. The old key stays saved, encrypted, only so that a late payment on an earlier link can still be checked and recorded." });
      form.reset(); await q.refetch();
    } catch (err: any) {
      const r = err?.response;
      setResult({ ok: false, text: "Not done. " + (r?.data?.error || (r ? `The server could not finish (error ${r.status}).` : "No answer from the server. Check your internet connection.")) });
    } finally { setBusy(false); }
  }

  const [terminals, setTerminals] = useState<Terminal[] | null>(null);
  const [pick, setPick] = useState("");
  async function findTerminals() {
    setBusy(true); setResult(null);
    try { const { data } = await api.get<Terminal[]>("/paystack/terminals"); setTerminals(data); setPick(data[0]?.id || "");
      if (!data.length) setResult({ ok: false, text: "Paystack lists no terminals on this account. A terminal must be assigned to your Paystack account first." }); }
    catch (err: any) { setResult({ ok: false, text: "Not done. " + (err?.response?.data?.error || "Could not list terminals.") }); }
    finally { setBusy(false); }
  }
  async function saveTerminal(id: string | null) {
    setBusy(true); setResult(null);
    try { const { data } = await api.post("/paystack/terminal", { terminalId: id ?? "" });
      setResult({ ok: true, text: data.terminal ? `POS payments now go to ${data.terminal.name}.` : "POS payments now open Paystack's card page instead of a terminal." });
      setTerminals(null); await q.refetch(); }
    catch (err: any) { setResult({ ok: false, text: "Not done. " + (err?.response?.data?.error || "Could not save the terminal.") }); }
    finally { setBusy(false); }
  }
  const s = q.data;
  return <div className="glass animate-fade-up" style={{ padding: 24, maxWidth: 760 }}>
    <p style={{ color: "var(--text-muted)", marginTop: 0 }}>Use your Paystack <strong>Test Secret Key</strong> (starts with <code>sk_test_</code>). Live keys are refused.</p>
    {q.isLoading && <p>Loading…</p>}
    {s && !s.available && <p role="alert">Paystack is not switched on for this server yet. Ask Zakatech.</p>}
    {s?.connected && <div style={{ padding: 12, border: "1px solid var(--border-color)", borderRadius: 8, marginBottom: 16 }}>
      <div><strong>Connected</strong> · key {s.keyHint} · {s.verifiedAt ? new Date(s.verifiedAt).toLocaleString("en-GB") : ""}</div>
      <div style={{ marginTop: 10 }}>Paste this into Paystack → Developers → API configuration → <strong>Test</strong> → Test webhook URL:</div>
      <div style={{ display: "flex", gap: 8, marginTop: 6, alignItems: "center", flexWrap: "wrap" }}>
        <code style={{ userSelect: "all", wordBreak: "break-all" }}>{s.webhookUrl}</code>
        <button type="button" className="btn btn-secondary btn-sm" onClick={async () => { try { await navigator.clipboard.writeText(s.webhookUrl); setResult({ ok: true, text: "Webhook URL copied." }); } catch { setResult({ ok: false, text: "Copying was blocked. Select the address above and copy it." }); } }}>Copy</button>
      </div>
    </div>}
    {s?.connected && !s.terminalFeature && <div style={{ padding: 12, border: "1px solid var(--border-color)", borderRadius: 8, marginBottom: 16, fontSize: "0.85rem", color: "var(--text-muted)" }}>
      <div style={{ fontWeight: 600, marginBottom: 4, color: "var(--text-primary)" }}>Card machine (Paystack terminal)</div>
      Switched off until Paystack confirms terminals work in test mode and one has been tested here. POS payments open Paystack's card page.
    </div>}
    {s?.connected && s.terminalFeature && <div style={{ padding: 12, border: "1px solid var(--border-color)", borderRadius: 8, marginBottom: 16 }}>
      <div style={{ fontWeight: 600, marginBottom: 4 }}>Card machine (Paystack terminal)</div>
      <div style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginBottom: 10 }}>
        {s.terminal ? <>POS payments are sent to <strong>{s.terminal.name}</strong>. The patient taps or inserts their card on it.</>
          : <>No terminal chosen. POS payments open Paystack's card page instead.</>}</div>
      {terminals === null
        ? <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={findTerminals}>{s.terminal ? "Change terminal" : "Find my terminals"}</button>
            {s.terminal && <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => saveTerminal(null)}>Stop using the terminal</button>}
          </div>
        : terminals.length > 0 && <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <select className="form-control" style={{ maxWidth: 320 }} value={pick} onChange={e => setPick(e.target.value)} aria-label="Paystack terminal">
              {terminals.map(t => <option key={t.id} value={t.id}>{t.name}{t.serial ? ` (${t.serial})` : ""}</option>)}
            </select>
            <button type="button" className="btn btn-primary btn-sm" disabled={busy || !pick} onClick={() => saveTerminal(pick)}>Use this terminal</button>
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setTerminals(null)}>Cancel</button>
          </div>}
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
