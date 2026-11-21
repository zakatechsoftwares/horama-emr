import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend, ReferenceLine, ReferenceArea } from "recharts";
import {
  TheaterCase, AnaesthesiaRecord, AnaesthesiaObservation, AnaesthesiaEvent,
  getAnaesthesiaRecord, startAnaesthesiaRecord, updateAnaesthesiaRecord,
  addAnaesthesiaObservation, addAnaesthesiaEvent, completeAnaesthesiaRecord,
} from "@/lib/api/theater";
import { useAuthStore } from "@/store/authStore";

// Suggested defaults offered in the Type dropdown — not an exhaustive list. type is
// a plain string on the model, so anything not in this map (i.e. a custom category
// the user typed in) is still valid; eventTypeLabel/eventTypeBadge below fall back
// gracefully for those.
const EVENT_TYPES: { value: string; label: string }[] = [
  { value: "MEDICATION", label: "Medication" },
  { value: "FLUID", label: "Fluid" },
  { value: "BLOOD_PRODUCT", label: "Blood Product" },
  { value: "COMPLICATION", label: "Complication" },
  { value: "NOTE", label: "Note" },
];
const CUSTOM_EVENT_TYPE = "__CUSTOM__";
const clockLabel = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

const EVENT_BADGE: Record<string, string> = {
  MEDICATION: "badge-teal",
  FLUID: "badge-slate",
  BLOOD_PRODUCT: "badge-red",
  COMPLICATION: "badge-amber",
  NOTE: "badge-slate",
};

function eventTypeLabel(type: string): string {
  return EVENT_TYPES.find((t) => t.value === type)?.label || type;
}

function eventTypeBadge(type: string): string {
  return EVENT_BADGE[type] || "badge-violet";
}

// Renders a small hoverable dot at the top of an event's ReferenceLine, using a
// native SVG <title> for the tooltip — recharts' own Tooltip only reacts to actual
// chart series (the vitals lines), not to ReferenceLine elements, so this is what
// makes every event marker show its details on hover, not just the always-visible
// dashed line.
function makeEventMarkerLabel(ev: AnaesthesiaEvent & { x: number }) {
  const tooltip = `${clockLabel(ev.x)} — ${eventTypeLabel(ev.type)}: ${ev.description}${ev.doseOrVolume ? ` (${ev.doseOrVolume})` : ""} — ${ev.recordedBy.firstName} ${ev.recordedBy.lastName}`;
  return (props: any) => {
    const { viewBox } = props || {};
    if (!viewBox) return <g />;
    return (
      <circle cx={viewBox.x} cy={(viewBox.y ?? 0) + 6} r={4} fill="rgba(255,255,255,0.65)" stroke="#111" strokeWidth={1} style={{ cursor: "pointer" }}>
        <title>{tooltip}</title>
      </circle>
    );
  };
}

const fieldStyle: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 4 };
const toLocalInput = (iso: string | null) => (iso ? new Date(iso).toISOString().slice(0, 16) : "");

// Vertical markers on the vitals trend chart for the key timing milestones already
// captured on the record's Details form — lets the anaesthetist read vitals changes
// against exactly when induction/incision/reversal/etc. happened, the way a real
// paper anaesthesia chart is laid out.
const MILESTONES: { key: keyof AnaesthesiaRecord; label: string; color: string }[] = [
  { key: "inductionTime", label: "Induction", color: "var(--teal-400)" },
  { key: "procedureStartTime", label: "Procedure Start", color: "var(--green-400)" },
  { key: "procedureEndTime", label: "Procedure End", color: "var(--amber-400)" },
  { key: "reversalTime", label: "Reversal", color: "var(--violet-400)" },
  { key: "extubationTime", label: "Extubation", color: "var(--slate-400)" },
  { key: "anaesthesiaEndTime", label: "Anaesthesia End", color: "var(--red-400)" },
];

