"use client";
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

type Row = { hospitalNumber: string; name: string; marked_at: string };

// Review C1: Paystack TEST can only pay bills of patients marked here as fictional, created after the mark.
export function CloudPaystackTestPatients() {
  const q = useQuery<Row[]>({ queryKey: ["paystack-test-patients"], queryFn: () => api.get("/cloud/merchant-connections/test-patients").then(r => r.data), retry: false });
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (q.isError) return null;
  async function mark(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget, data = new FormData(form);
    setBusy(true); setNote(null);
    try {
      const { data: r } = await api.post("/cloud/merchant-connections/test-patients", { hospitalNumber: String(data.get("number") || "").trim(), fictional: data.get("fictional") === "on" });
      setNote({ ok: true, text: r.note }); form.reset(); await q.refetch();
    } catch (err: unknown) {
      const r = (err as { response?: { data?: { error?: string } } })?.response;
      setNote({ ok: false, text: r?.data?.error || "Could not mark the patient." });
    } finally { setBusy(false); }
  }
  return <section style={{ marginTop: 24, padding: 16, border: "1px solid var(--border-color)", borderRadius: 8 }}>
    <h3 style={{ marginTop: 0 }}>Fictional test patients</h3>
    <p style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>Paystack TEST can pay only bills of these patients, and only bills created after they were marked. Use made-up patients, never real ones.</p>
    <form onSubmit={mark} style={{ display: "flex", gap: 8, alignItems: "end", flexWrap: "wrap" }}>
      <label style={{ display: "grid", gap: 4 }}>Hospital number<input className="form-control" name="number" required maxLength={40} /></label>
      <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" name="fictional" required /> This patient is fictional</label>
      <button className="btn btn-secondary" disabled={busy}>Mark as test patient</button>
    </form>
    {note && <p role={note.ok ? "status" : "alert"} style={{ color: note.ok ? "var(--green-400)" : "var(--red-400)" }}>{note.text}</p>}
    {!!q.data?.length && <ul style={{ fontSize: "0.85rem", marginTop: 12 }}>
      {q.data.map(r => <li key={r.hospitalNumber}>{r.hospitalNumber} · {r.name} · marked {new Date(r.marked_at).toLocaleString("en-GB")}</li>)}
    </ul>}
  </section>;
}
