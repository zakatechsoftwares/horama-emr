"use client";
/** Paediatric history tab of the consultation (children under 16, paediatric layout). */
import { ageParts } from "@emr/shared";
import { milestonesDueBy, type MilestoneAnswer, type PaediatricHistory } from "@/lib/paediatrics";

const label = (t: string) => <label className="form-label">{t}</label>;
const grid = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14 } as const;
const title = (t: string) => (
  <div style={{ fontWeight: 700, fontSize: "0.9rem", color: "var(--teal-400)", margin: "18px 0 10px" }}>{t}</div>
);

export function PaediatricHistorySection({
  value,
  onChange,
  dob,
  immunisationSummary,
}: {
  value: PaediatricHistory;
  onChange: (v: PaediatricHistory) => void;
  dob: string | null | undefined;
  /** e.g. "3 vaccines due or overdue" from the NPI records, shown as a hint. */
  immunisationSummary?: string;
}) {
  const age = ageParts(dob);
  const ageMonths = age?.totalMonths ?? 0;
  const set = <K extends keyof PaediatricHistory>(k: K, v: Partial<PaediatricHistory[K]> | string) =>
    onChange({ ...value, [k]: typeof v === "string" ? v : { ...(value[k] as object), ...v } } as PaediatricHistory);
  const showBirth = ageMonths < 60;
  const milestones = ageMonths < 72 ? milestonesDueBy(ageMonths) : [];
  const delayed = milestones.filter((m) => value.development.milestones[m.id] === "NO");

  return (
    <div>
      <div style={grid}>
        <div>
          {label("Brought by / history from")}
          <select className="form-control" value={value.broughtBy} onChange={(e) => set("broughtBy", e.target.value)}>
            <option value="">Select…</option>
            {["Mother", "Father", "Both parents", "Grandparent", "Other relative", "Guardian", "Self (adolescent)"].map((o) => <option key={o}>{o}</option>)}
          </select>
        </div>
      </div>

      {title(showBirth ? "Birth history" : "Birth history (if relevant)")}
      <div style={grid}>
        <div>
          {label("Gestation at birth (weeks)")}
          <input type="number" min={22} max={44} className="form-control" value={value.birth.gestationWeeks} onChange={(e) => set("birth", { gestationWeeks: e.target.value })} placeholder="e.g. 39" />
        </div>
        <div>
          {label("Mode of delivery")}
          <select className="form-control" value={value.birth.mode} onChange={(e) => set("birth", { mode: e.target.value })}>
            <option value="">Select…</option>
            {["Spontaneous vaginal", "Assisted vaginal", "Caesarean section (elective)", "Caesarean section (emergency)", "Unknown"].map((o) => <option key={o}>{o}</option>)}
          </select>
        </div>
        <div>
          {label("Birth weight (kg)")}
          <input type="number" step="0.01" min={0} className="form-control" value={value.birth.birthWeightKg} onChange={(e) => set("birth", { birthWeightKg: e.target.value })} placeholder="e.g. 3.2" />
        </div>
        <div>
          {label("Cried at birth")}
          <select className="form-control" value={value.birth.cried} onChange={(e) => set("birth", { cried: e.target.value })}>
            <option value="">Select…</option>
            {["Immediately", "Delayed", "Needed resuscitation", "Unknown"].map((o) => <option key={o}>{o}</option>)}
          </select>
        </div>
        <div>
          {label("Admitted to SCBU / NICU")}
          <select className="form-control" value={value.birth.scbu} onChange={(e) => set("birth", { scbu: e.target.value })}>
            <option value="">Select…</option>
            {["No", "Yes", "Unknown"].map((o) => <option key={o}>{o}</option>)}
          </select>
        </div>
        <div style={{ gridColumn: "1 / -1" }}>
          {label("Neonatal problems (jaundice, sepsis, asphyxia…)")}
          <input className="form-control" value={value.birth.neonatalProblems} onChange={(e) => set("birth", { neonatalProblems: e.target.value })} placeholder="None" />
        </div>
      </div>

      {title("Feeding & nutrition")}
      <div style={grid}>
        <div>
          {label(ageMonths < 24 ? "Milk feeding" : "Feeding history")}
          <select className="form-control" value={value.feeding.pattern} onChange={(e) => set("feeding", { pattern: e.target.value })}>
            <option value="">Select…</option>
            {["Exclusive breastfeeding", "Breast milk + formula", "Formula only", "Breastfeeding + family food", "Weaned (family diet)"].map((o) => <option key={o}>{o}</option>)}
          </select>
        </div>
        <div>
          {label("Complementary feeding from (months)")}
          <input type="number" min={0} max={36} className="form-control" value={value.feeding.complementaryFromMonths} onChange={(e) => set("feeding", { complementaryFromMonths: e.target.value })} placeholder="e.g. 6" />
        </div>
        <div style={{ gridColumn: "1 / -1" }}>
          {label("Current diet / appetite")}
          <input className="form-control" value={value.feeding.currentDiet} onChange={(e) => set("feeding", { currentDiet: e.target.value })} placeholder="e.g. pap, rice, beans; good appetite" />
        </div>
      </div>

      {title("Immunisation")}
      <div style={grid}>
        <div>
          {label("Status")}
          <select className="form-control" value={value.immunisation.status} onChange={(e) => set("immunisation", { status: e.target.value })}>
            <option value="">Select…</option>
            {["Up to date for age (card seen)", "Up to date for age (per parent)", "Incomplete", "Never immunised", "Unknown"].map((o) => <option key={o}>{o}</option>)}
          </select>
          {immunisationSummary && <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 3 }}>Hospital records: {immunisationSummary}</div>}
        </div>
        <div>
          {label("Notes")}
          <input className="form-control" value={value.immunisation.notes} onChange={(e) => set("immunisation", { notes: e.target.value })} placeholder="e.g. missed measles 2" />
        </div>
      </div>

      {milestones.length > 0 && (
        <>
          {title("Developmental milestones")}
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginBottom: 8 }}>
            Milestones most children reach by this age. Mark each one; any &ldquo;not yet&rdquo; is flagged as a possible delay.
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 6 }}>
            {milestones.map((m) => {
              const v = value.development.milestones[m.id] || "";
              const setM = (a: MilestoneAnswer) => set("development", { milestones: { ...value.development.milestones, [m.id]: v === a ? "" : a } });
              return (
                <div key={m.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "6px 10px", borderRadius: "var(--radius-md)", border: "1px solid var(--border-color)", fontSize: "0.8rem" }}>
                  <span>{m.label} <span style={{ color: "var(--text-muted)", fontSize: "0.7rem" }}>· {m.domain}, ~{m.months < 24 ? `${m.months} mo` : `${m.months / 12} y`}</span></span>
                  <span style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                    <button type="button" onClick={() => setM("YES")} className={`btn btn-sm ${v === "YES" ? "btn-primary" : "btn-secondary"}`} style={{ padding: "1px 8px", fontSize: "0.7rem" }}>Yes</button>
                    <button type="button" onClick={() => setM("NO")} className="btn btn-sm btn-secondary" style={{ padding: "1px 8px", fontSize: "0.7rem", ...(v === "NO" ? { borderColor: "var(--red-400)", color: "var(--red-400)" } : {}) }}>Not yet</button>
                  </span>
                </div>
              );
            })}
          </div>
          {delayed.length > 0 && (
            <div style={{ marginTop: 8, fontSize: "0.8rem", color: "var(--red-400)", fontWeight: 600 }}>
              ⚠️ Possible developmental delay: {delayed.map((m) => m.label.toLowerCase()).join(", ")}.
            </div>
          )}
        </>
      )}
      {title("Development concerns")}
      <input className="form-control" value={value.development.concerns} onChange={(e) => set("development", { concerns: e.target.value })} placeholder="Parent's or doctor's concerns, if any" />

      {ageMonths >= 36 && (
        <>
          {title("School")}
          <div style={grid}>
            <div>
              {label("Attends school")}
              <select className="form-control" value={value.school.attends} onChange={(e) => set("school", { attends: e.target.value })}>
                <option value="">Select…</option>
                {["Yes", "No", "Not yet of school age"].map((o) => <option key={o}>{o}</option>)}
              </select>
            </div>
            <div>
              {label("Class")}
              <input className="form-control" value={value.school.classLevel} onChange={(e) => set("school", { classLevel: e.target.value })} placeholder="e.g. Primary 3" />
            </div>
            <div>
              {label("Performance")}
              <select className="form-control" value={value.school.performance} onChange={(e) => set("school", { performance: e.target.value })}>
                <option value="">Select…</option>
                {["Good", "Average", "Poor", "Recently declining"].map((o) => <option key={o}>{o}</option>)}
              </select>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