type DetailsFormValues = Record<string, string>;
type VitalsFormValues = Record<string, string>;
// selectedType holds the dropdown's own selection — either a suggested value or the
// CUSTOM_EVENT_TYPE sentinel — while customType holds whatever the user typed when
// the sentinel is selected. Kept separate from the resolved `type` actually sent to
// the server so the custom text input doesn't disappear if the user briefly picks a
// suggested value and comes back to "Custom...".
type EventFormValues = { selectedType: string; customType: string; description: string; doseOrVolume: string };

const EMPTY_VITALS: VitalsFormValues = { systolicBp: "", diastolicBp: "", pulseBpm: "", spo2: "", etco2: "", respiratoryRate: "", temperatureC: "", notes: "" };
const EMPTY_EVENT: EventFormValues = { selectedType: "MEDICATION", customType: "", description: "", doseOrVolume: "" };

// Not-yet-saved input for one case's anaesthesia panel. Persisted to localStorage
// (keyed by theater case id) rather than plain component state, because this panel
// can unmount for reasons far more disruptive than a re-render: collapsing the case
// row, switching the queue's status-tab filter (a case briefly drops out of the
// filtered list), or the doctor navigating away from /doctor/theater entirely to
// look something up elsewhere and coming back. localStorage survives all of those,
// plus a full page reload, and is the same pattern already used for the ANC Patient
// Binder's draft recovery. Cleared once each section is actually saved to the
// server, and removed entirely once the record is completed (no further edits are
// ever possible after that).
export interface AnaesthesiaDraftState {
  details?: DetailsFormValues;
  vitals?: VitalsFormValues;
  events?: EventFormValues;
}

const DRAFT_KEY_PREFIX = "emr_draft_anaesthesia_";

