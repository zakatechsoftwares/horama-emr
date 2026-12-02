"use client";
/**
 * Children's dosing: the pharmacist reviews and sets each drug's usual children's dose
 * (mg/kg per dose) and maximum single dose — used to suggest and check doses for
 * patients under 16. Starter suggestions (BNFc / WHO, lib/paediatricDoseReference)
 * are shown next to matching drugs but are only saved when approved here.
 */
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { matchesSearch } from "@/lib/search";
import { suggestionFor, type DoseSuggestion } from "@/lib/paediatricDoseReference";

interface Drug {
  id: string; genericName: string; brandName: string | null; form: string; strength: string | null; isActive: boolean;
  paedDoseMgPerKg: number | null; paedMaxDoseMg: number | null;
}
type Filter = "SUGGESTED" | "MISSING" | "SET" | "ALL";

const same = (a: number | null | undefined, b: number | null | undefined) => (a ?? null) === (b ?? null);

export default function PaediatricDosingPage() {
  const qc = useQueryClient();
  const { data: drugs = [], isLoading } = useQuery<Drug[]>({
    queryKey: ["pharmacy-drugs-all"],
    queryFn: () => api.get("/pharmacy/drugs/all").then((r) => r.data),
  });
  const [filter, setFilter] = useState<Filter>("SUGGESTED");
  const [search, setSearch] = useState("");
  const [edits, setEdits] = useState<Record<string, { mgPerKg: string; max: string }>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [bulkSaving, setBulkSaving] = useState(false);

  const rows = useMemo(() => drugs.map((d) => ({ d, s: suggestionFor(d) })), [drugs]);
  const pending = rows.filter(({ d, s }) => s && !(same(d.paedDoseMgPerKg, s.mgPerKg) && same(d.paedMaxDoseMg, s.maxDoseMg ?? null)));
  const shown = rows
    .filter(({ d, s }) =>
      filter === "ALL" ? true
      : filter === "SET" ? d.paedDoseMgPerKg != null
      : filter === "MISSING" ? d.paedDoseMgPerKg == null
      : !!s && !(same(d.paedDoseMgPerKg, s.mgPerKg) && same(d.paedMaxDoseMg, s.maxDoseMg ?? null)))
    .filter(({ d }) => matchesSearch(search, d.genericName, d.brandName, d.strength))
    .sort((a, b) => a.d.genericName.localeCompare(b.d.genericName));

  const valueOf = (d: Drug) => edits[d.id] ?? { mgPerKg: d.paedDoseMgPerKg != null ? String(d.paedDoseMgPerKg) : "", max: d.paedMaxDoseMg != null ? String(d.paedMaxDoseMg) : "" };
  const setEdit = (d: Drug, f: Partial<{ mgPerKg: string; max: string }>) => setEdits((p) => ({ ...p, [d.id]: { ...valueOf(d), ...f } }));

  const save = async (d: Drug, v: { mgPerKg: string; max: string }) => {
    const mg = v.mgPerKg.trim() === "" ? null : Number(v.mgPerKg);
    const max = v.max.trim() === "" ? null : Number(v.max);
    if ((mg != null && !(mg > 0)) || (max != null && !(max > 0))) { toast.error("Enter positive numbers (or leave blank)"); return false; }
    await api.patch(`/pharmacy/drugs/${d.id}`, { paedDoseMgPerKg: mg, paedMaxDoseMg: max });
    return true;
  };

  const saveRow = async (d: Drug, v = valueOf(d)) => {
    setSaving(d.id);
    try {
      if (await save(d, v)) {
        toast.success(`${d.genericName}: children's dosing saved`);
        setEdits((p) => { const n = { ...p }; delete n[d.id]; return n; });
        qc.invalidateQueries({ queryKey: ["pharmacy-drugs-all"] });
      }
    } catch (e: any) {
      toast.error(e.response?.data?.error || "Could not save");
    } finally {
      setSaving(null);
    }
  };

  const approveAllShown = async () => {
    const list = shown.filter(({ s }) => s) as { d: Drug; s: DoseSuggestion }[];
    if (list.length === 0) return;
    if (!confirm(`Approve the suggested children's dosing for ${list.length} drug${list.length === 1 ? "" : "s"}? Check each one first — they will be used to suggest and check children's doses.`)) return;
    setBulkSaving(true);
    let ok = 0;
    for (const { d, s } of list) {
      try { if (await save(d, { mgPerKg: String(s.mgPerKg), max: s.maxDoseMg != null ? String(s.maxDoseMg) : "" })) ok++; } catch {}
    }
    setBulkSaving(false);
    toast.success(`Approved for ${ok} of ${list.length} drugs`);
    qc.invalidateQueries({ queryKey: ["pharmacy-drugs-all"] });
  };

  return (
    <>
      <TopBar title="Children's Dosing" subtitle="Usual mg/kg dose and maximum single dose, used for patients under 16" />
      <div className="page-content">
        <div className="glass" style={{ padding: 16, marginBottom: 16, fontSize: "0.82rem", lineHeight: 1.5 }}>
          🧒 Doctors see a dose suggestion and a warning when a child&apos;s dose is above the maximum, more than 25% above the usual mg/kg, or less than half of it.
          The <strong>suggested</strong> values are a starting point from BNF for Children and the WHO Pocket Book — <strong>nothing is used until you approve it here</strong>.
          Check each against your formulary and local protocols (neonates often need different doses).
        </div>
        <div className="glass" style={{ padding: 16, marginBottom: 16, display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
          <input className="form-control" style={{ maxWidth: 280 }} placeholder="Search drug…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {([["SUGGESTED", `To review (${pending.length})`], ["MISSING", "No children's dosing"], ["SET", "Set"], ["ALL", "All drugs"]] as [Filter, string][]).map(([f, l]) => (
              <button key={f} type="button" className={`btn btn-sm ${filter === f ? "btn-primary" : "btn-secondary"}`} onClick={() => setFilter(f)}>{l}</button>
            ))}
          </div>
          {filter === "SUGGESTED" && shown.length > 0 && (
            <button type="button" className="btn btn-secondary btn-sm" style={{ marginLeft: "auto" }} disabled={bulkSaving} onClick={approveAllShown}>
              {bulkSaving ? "Approving…" : `✅ Approve all ${shown.length} shown`}
            </button>
          )}
        </div>
        <div className="glass" style={{ padding: 0, overflowX: "auto" }}>
          <table className="emr-table">
            <thead>
              <tr><th>Drug</th><th>Suggested</th><th style={{ width: 120 }}>mg/kg per dose</th><th style={{ width: 130 }}>Max single dose (mg)</th><th /></tr>
            </thead>
            <tbody>
              {isLoading && <tr><td colSpan={5} style={{ textAlign: "center", padding: 32, color: "var(--text-muted)" }}>Loading…</td></tr>}
              {!isLoading && shown.length === 0 && <tr><td colSpan={5} style={{ textAlign: "center", padding: 32, color: "var(--text-muted)" }}>{filter === "SUGGESTED" ? "No suggestions left to review." : "No drugs."}</td></tr>}
              {shown.map(({ d, s }) => {
                const v = valueOf(d);
                const dirty = !!edits[d.id];
                return (
                  <tr key={d.id}>
                    <td>
                      <strong>{d.genericName}</strong>{d.brandName ? <span style={{ color: "var(--text-muted)" }}> ({d.brandName})</span> : null}
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{d.form.toLowerCase()}{d.strength ? ` · ${d.strength}` : ""}{!d.isActive ? " · inactive" : ""}</div>
                    </td>
                    <td style={{ fontSize: "0.78rem", maxWidth: 320 }}>
                      {s ? (
                        <>
                          <div><strong>{s.mgPerKg} mg/kg</strong>{s.maxDoseMg ? `, max ${s.maxDoseMg} mg` : ", no max set"} <span style={{ color: "var(--text-muted)" }}>({s.source})</span></div>
                          <div style={{ color: "var(--text-muted)" }}>{s.note}</div>
                          <button type="button" onClick={() => setEdit(d, { mgPerKg: String(s.mgPerKg), max: s.maxDoseMg != null ? String(s.maxDoseMg) : "" })} style={{ background: "none", border: "none", padding: 0, color: "var(--teal-400)", cursor: "pointer", fontSize: "0.75rem", fontWeight: 600 }}>
                            ↓ Fill in suggestion
                          </button>
                        </>
                      ) : <span style={{ color: "var(--text-muted)" }}>—</span>}
                    </td>
                    <td><input type="number" step="any" min={0} className="form-control" value={v.mgPerKg} onChange={(e) => setEdit(d, { mgPerKg: e.target.value })} placeholder="—" /></td>
                    <td><input type="number" step="any" min={0} className="form-control" value={v.max} onChange={(e) => setEdit(d, { max: e.target.value })} placeholder="—" /></td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {dirty ? (
                        <button type="button" className="btn btn-primary btn-sm" disabled={saving === d.id} onClick={() => saveRow(d)}>{saving === d.id ? "Saving…" : "Save"}</button>
                      ) : s && filter === "SUGGESTED" ? (
                        <button type="button" className="btn btn-secondary btn-sm" disabled={saving === d.id} onClick={() => saveRow(d, { mgPerKg: String(s.mgPerKg), max: s.maxDoseMg != null ? String(s.maxDoseMg) : "" })}>
                          {saving === d.id ? "Saving…" : "Approve"}
                        </button>
                      ) : d.paedDoseMgPerKg != null ? <span style={{ fontSize: "0.75rem", color: "var(--green-400)" }}>✓ set</span> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
