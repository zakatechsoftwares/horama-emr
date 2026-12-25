"use client";
/**
 * Children's IV fluids calculator (consultation and ward round): maintenance
 * (newborns by day of life, otherwise Holliday–Segar; % of maintenance for
 * restriction), dehydration deficit, a fluid bolus, WHO Plan C for severe
 * dehydration, and the drip rate for the giving set. "Add to plan" puts the
 * worked-out regimen in the management plan; the doctor still prescribes the fluid.
 */
import { useEffect, useState } from "react";
import { ageParts, deficitMl, dropsPerMinute, maintenanceFluids, whoPlanC } from "@emr/shared";

export interface FluidPrescribeLine {
  drugItemId: string;
  drugName: string;
  doseQty: string;
  doseUnit: string;
  frequency: string;
  durationQty: string;
  durationUnit: string;
  route: string;
  planText: string;
}

export function FluidCalculator({ dob, defaultWeightKg, onAddToPlan, pharmacyDrugs, onPrescribe }: {
  dob: string | null | undefined;
  defaultWeightKg?: number | null;
  onAddToPlan?: (text: string) => void;
  /** Catalog drugs (from the same list the Drug Prescriptions table uses) — filtered here to IV_FLUID form, for "Prescribe this fluid". */
  pharmacyDrugs?: any[];
  onPrescribe?: (line: FluidPrescribeLine) => void;
}) {
  const age = ageParts(dob);
  const [weight, setWeight] = useState(defaultWeightKg ? String(defaultWeightKg) : "");
  // The weight often arrives after the panel mounts (vitals load) — fill it in once.
  useEffect(() => {
    if (defaultWeightKg && !weight) setWeight(String(defaultWeightKg));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultWeightKg]);
  const [percent, setPercent] = useState("100");
  const [neoMlPerKg, setNeoMlPerKg] = useState("");
  const [fluid, setFluid] = useState(age && age.totalDays <= 28 ? "10% dextrose" : "0.9% saline + 5% dextrose");
  const [dehydration, setDehydration] = useState("0");
  const [bolusMlPerKg, setBolusMlPerKg] = useState("10");
  const [dropFactor, setDropFactor] = useState(age && age.years < 5 ? "60" : "20");
  const w = parseFloat(weight);
  const ok = w > 0;
  const neonate = !!age && age.totalDays <= 28;
  const plan = ok ? maintenanceFluids(w, age?.totalDays ?? null, parseFloat(percent) || 100, neonate && parseFloat(neoMlPerKg) > 0 ? parseFloat(neoMlPerKg) : null) : null;
  const deficit = ok ? deficitMl(w, parseFloat(dehydration) || 0) : 0;
  const deficitRate = Math.round((deficit / 24) * 10) / 10;
  const totalRate = plan ? Math.round((plan.mlPerHour + deficitRate) * 10) / 10 : 0;
  const bolus = ok ? Math.round(w * (parseFloat(bolusMlPerKg) || 0)) : 0;
  const planC = ok && age ? whoPlanC(w, age.totalMonths) : null;
  const df = parseInt(dropFactor, 10);
  const lbl = { fontSize: "0.7rem", color: "var(--text-muted)", textTransform: "uppercase" as const, display: "block", marginBottom: 2 };

  const maintenanceText = plan
    ? `IV fluids (${w} kg): ${fluid} ${plan.mlPerHour} ml/h = ${plan.mlPerDay} ml/24 h (${plan.mlPerKgPerDay} ml/kg/day${percent !== "100" ? `, ${percent}% maintenance` : ""}${plan.method === "NEONATAL" ? ", newborn" : ""})` +
      (deficit > 0 ? `; plus ${dehydration}% deficit ${deficit} ml over 24 h — total ${totalRate} ml/h` : "") +
      ` — ${dropsPerMinute(deficit > 0 ? totalRate : plan.mlPerHour, df)} drops/min (${df} drops/ml set).`
    : "";

  // "Prescribe this fluid" — turns the worked-out regimen into a real order the
  // doctor can review/adjust in Drug Prescriptions, instead of only narrative text.
  const ivFluidCatalog = (pharmacyDrugs || []).filter((d) => d.form === "IV_FLUID" && d.isActive !== false);
  const [prescribeDrugId, setPrescribeDrugId] = useState("");
  const totalMlPerDay = plan ? Math.round(deficit > 0 ? plan.mlPerDay + deficit : plan.mlPerDay) : 0;
  const handlePrescribe = () => {
    if (!onPrescribe || !plan || !prescribeDrugId) return;
    const drug = ivFluidCatalog.find((d) => d.id === prescribeDrugId);
    onPrescribe({
      drugItemId: prescribeDrugId,
      drugName: drug?.genericName || fluid,
      doseQty: String(totalMlPerDay),
      doseUnit: "ml",
      frequency: "OD",
      durationQty: "1",
      durationUnit: "days",
      route: "IV",
      planText: maintenanceText,
    });
  };

  return (
    <div style={{ fontSize: "0.82rem" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, marginBottom: 12 }}>
        <div><span style={lbl}>Weight (kg)</span><input type="number" step="any" min={0} className="form-control" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="kg" /></div>
        <div><span style={lbl}>Fluid</span><input className="form-control" value={fluid} onChange={(e) => setFluid(e.target.value)} /></div>
        <div>
          <span style={lbl}>% of maintenance</span>
          <select className="form-control" value={percent} onChange={(e) => setPercent(e.target.value)}>
            <option value="100">100% (full)</option>
            <option value="80">80%</option>
            <option value="66">⅔ (restricted)</option>
            <option value="50">50%</option>
          </select>
        </div>
        {neonate && (
          <div><span style={lbl}>Newborn ml/kg/day</span><input type="number" min={0} className="form-control" value={neoMlPerKg} onChange={(e) => setNeoMlPerKg(e.target.value)} placeholder={`auto (day ${(age?.totalDays ?? 0) + 1})`} /></div>
        )}
        <div>
          <span style={lbl}>Dehydration</span>
          <select className="form-control" value={dehydration} onChange={(e) => setDehydration(e.target.value)}>
            <option value="0">None</option>
            <option value="5">5% (some)</option>
            <option value="10">10% (severe)</option>
          </select>
        </div>
        <div>
          <span style={lbl}>Giving set</span>
          <select className="form-control" value={dropFactor} onChange={(e) => setDropFactor(e.target.value)}>
            <option value="60">Burette (60 drops/ml)</option>
            <option value="20">Standard (20 drops/ml)</option>
            <option value="15">Blood set (15 drops/ml)</option>
          </select>
        </div>
      </div>

      {!ok ? (
        <div style={{ color: "var(--amber-400)" }}>Enter the child&apos;s weight.</div>
      ) : plan && (
        <div style={{ display: "grid", gap: 10 }}>
          <div style={{ padding: "10px 12px", borderRadius: "var(--radius-md)", border: "1px solid var(--border-color)" }}>
            <div style={{ fontWeight: 700, marginBottom: 2 }}>Maintenance{plan.method === "NEONATAL" ? ` (newborn, day ${(age?.totalDays ?? 0) + 1} of life)` : " (Holliday–Segar)"}</div>
            <div><strong style={{ fontSize: "1.1rem" }}>{plan.mlPerHour} ml/h</strong> · {plan.mlPerDay} ml/24 h · {plan.mlPerKgPerDay} ml/kg/day · {dropsPerMinute(plan.mlPerHour, df)} drops/min</div>
            {plan.capped && <div style={{ color: "var(--amber-400)" }}>Capped at the adult maintenance volume (2.5 L/day).</div>}
            {deficit > 0 && (
              <div style={{ marginTop: 4 }}>
                + {dehydration}% deficit <strong>{deficit} ml</strong> over 24 h ({deficitRate} ml/h) → total <strong>{totalRate} ml/h</strong> · {dropsPerMinute(totalRate, df)} drops/min
              </div>
            )}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 10 }}>
            <div style={{ padding: "10px 12px", borderRadius: "var(--radius-md)", border: "1px solid var(--border-color)" }}>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>Bolus</div>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <select className="form-control" style={{ width: 120, padding: "2px 6px" }} value={bolusMlPerKg} onChange={(e) => setBolusMlPerKg(e.target.value)}>
                  <option value="10">10 ml/kg</option>
                  <option value="20">20 ml/kg</option>
                </select>
                <span>= <strong>{bolus} ml</strong> 0.9% saline / Ringer&apos;s</span>
              </div>
              <div style={{ color: "var(--text-muted)", fontSize: "0.72rem", marginTop: 4 }}>Reassess after each bolus. Severe malnutrition: different regimen (slower, 15 ml/kg over 1 h).</div>
            </div>
            {planC && !neonate && (
              <div style={{ padding: "10px 12px", borderRadius: "var(--radius-md)", border: "1px solid var(--border-color)" }}>
                <div style={{ fontWeight: 700, marginBottom: 4 }}>WHO Plan C (severe dehydration)</div>
                <div>Ringer&apos;s lactate 100 ml/kg:</div>
                <div>1. <strong>{planC.first.ml} ml</strong> over {planC.first.hours === 0.5 ? "30 min" : "1 h"} ({planC.first.mlPerHour} ml/h)</div>
                <div>2. <strong>{planC.second.ml} ml</strong> over {planC.second.hours} h ({planC.second.mlPerHour} ml/h)</div>
              </div>
            )}
          </div>
          {onAddToPlan && (
            <div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onAddToPlan(maintenanceText)}>➕ Add maintenance regimen to the management plan</button>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 4 }}>{maintenanceText}</div>
            </div>
          )}
          {onPrescribe && (
            <div style={{ padding: "10px 12px", borderRadius: "var(--radius-md)", border: "1px solid var(--border-color)" }}>
              <div style={{ fontWeight: 700, marginBottom: 6 }}>Prescribe this fluid</div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <select className="form-control" style={{ flex: 1, minWidth: 220 }} value={prescribeDrugId} onChange={(e) => setPrescribeDrugId(e.target.value)}>
                  <option value="">Select the catalog fluid to order...</option>
                  {ivFluidCatalog.map((d) => (
                    <option key={d.id} value={d.id}>{d.brandName ? `${d.brandName} — ${d.genericName}` : d.genericName} {d.strength && `(${d.strength})`}</option>
                  ))}
                </select>
                <button type="button" className="btn btn-primary btn-sm" disabled={!prescribeDrugId} onClick={handlePrescribe}>
                  💉 Prescribe {totalMlPerDay} ml/24h, OD, IV
                </button>
              </div>
              <div style={{ color: "var(--text-muted)", fontSize: "0.72rem", marginTop: 4 }}>
                Adds a line to Drug Prescriptions below (review/adjust duration before submitting) and the worked-out rate to the management plan, for the nurse to reference when starting the bag.
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