function loadDraft(theaterCaseId: string): AnaesthesiaDraftState {
  try {
    const raw = localStorage.getItem(DRAFT_KEY_PREFIX + theaterCaseId);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveDraft(theaterCaseId: string, draft: AnaesthesiaDraftState) {
  try {
    localStorage.setItem(DRAFT_KEY_PREFIX + theaterCaseId, JSON.stringify(draft));
  } catch {
    // Best-effort convenience persistence — a full/blocked storage must not break saving.
  }
}

function clearDraft(theaterCaseId: string) {
  try {
    localStorage.removeItem(DRAFT_KEY_PREFIX + theaterCaseId);
  } catch {
    // ignore
  }
}

// A record can genuinely involve more than one technique (e.g. General + a nerve
// block for post-op pain) — stored as a real Postgres text array server-side, kept
// here as a comma-joined string in the draft to match how Monitors Used is already
// handled, and rendered as checkboxes below rather than a free-text list since this
// is a small, fixed set of options.
const TECHNIQUE_OPTIONS = ["GENERAL", "SPINAL", "EPIDURAL", "REGIONAL_BLOCK", "LOCAL", "SEDATION"];

function computeDetailsDefaults(record: AnaesthesiaRecord): DetailsFormValues {
  return {
    asaGrade: record.asaGrade || "",
    anaesthesiaTechnique: record.anaesthesiaTechnique.join(", "),
    airwayDevice: record.airwayDevice || "",
    airwayDetails: record.airwayDetails || "",
    monitorsUsed: record.monitorsUsed.join(", "),
    positioning: record.positioning || "",
    preOpAssessmentNotes: record.preOpAssessmentNotes || "",
    inductionTime: toLocalInput(record.inductionTime),
    procedureStartTime: toLocalInput(record.procedureStartTime),
    procedureEndTime: toLocalInput(record.procedureEndTime),
    reversalTime: toLocalInput(record.reversalTime),
    extubationTime: toLocalInput(record.extubationTime),
    anaesthesiaEndTime: toLocalInput(record.anaesthesiaEndTime),
    totalFluidsMl: record.totalFluidsMl?.toString() || "",
    totalBloodLossMl: record.totalBloodLossMl?.toString() || "",
    urineOutputMl: record.urineOutputMl?.toString() || "",
    complications: record.complications || "",
    postOpInstructions: record.postOpInstructions || "",
  };
}

function DetailsForm({
  record, canEdit, onUpdate, draft, onDraftChange,
}: {
  record: AnaesthesiaRecord; canEdit: boolean; onUpdate: () => void;
  draft?: DetailsFormValues; onDraftChange: (form: DetailsFormValues) => void;
}) {
  const isLocked = record.status === "COMPLETED";
  const form = draft && Object.keys(draft).length > 0 ? draft : computeDetailsDefaults(record);
  const [saving, setSaving] = useState(false);

  const set = (key: string, val: string) => onDraftChange({ ...form, [key]: val });

  const handleSave = async () => {
    setSaving(true);
    try {
      await updateAnaesthesiaRecord(record.id, {
        ...form,
        anaesthesiaTechnique: form.anaesthesiaTechnique.split(",").map((t) => t.trim()).filter(Boolean),
        monitorsUsed: form.monitorsUsed.split(",").map((m) => m.trim()).filter(Boolean),
        totalFluidsMl: form.totalFluidsMl || null,
        totalBloodLossMl: form.totalBloodLossMl || null,
        urineOutputMl: form.urineOutputMl || null,
      });
      toast.success("Anaesthesia record details saved");
      onDraftChange({});
      onUpdate();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to save details");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
        <div style={fieldStyle}>
          <label className="form-label">ASA Grade</label>
          <select className="form-control" disabled={!canEdit || isLocked} value={form.asaGrade} onChange={(e) => set("asaGrade", e.target.value)}>
            <option value="">Select...</option>
            {["I", "II", "III", "IV", "V", "IE", "IIE", "IIIE", "IVE", "VE"].map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </div>
        <div style={{ ...fieldStyle, gridColumn: "span 2" }}>
          <label className="form-label">Technique (select all that apply)</label>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", padding: "8px 0" }}>
            {TECHNIQUE_OPTIONS.map((t) => {
              const selected = form.anaesthesiaTechnique.split(",").map((x) => x.trim()).filter(Boolean).includes(t);
              return (
                <label key={t} style={{ display: "flex", alignItems: "center", gap: 5, fontSize: "0.82rem", cursor: !canEdit || isLocked ? "default" : "pointer" }}>
                  <input
                    type="checkbox"
                    disabled={!canEdit || isLocked}
                    checked={selected}
                    onChange={(e) => {
                      const current = form.anaesthesiaTechnique.split(",").map((x) => x.trim()).filter(Boolean);
                      const next = e.target.checked ? [...current, t] : current.filter((x) => x !== t);
                      set("anaesthesiaTechnique", next.join(", "));
                    }}
                  />
                  {t.replace(/_/g, " ")}
                </label>
              );
            })}
          </div>
        </div>
        <div style={fieldStyle}>
          <label className="form-label">Airway Device</label>
          <input className="form-control" disabled={!canEdit || isLocked} value={form.airwayDevice} onChange={(e) => set("airwayDevice", e.target.value)} placeholder="ETT, LMA, Face Mask..." />
        </div>
        <div style={fieldStyle}>
          <label className="form-label">Airway Details</label>
          <input className="form-control" disabled={!canEdit || isLocked} value={form.airwayDetails} onChange={(e) => set("airwayDetails", e.target.value)} placeholder="Tube size, Cormack-Lehane..." />
        </div>
        <div style={{ ...fieldStyle, gridColumn: "span 2" }}>
          <label className="form-label">Monitors Used (comma-separated)</label>
          <input className="form-control" disabled={!canEdit || isLocked} value={form.monitorsUsed} onChange={(e) => set("monitorsUsed", e.target.value)} placeholder="ECG, SpO2, NIBP, EtCO2, Temp" />
        </div>
        <div style={fieldStyle}>
          <label className="form-label">Positioning</label>
          <input className="form-control" disabled={!canEdit || isLocked} value={form.positioning} onChange={(e) => set("positioning", e.target.value)} placeholder="Supine, Lithotomy..." />
        </div>
      </div>

      <div style={fieldStyle}>
        <label className="form-label">Pre-Op Assessment Notes</label>
        <textarea className="form-control" rows={2} disabled={!canEdit || isLocked} value={form.preOpAssessmentNotes} onChange={(e) => set("preOpAssessmentNotes", e.target.value)} />
      </div>

      <div className="max-md:!grid-cols-2" style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: 12 }}>
        {([
          ["inductionTime", "Induction"],
          ["procedureStartTime", "Procedure Start"],
          ["procedureEndTime", "Procedure End"],
          ["reversalTime", "Reversal"],
          ["extubationTime", "Extubation"],
          ["anaesthesiaEndTime", "Anaesthesia End"],
        ] as const).map(([key, label]) => (
          <div key={key} style={fieldStyle}>
            <label className="form-label" style={{ fontSize: "0.75rem" }}>{label}</label>
            <input type="datetime-local" className="form-control" style={{ fontSize: "0.8rem", padding: "4px 6px" }} disabled={!canEdit || isLocked} value={form[key]} onChange={(e) => set(key, e.target.value)} />
          </div>
        ))}
      </div>

      <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12 }}>
        <div style={fieldStyle}>
          <label className="form-label">Total Fluids (ml)</label>
          <input type="number" min="0" className="form-control" disabled={!canEdit || isLocked} value={form.totalFluidsMl} onChange={(e) => set("totalFluidsMl", e.target.value)} />
        </div>
        <div style={fieldStyle}>
          <label className="form-label">Total Blood Loss (ml)</label>
          <input type="number" min="0" className="form-control" disabled={!canEdit || isLocked} value={form.totalBloodLossMl} onChange={(e) => set("totalBloodLossMl", e.target.value)} />
        </div>
        <div style={fieldStyle}>
          <label className="form-label">Urine Output (ml)</label>
          <input type="number" min="0" className="form-control" disabled={!canEdit || isLocked} value={form.urineOutputMl} onChange={(e) => set("urineOutputMl", e.target.value)} />
        </div>
      </div>

      <div style={fieldStyle}>
        <label className="form-label">Complications</label>
        <textarea className="form-control" rows={2} disabled={!canEdit || isLocked} value={form.complications} onChange={(e) => set("complications", e.target.value)} />
      </div>
      <div style={fieldStyle}>
        <label className="form-label">
          Post-Op Instructions
          {isLocked && <span style={{ color: "var(--text-muted)", fontWeight: 400, fontSize: "0.78rem" }}> — still editable after completion</span>}
        </label>
        <textarea className="form-control" rows={2} disabled={!canEdit} value={form.postOpInstructions} onChange={(e) => set("postOpInstructions", e.target.value)} />
      </div>

      {canEdit && (
        <div>
          <button className="btn btn-secondary btn-sm" disabled={saving} onClick={handleSave}>
            {saving ? "Saving..." : isLocked ? "Save Post-Op Instructions" : "Save Details"}
          </button>
        </div>
      )}
    </div>
  );
}

