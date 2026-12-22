"use client";
/**
 * Searchable dropdown of the patients who are in the hospital now: on admission, or on
 * today's queue (waiting for the nurse's triage, or triaged). Used by ICU/HDU, Dialysis,
 * Fertility and ENT to add a patient. Click to see everyone; type to narrow the list.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { matchesSearch } from "@/lib/search";
import { formatAge } from "@emr/shared";

export type CurrentPatient = {
  id: string; firstName: string; lastName: string; hospitalNumber: string | null; gender: string | null; dob: string | null;
  source: "ADMITTED" | "TRIAGED" | "AWAITING_TRIAGE"; where: string; admissionId?: string;
};

const SOURCE_COLOUR: Record<CurrentPatient["source"], string> = { ADMITTED: "var(--teal-400)", TRIAGED: "var(--green-400, #4ade80)", AWAITING_TRIAGE: "var(--amber-400)" };

export function CurrentPatientSelect({ endpoint, params, value, onChange, placeholder = "Select a patient…", emptyText }: {
  endpoint: string;
  params?: Record<string, string | undefined>;
  value: CurrentPatient | null;
  onChange: (p: CurrentPatient | null) => void;
  placeholder?: string;
  emptyText?: string;
}) {
  const { data: options = [], isLoading } = useQuery<CurrentPatient[]>({
    queryKey: ["current-patients", endpoint, params],
    queryFn: () => api.get(endpoint, { params }).then((r) => r.data),
    refetchInterval: 60_000,
  });
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const shown = useMemo(() => options.filter((p) => matchesSearch(q, p.firstName, p.lastName, p.hospitalNumber, p.where)), [options, q]);
  useEffect(() => setActive(0), [q, open]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) { setOpen(false); setQ(""); } };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const pick = (p: CurrentPatient) => { onChange(p); setOpen(false); setQ(""); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, shown.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Enter") { if (open && shown[active]) { e.preventDefault(); pick(shown[active]); } }
    else if (e.key === "Escape") { setOpen(false); setQ(""); }
  };

  const label = (p: CurrentPatient) => `${p.firstName} ${p.lastName}`;
  return (
    <div ref={box} style={{ position: "relative" }}>
      <div className="form-control" style={{ display: "flex", alignItems: "center", gap: 6, cursor: "text", padding: 0 }} onClick={() => { setOpen(true); input.current?.focus(); }}>
        <input
          ref={input}
          role="combobox"
          aria-expanded={open}
          value={open ? q : value ? `${label(value)}${value.hospitalNumber ? ` · ${value.hospitalNumber}` : ""}` : ""}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKey}
          placeholder={value && open ? "Type to search…" : placeholder}
          style={{ flex: 1, minWidth: 0, background: "transparent", border: "none", outline: "none", color: "inherit", padding: "8px 10px", font: "inherit" }}
        />
        {value && !open && <button type="button" aria-label="Clear" onClick={(e) => { e.stopPropagation(); onChange(null); }} style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer" }}>✕</button>}
        <span aria-hidden style={{ color: "var(--text-muted)", paddingRight: 10, fontSize: "0.7rem" }}>▼</span>
      </div>
      {open && (
        <div role="listbox" className="glass" style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 30, maxHeight: 280, overflowY: "auto", padding: 4, marginTop: 2 }}>
          {isLoading && <div style={{ padding: 8, color: "var(--text-muted)" }}>Loading…</div>}
          {!isLoading && options.length === 0 && <div style={{ padding: 8, color: "var(--text-muted)" }}>{emptyText || "No patients on admission or on today's triage queue."}</div>}
          {!isLoading && options.length > 0 && shown.length === 0 && <div style={{ padding: 8, color: "var(--text-muted)" }}>No match for &quot;{q}&quot;</div>}
          {shown.map((p, i) => (
            <button
              type="button" role="option" aria-selected={value?.id === p.id} key={p.id}
              onMouseEnter={() => setActive(i)} onClick={() => pick(p)}
              style={{ display: "block", width: "100%", textAlign: "left", padding: "6px 8px", border: "none", borderRadius: 6, cursor: "pointer", color: "inherit", background: i === active ? "var(--surface-2, rgba(255,255,255,0.08))" : "none" }}
            >
              <strong>{label(p)}</strong> <span style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{p.hospitalNumber}</span>
              <span style={{ color: "var(--text-muted)" }}> · {p.gender ? `${p.gender[0]}${p.gender.slice(1).toLowerCase()} · ` : ""}{formatAge(p.dob as any)}</span>
              <div style={{ fontSize: "0.72rem", color: SOURCE_COLOUR[p.source] }}>{p.where}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
