"use client";
/**
 * Children's growth measurements: weight, length (lying, under 2) or height, and MUAC
 * (6–59 months), with the WHO weight-for-length / weight-for-height z-score worked out
 * as they are typed (under 5 years).
 */
import { ageParts, muacStatus, weightForLengthZ, wflColour } from "@emr/shared";

export type GrowthValue = { weight: string; height: string; muac: string };
export const emptyGrowth = (): GrowthValue => ({ weight: "", height: "", muac: "" });

export function growthLabels(dob: string | Date | null | undefined) {
  const a = ageParts(dob);
  return { lengthLabel: a && a.totalMonths < 24 ? "Length (lying)" : "Height", showMuac: !!a && a.totalMonths >= 6 && a.totalMonths < 60 };
}

/** One line under the measurements: z-score and MUAC status. */
export function GrowthResult({ weight, height, muac, sex, dob, on }: { weight: any; height: any; muac: any; sex: string | null | undefined; dob: string | Date | null | undefined; on?: string | Date }) {
  const z = weightForLengthZ(weight, height, sex, dob, on);
  const m = muac === "" || muac == null ? null : muacStatus(Number(muac));
  if (!z && !m) return null;
  return (
    <div style={{ fontSize: "0.72rem", fontWeight: 600, display: "grid", gap: 2 }}>
      {z && <span style={{ color: wflColour(z.level) }}>{z.label}</span>}
      {m && <span style={{ color: m.level === "SAM" ? "var(--red-400)" : m.level === "MAM" ? "var(--amber-400)" : "var(--green-400)" }}>{m.label}</span>}
    </div>
  );
}

export function ChildGrowthFields({ value, onChange, sex, dob }: { value: GrowthValue; onChange: (v: GrowthValue) => void; sex: string | null | undefined; dob: string | Date | null | undefined }) {
  const { lengthLabel, showMuac } = growthLabels(dob);
  const set = (k: keyof GrowthValue) => (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...value, [k]: e.target.value });
  const under5 = (ageParts(dob)?.totalMonths ?? 999) < 60;
  return (
    <div>
      <h4 style={{ margin: "6px 0 4px 0", borderBottom: "1px solid var(--border-color)", paddingBottom: 5 }}>📏 Growth</h4>
      <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: showMuac ? "1fr 1fr 1fr" : "1fr 1fr", gap: 10 }}>
        <div><label className="form-label">Weight (kg)</label><input type="number" step="0.01" min="0" className="form-control" value={value.weight} onChange={set("weight")} /></div>
        <div><label className="form-label">{lengthLabel} (cm)</label><input type="number" step="0.1" min="0" className="form-control" value={value.height} onChange={set("height")} /></div>
        {showMuac && <div><label className="form-label">MUAC (cm)</label><input type="number" step="0.1" min="0" className="form-control" value={value.muac} onChange={set("muac")} /></div>}
      </div>
      <div style={{ marginTop: 4 }}>
        <GrowthResult weight={value.weight} height={value.height} muac={value.muac} sex={sex} dob={dob} />
        {under5 && (!value.weight || !value.height) && <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Enter weight and {lengthLabel.toLowerCase()} for the WHO weight-for-length z-score.</div>}
      </div>
    </div>
  );
}