function VitalsSection({
  record, canEdit, onUpdate, draft, onDraftChange,
}: {
  record: AnaesthesiaRecord; canEdit: boolean; onUpdate: () => void;
  draft?: VitalsFormValues; onDraftChange: (form: VitalsFormValues) => void;
}) {
  const isLocked = record.status === "COMPLETED";
  const form = draft || EMPTY_VITALS;
  const [saving, setSaving] = useState(false);

  // Click-and-drag zoom (the standard recharts "highlight and zoom" pattern): the
  // user drags a selection over the chart, which narrows the x-axis domain to that
  // range on mouse-up. refAreaLeft/Right track the in-progress drag selection;
  // zoomDomain holds the committed range ("dataMin"/"dataMax" means unzoomed).
  const [refAreaLeft, setRefAreaLeft] = useState<number | "">("");
  const [refAreaRight, setRefAreaRight] = useState<number | "">("");
  const [zoomDomain, setZoomDomain] = useState<[number | "dataMin", number | "dataMax"]>(["dataMin", "dataMax"]);
  const isZoomed = zoomDomain[0] !== "dataMin" || zoomDomain[1] !== "dataMax";

  const handleChartMouseDown = (e: any) => {
    if (e?.activeLabel !== undefined) setRefAreaLeft(e.activeLabel);
  };
  const handleChartMouseMove = (e: any) => {
    if (refAreaLeft !== "" && e?.activeLabel !== undefined) setRefAreaRight(e.activeLabel);
  };
  const handleChartMouseUp = () => {
    if (refAreaLeft === "" || refAreaRight === "" || refAreaLeft === refAreaRight) {
      setRefAreaLeft("");
      setRefAreaRight("");
      return;
    }
    const [lo, hi] = [refAreaLeft, refAreaRight].sort((a, b) => (a as number) - (b as number)) as [number, number];
    setZoomDomain([lo, hi]);
    setRefAreaLeft("");
    setRefAreaRight("");
  };
  const handleResetZoom = () => setZoomDomain(["dataMin", "dataMax"]);

  const set = (key: keyof VitalsFormValues, val: string) => onDraftChange({ ...form, [key]: val });

  const handleAdd = async () => {
    if (!Object.entries(form).some(([k, v]) => k !== "notes" && v)) {
      toast.error("Enter at least one vital reading");
      return;
    }
    setSaving(true);
    try {
      await addAnaesthesiaObservation(record.id, form);
      onDraftChange(EMPTY_VITALS);
      onUpdate();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to add reading");
    } finally {
      setSaving(false);
    }
  };

  const chartData = record.observations.map((o: AnaesthesiaObservation) => ({
    x: new Date(o.observationTime).getTime(),
    systolic: o.systolicBp,
    diastolic: o.diastolicBp,
    pulse: o.pulseBpm,
    spo2: o.spo2,
  }));

  // Milestone markers use a numeric (epoch ms) x-axis rather than the formatted
  // clock-string categories a simpler chart might use, specifically so a
  // ReferenceLine can be placed at any arbitrary timestamp — induction/reversal/etc.
  // essentially never land on the exact same minute as a vitals reading, so a
  // category axis (which only draws a reference line where its x exactly matches
  // an existing tick) would silently fail to render most of them.
  const milestoneLines = MILESTONES
    .map((m) => ({ ...m, time: record[m.key] as string | null }))
    .filter((m) => !!m.time)
    .map((m) => ({ ...m, x: new Date(m.time as string).getTime() }));

  const eventMarkers = record.events.map((ev) => ({ ...ev, x: new Date(ev.eventTime).getTime() }));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {canEdit && !isLocked && (
        <div className="max-md:!grid-cols-2" style={{ display: "grid", gridTemplateColumns: "repeat(8, 1fr)", gap: 8, alignItems: "end" }}>
          <div style={fieldStyle}><label className="form-label" style={{ fontSize: "0.7rem" }}>Sys BP</label><input type="number" className="form-control" style={{ padding: "4px 6px" }} value={form.systolicBp} onChange={(e) => set("systolicBp", e.target.value)} /></div>
          <div style={fieldStyle}><label className="form-label" style={{ fontSize: "0.7rem" }}>Dia BP</label><input type="number" className="form-control" style={{ padding: "4px 6px" }} value={form.diastolicBp} onChange={(e) => set("diastolicBp", e.target.value)} /></div>
          <div style={fieldStyle}><label className="form-label" style={{ fontSize: "0.7rem" }}>Pulse</label><input type="number" className="form-control" style={{ padding: "4px 6px" }} value={form.pulseBpm} onChange={(e) => set("pulseBpm", e.target.value)} /></div>
          <div style={fieldStyle}><label className="form-label" style={{ fontSize: "0.7rem" }}>SpO₂</label><input type="number" className="form-control" style={{ padding: "4px 6px" }} value={form.spo2} onChange={(e) => set("spo2", e.target.value)} /></div>
          <div style={fieldStyle}><label className="form-label" style={{ fontSize: "0.7rem" }}>EtCO₂</label><input type="number" className="form-control" style={{ padding: "4px 6px" }} value={form.etco2} onChange={(e) => set("etco2", e.target.value)} /></div>
          <div style={fieldStyle}><label className="form-label" style={{ fontSize: "0.7rem" }}>RR</label><input type="number" className="form-control" style={{ padding: "4px 6px" }} value={form.respiratoryRate} onChange={(e) => set("respiratoryRate", e.target.value)} /></div>
          <div style={fieldStyle}><label className="form-label" style={{ fontSize: "0.7rem" }}>Temp °C</label><input type="number" step="0.1" className="form-control" style={{ padding: "4px 6px" }} value={form.temperatureC} onChange={(e) => set("temperatureC", e.target.value)} /></div>
          <button className="btn btn-primary btn-sm" disabled={saving} onClick={handleAdd}>{saving ? "Adding..." : "+ Add Reading"}</button>
        </div>
      )}

      {chartData.length > 0 && (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Drag across the chart to zoom into a time range.</span>
            {isZoomed && (
              <button type="button" className="btn btn-secondary btn-sm" style={{ padding: "2px 10px", fontSize: "0.75rem" }} onClick={handleResetZoom}>
                ⤾ Reset Zoom
              </button>
            )}
          </div>
          <div style={{ height: 240, userSelect: "none" }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={chartData}
                margin={{ top: 24, right: 12, left: 0, bottom: 0 }}
                onMouseDown={handleChartMouseDown}
                onMouseMove={handleChartMouseMove}
                onMouseUp={handleChartMouseUp}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
                <XAxis dataKey="x" type="number" domain={zoomDomain} allowDataOverflow tickFormatter={clockLabel} stroke="rgba(255,255,255,0.5)" fontSize={11} />
                <YAxis stroke="rgba(255,255,255,0.5)" fontSize={11} />
                <Tooltip labelFormatter={clockLabel} contentStyle={{ background: "#111", border: "1px solid #333", borderRadius: 8 }} />
                <Legend />
                <Line type="monotone" dataKey="systolic" name="Systolic" stroke="var(--red-400)" strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
                <Line type="monotone" dataKey="diastolic" name="Diastolic" stroke="var(--violet-400)" strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
                <Line type="monotone" dataKey="pulse" name="Pulse" stroke="var(--teal-400)" strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
                <Line type="monotone" dataKey="spo2" name="SpO₂" stroke="var(--amber-400)" strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
                {eventMarkers.map((ev) => (
                  <ReferenceLine
                    key={ev.id}
                    x={ev.x}
                    stroke="rgba(255,255,255,0.35)"
                    strokeDasharray="2 3"
                    ifOverflow={isZoomed ? "hidden" : "extendDomain"}
                    label={makeEventMarkerLabel(ev)}
                  />
                ))}
                {milestoneLines.map((m) => (
                  <ReferenceLine
                    key={m.key as string}
                    x={m.x}
                    stroke={m.color}
                    strokeDasharray="4 2"
                    ifOverflow={isZoomed ? "hidden" : "extendDomain"}
                    label={{ value: m.label, position: "top", angle: -90, offset: 10, fill: m.color, fontSize: 9 }}
                  />
                ))}
                {refAreaLeft !== "" && refAreaRight !== "" && (
                  <ReferenceArea x1={refAreaLeft} x2={refAreaRight} strokeOpacity={0.3} fill="rgba(255,255,255,0.15)" />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
      {(milestoneLines.length > 0 || eventMarkers.length > 0) && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, fontSize: "0.7rem", color: "var(--text-muted)" }}>
          {milestoneLines.map((m) => (
            <span key={m.key as string} style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <span style={{ width: 10, height: 2, background: m.color, display: "inline-block" }} />
              {m.label} ({clockLabel(m.x)})
            </span>
          ))}
          {eventMarkers.length > 0 && (
            <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <span style={{ width: 10, height: 0, borderTop: "2px dashed rgba(255,255,255,0.35)", display: "inline-block" }} />
              Drug / fluid / event markers ({eventMarkers.length})
            </span>
          )}
        </div>
      )}

      <div style={{ overflowX: "auto" }}>
        <table className="emr-table" style={{ fontSize: "0.8rem" }}>
          <thead>
            <tr><th>Time</th><th>BP</th><th>Pulse</th><th>SpO₂</th><th>EtCO₂</th><th>RR</th><th>Temp</th><th>By</th></tr>
          </thead>
          <tbody>
            {record.observations.length === 0 && (
              <tr><td colSpan={8} style={{ textAlign: "center", color: "var(--text-muted)", padding: 16 }}>No vitals recorded yet.</td></tr>
            )}
            {record.observations.map((o) => (
              <tr key={o.id}>
                <td>{new Date(o.observationTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</td>
                <td>{o.systolicBp && o.diastolicBp ? `${o.systolicBp}/${o.diastolicBp}` : "—"}</td>
                <td>{o.pulseBpm ?? "—"}</td>
                <td>{o.spo2 ?? "—"}%</td>
                <td>{o.etco2 ?? "—"}</td>
                <td>{o.respiratoryRate ?? "—"}</td>
                <td>{o.temperatureC ?? "—"}</td>
                <td style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{o.recordedBy.firstName} {o.recordedBy.lastName}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function EventsSection({
  record, canEdit, onUpdate, draft, onDraftChange,
}: {
  record: AnaesthesiaRecord; canEdit: boolean; onUpdate: () => void;
  draft?: EventFormValues; onDraftChange: (form: EventFormValues) => void;
}) {
  const isLocked = record.status === "COMPLETED";
  const form = draft || EMPTY_EVENT;
  const [saving, setSaving] = useState(false);

  const isCustomType = form.selectedType === CUSTOM_EVENT_TYPE;
  const resolvedType = isCustomType ? form.customType.trim() : form.selectedType;

  const handleAdd = async () => {
    if (!form.description.trim()) {
      toast.error("Description is required");
      return;
    }
    if (isCustomType && !resolvedType) {
      toast.error("Enter a name for the custom event type");
      return;
    }
    setSaving(true);
    try {
      await addAnaesthesiaEvent(record.id, { type: resolvedType, description: form.description, doseOrVolume: form.doseOrVolume });
      onDraftChange({ ...EMPTY_EVENT, selectedType: form.selectedType, customType: isCustomType ? form.customType : "" });
      onUpdate();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to add event");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {canEdit && !isLocked && (
        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "140px 1fr 160px auto", gap: 8, alignItems: "end" }}>
          <div style={fieldStyle}>
            <label className="form-label" style={{ fontSize: "0.7rem" }}>Type</label>
            <select className="form-control" style={{ padding: "4px 6px" }} value={form.selectedType} onChange={(e) => onDraftChange({ ...form, selectedType: e.target.value })}>
              {EVENT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              <option value={CUSTOM_EVENT_TYPE}>Custom...</option>
            </select>
            {isCustomType && (
              <input
                className="form-control" style={{ padding: "4px 6px", marginTop: 6 }}
                value={form.customType} onChange={(e) => onDraftChange({ ...form, customType: e.target.value })}
                placeholder="Custom type name..."
              />
            )}
          </div>
          <div style={fieldStyle}>
            <label className="form-label" style={{ fontSize: "0.7rem" }}>Description</label>
            <input className="form-control" style={{ padding: "4px 6px" }} value={form.description} onChange={(e) => onDraftChange({ ...form, description: e.target.value })} placeholder="e.g. Propofol, Normal Saline, Laryngospasm..." />
          </div>
          <div style={fieldStyle}>
            <label className="form-label" style={{ fontSize: "0.7rem" }}>Dose / Volume</label>
            <input className="form-control" style={{ padding: "4px 6px" }} value={form.doseOrVolume} onChange={(e) => onDraftChange({ ...form, doseOrVolume: e.target.value })} placeholder="e.g. 100mg IV, 500ml" />
          </div>
          <button className="btn btn-primary btn-sm" disabled={saving} onClick={handleAdd}>{saving ? "Adding..." : "+ Add"}</button>
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {record.events.length === 0 && (
          <div style={{ textAlign: "center", color: "var(--text-muted)", padding: 16, fontSize: "0.85rem" }}>No events logged yet.</div>
        )}
        {record.events.map((ev) => (
          <div key={ev.id} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: "0.85rem", borderBottom: "1px solid var(--border-color)", padding: "6px 0" }}>
            <span style={{ color: "var(--text-muted)", width: 60 }}>{new Date(ev.eventTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
            <span className={`badge ${eventTypeBadge(ev.type)}`} style={{ fontSize: "0.7rem" }}>{eventTypeLabel(ev.type)}</span>
            <span style={{ flex: 1 }}>{ev.description}{ev.doseOrVolume ? ` — ${ev.doseOrVolume}` : ""}</span>
            <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{ev.recordedBy.firstName} {ev.recordedBy.lastName}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AnaesthesiaRecordPanel({ theaterCase, onUpdate }: { theaterCase: TheaterCase; onUpdate: () => void }) {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const canEdit = user?.role === "DOCTOR" || user?.role === "NURSE";
  const [starting, setStarting] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [draft, setDraftState] = useState<AnaesthesiaDraftState>(() => loadDraft(theaterCase.id));

  const onDraftChange = (patch: Partial<AnaesthesiaDraftState>) => {
    setDraftState((prev) => {
      const next = { ...prev, ...patch };
      saveDraft(theaterCase.id, next);
      return next;
    });
  };

  const { data: record, isLoading } = useQuery({
    queryKey: ["anaesthesia-record", theaterCase.id],
    queryFn: () => getAnaesthesiaRecord(theaterCase.id),
  });

  const refetch = () => {
    queryClient.invalidateQueries({ queryKey: ["anaesthesia-record", theaterCase.id] });
    onUpdate();
  };

  const handleStart = async () => {
    setStarting(true);
    try {
      await startAnaesthesiaRecord(theaterCase.id, {});
      toast.success("Anaesthesia record started");
      refetch();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to start anaesthesia record");
    } finally {
      setStarting(false);
    }
  };

  const handleComplete = async () => {
    if (!record) return;
    if (!window.confirm("Complete and lock this anaesthesia record? No further entries can be added afterwards.")) return;
    setCompleting(true);
    try {
      await completeAnaesthesiaRecord(record.id);
      toast.success("Anaesthesia record completed");
      clearDraft(theaterCase.id);
      refetch();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to complete record");
    } finally {
      setCompleting(false);
    }
  };

  if (isLoading) return <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>Loading anaesthesia record...</div>;

  return (
    <div style={{ border: "1px solid var(--border-color)", borderRadius: 8, padding: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
        <div style={{ fontWeight: 600 }}>🩺 Intraoperative Anaesthesia Record</div>
        {record && (
          <span className={`badge ${record.status === "COMPLETED" ? "badge-green" : "badge-amber"}`}>
            {record.status === "COMPLETED" ? "Completed" : "In Progress"}
          </span>
        )}
      </div>

      {!record ? (
        canEdit ? (
          <button className="btn btn-primary btn-sm" disabled={starting} onClick={handleStart}>
            {starting ? "Starting..." : "Start Anaesthesia Record"}
          </button>
        ) : (
          <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>No anaesthesia record started for this case yet.</div>
        )
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <DetailsForm
            record={record} canEdit={canEdit} onUpdate={refetch}
            draft={draft.details} onDraftChange={(details) => onDraftChange({ details })}
          />

          <div>
            <h4 style={{ fontSize: "0.9rem", marginBottom: 10 }}>Vitals Trend</h4>
            <VitalsSection
              record={record} canEdit={canEdit} onUpdate={refetch}
              draft={draft.vitals} onDraftChange={(vitals) => onDraftChange({ vitals })}
            />
          </div>

          <div>
            <h4 style={{ fontSize: "0.9rem", marginBottom: 10 }}>Drugs, Fluids & Events</h4>
            <EventsSection
              record={record} canEdit={canEdit} onUpdate={refetch}
              draft={draft.events} onDraftChange={(events) => onDraftChange({ events })}
            />
          </div>

          {canEdit && record.status !== "COMPLETED" && (
            <div>
              <button className="btn btn-secondary btn-sm" style={{ color: "var(--green-400)" }} disabled={completing} onClick={handleComplete}>
                {completing ? "Completing..." : "✓ Complete Anaesthesia Record"}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
