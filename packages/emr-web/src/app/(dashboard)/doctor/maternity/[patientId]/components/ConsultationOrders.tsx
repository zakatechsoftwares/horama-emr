

"use client";
import { useState, useEffect } from "react";
import { api } from "@/lib/api";
import { calculatePrescriptionQuantity } from "@/lib/prescriptionUtils";
import { SearchableSelect } from "@/components/SearchableSelect";

export function ConsultationOrders({ 
  rxLines, setRxLines, 
  invOrders, setInvOrders, 
  selectedProcedures, setSelectedProcedures, 
  admissionWardId, setAdmissionWardId 
}: any) {
  
  const [services, setServices] = useState<any[]>([]);
  const [pharmacyDrugs, setPharmacyDrugs] = useState<any[]>([]);
  const [wards, setWards] = useState<any[]>([]);
  const [currentProcId, setCurrentProcId] = useState("");

  useEffect(() => {
    api.get("/services").then((r) => setServices(r.data));
    api.get("/pharmacy/drugs").then((r) => setPharmacyDrugs(r.data));
    api.get("/wards").then((r) => setWards(r.data));
  }, []);

  const updateRxLine = (index: number, fields: any) => {
    setRxLines((prev: any) =>
      prev.map((line: any, j: number) => {
        if (j !== index) return line;
        const updated = { ...line, ...fields };
        const drug = pharmacyDrugs.find(d => d.id === updated.drugItemId);
        const combinedDose = `${updated.doseQty || ""} ${updated.doseUnit || ""}`.trim();
        const combinedDuration = `${updated.durationQty || ""} ${updated.durationUnit || ""}`.trim();
        updated.quantity = calculatePrescriptionQuantity(
          combinedDose,
          updated.frequency,
          combinedDuration,
          drug?.strength,
          drug?.form
        );
        return updated;
      })
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      
      {/* 1. Investigation Orders */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <h3 className="section-title" style={{ marginBottom: "16px" }}>Investigation Orders (Lab / Imaging)</h3>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem", marginBottom: 12 }}>
            <thead>
              <tr>
                {["Test / Scan", "Urgency", ""].map((h) => (
                  <th key={h} style={{ padding: "8px 10px", textAlign: "left", fontSize: "0.72rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase" }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {invOrders.map((inv: any, i: number) => (
                <tr key={i}>
                  <td style={{ padding: "6px 8px" }}>
                    <SearchableSelect className="form-control" value={inv.serviceId} onChange={(e) => {
                      const svc = services.find((s) => s.id === e.target.value);
                      setInvOrders((p: any) => p.map((x: any, j: number) => j === i ? { ...x, serviceId: e.target.value, serviceName: svc?.name || "" } : x));
                    }}>
                      <option value="">Select test or scan...</option>
                      {services.filter((s) => s.category === "LABORATORY" || s.category === "RADIOLOGY" || s.category === "ULTRASOUND").map((s) => (
                        <option key={s.id} value={s.id} disabled={invOrders.some((x: any, idx: number) => idx !== i && x.serviceId === s.id)}>{s.name} {s.price ? `— ₦${Number(s.price).toLocaleString()}` : ""}</option>
                      ))}
                    </SearchableSelect>
                  </td>
                  <td style={{ padding: "6px 8px", width: 160 }}>
                    <SearchableSelect className="form-control" value={inv.urgency} onChange={(e) => setInvOrders((p: any) => p.map((x: any, j: number) => j === i ? { ...x, urgency: e.target.value } : x))}>
                      <option value="ROUTINE">Routine</option>
                      <option value="URGENT">Urgent</option>
                      <option value="STAT">STAT</option>
                    </SearchableSelect>
                  </td>
                  <td style={{ padding: "6px 8px", width: 50 }}>
                    {invOrders.length > 0 && <button type="button" className="btn btn-danger btn-sm" onClick={() => setInvOrders((p: any) => p.filter((_: any, j: number) => j !== i))}>✕</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setInvOrders((p: any) => [...p, { serviceId: "", serviceName: "", urgency: "ROUTINE" }])}>+ Add Test</button>
      </div>

      {/* 2. Drug Prescriptions */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <h3 className="section-title" style={{ marginBottom: "16px" }}>Drug Prescriptions</h3>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}>
            <thead>
              <tr>
                {["Drug Name", "Dose", "Frequency", "Duration", "Route", ""].map((h) => (
                  <th key={h} style={{ padding: "8px 10px", textAlign: "left", fontSize: "0.72rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase" }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rxLines.map((line: any, i: number) => {
                const selectedDrug = pharmacyDrugs.find(d => d.id === line.drugItemId);
                return (
                  <tr key={i}>
                    <td style={{ padding: "6px 8px" }}>
                      <SearchableSelect
                        className="form-control"
                        value={line.drugItemId}
                        style={selectedDrug?.isNearExpiry ? { color: "#dc2626", fontWeight: "bold", borderColor: "#ef4444" } : undefined}
                        onChange={(e) => {
                          const drug = pharmacyDrugs.find(d => d.id === e.target.value);
                          updateRxLine(i, { drugItemId: e.target.value, drugName: drug?.genericName || "" });
                        }}
                      >
                        <option value="">Select drug...</option>
                        {pharmacyDrugs.map(drug => (
                          <option
                            key={drug.id}
                            value={drug.id}
                            disabled={rxLines.some((x: any, idx: number) => idx !== i && x.drugItemId === drug.id)}
                            style={(drug as any).isNearExpiry ? { color: "#dc2626", fontWeight: "bold" } : undefined}
                          >
                            {(drug as any).isNearExpiry ? "⚠️ [NEAR EXPIRY] " : ""}
                            {drug.genericName}{drug.brandName ? ` · ${drug.brandName}` : ""} {drug.strength && `(${drug.strength})`}
                          </option>
                        ))}
                      </SearchableSelect>
                      {selectedDrug?.isNearExpiry && (
                        <div style={{ color: "#dc2626", fontSize: "0.72rem", fontWeight: "bold", marginTop: 2 }}>
                          ⚠️ Near Expiry Drug Selected
                        </div>
                      )}
                    </td>
                  <td style={{ padding: "6px 8px" }}>
                    <div style={{ display: "flex", gap: 6 }}>
                      <input
                        type="number"
                        className="form-control"
                        value={line.doseQty}
                        onChange={(e) => updateRxLine(i, { doseQty: e.target.value })}
                        placeholder="e.g. 2 or 500"
                        style={{ flex: 1, minWidth: 60 }}
                      />
                      <SearchableSelect
                        className="form-control"
                        value={line.doseUnit}
                        onChange={(e) => updateRxLine(i, { doseUnit: e.target.value })}
                        style={{ width: 90, flexShrink: 0 }}
                      >
                        {["mg", "g", "ml", "IU", "tablet", "capsule", "sachets", "ampoules", "vials", "puffs", "drops", "bags"].map((u) => (
                          <option key={u} value={u}>{u}</option>
                        ))}
                      </SearchableSelect>
                    </div>
                  </td>
                  <td style={{ padding: "6px 8px" }}>
                    <SearchableSelect className="form-control" value={line.frequency} onChange={(e) => updateRxLine(i, { frequency: e.target.value })}>
                      <option value="">Select...</option>
                      <option value="STAT">STAT (Once)</option>
                      <option value="OD">OD (Daily)</option>
                      <option value="BD">BD (Twice daily)</option>
                      <option value="TDS">TDS (Thrice daily)</option>
                      <option value="QDS">QDS (Four times daily)</option>
                      <option value="PRN">PRN (As needed)</option>
                    </SearchableSelect>
                  </td>
                  <td style={{ padding: "6px 8px" }}>
                    <div style={{ display: "flex", gap: 6 }}>
                      <input
                        type="number"
                        className="form-control"
                        value={line.durationQty}
                        onChange={(e) => updateRxLine(i, { durationQty: e.target.value })}
                        placeholder="5"
                        style={{ flex: 1, minWidth: 50 }}
                      />
                      <SearchableSelect
                        className="form-control"
                        value={line.durationUnit}
                        onChange={(e) => updateRxLine(i, { durationUnit: e.target.value })}
                        style={{ width: 85, flexShrink: 0 }}
                      >
                        <option value="days">days</option>
                        <option value="weeks">weeks</option>
                        <option value="months">months</option>
                        <option value="doses">doses</option>
                      </SearchableSelect>
                    </div>
                  </td>
                  <td style={{ padding: "6px 8px" }}>
                    <SearchableSelect className="form-control" value={line.route} onChange={(e) => updateRxLine(i, { route: e.target.value })}>
                      {["oral", "IV", "IM", "SC", "topical", "inhalation", "sublingual", "rectal", "vaginal"].map((r) => <option key={r} value={r}>{r}</option>)}
                    </SearchableSelect>
                  </td>
                  <td style={{ padding: "6px 8px" }}>
                    {rxLines.length > 0 && <button type="button" className="btn btn-danger btn-sm" onClick={() => setRxLines((p: any) => p.filter((_: any, j: number) => j !== i))}>✕</button>}
                  </td>
                </tr>
              );
            })}
            </tbody>
          </table>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 12 }} onClick={() => setRxLines((p: any) => [...p, { drugItemId: "", drugName: "", doseQty: "", doseUnit: "mg", frequency: "", durationQty: "", durationUnit: "days", quantity: 1, route: "oral" }])}>+ Add Drug</button>
      </div>

      {/* 3. Procedures */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <h3 className="section-title" style={{ marginBottom: "16px" }}>Surgical Procedures</h3>
        <div style={{ display: "flex", gap: 12, marginBottom: 16 }}>
          <SearchableSelect className="form-control" value={currentProcId} onChange={(e) => setCurrentProcId(e.target.value)} style={{ flex: 1 }}>
            <option value="">Select a surgical procedure...</option>
            {services.filter(s => s.category === "SURGICAL_PROCEDURE" || s.category === "PROCEDURE" || s.category === "SURGICAL PROCEDURE").map(proc => (
              <option key={proc.id} value={proc.id}>
                {proc.name} {proc.price ? `— ₦${Number(proc.price).toLocaleString()}` : ""}
              </option>
            ))}
          </SearchableSelect>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              if (!currentProcId) return;
              const proc = services.find(s => s.id === currentProcId);
              if (proc && !selectedProcedures.some((p: any) => p.serviceId === proc.id)) {
                setSelectedProcedures([...selectedProcedures, { serviceId: proc.id, serviceName: proc.name }]);
              }
              setCurrentProcId("");
            }}
          >
            + Add Surgical Procedure
          </button>
        </div>

        {selectedProcedures.length > 0 && (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}>
              <thead>
                <tr style={{ borderBottom: "1px solid var(--border-color)" }}>
                  <th style={{ padding: "8px 10px", textAlign: "left", color: "var(--text-muted)" }}>Procedure Name</th>
                  <th style={{ padding: "8px 10px", width: 50 }}></th>
                </tr>
              </thead>
              <tbody>
                {selectedProcedures.map((proc: any) => (
                  <tr key={proc.serviceId} style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
                    <td style={{ padding: "8px 10px" }}>{proc.serviceName}</td>
                    <td style={{ padding: "8px 10px", textAlign: "center" }}>
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => setSelectedProcedures(selectedProcedures.filter((p: any) => p.serviceId !== proc.serviceId))}>✕</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 4. Admissions */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <h3 className="section-title" style={{ marginBottom: "16px" }}>Inpatient Admission</h3>
        <div style={{ padding: "16px", background: "rgba(26,94,140,0.05)", borderRadius: "var(--radius-md)", border: "1px dashed var(--teal-500)" }}>
          <label className="form-label" style={{ color: "var(--teal-400)" }}>Admit Patient to Ward</label>
          <SearchableSelect className="form-control" value={admissionWardId} onChange={(e) => setAdmissionWardId(e.target.value)}>
            <option value="">-- Do not admit --</option>
            {wards.map((w: any) => (
              <option key={w.id} value={w.id}>
                {w.name}
                {w.service && (w.service.category === "WARD" || w.service.category === "AMENITY_WARD")
                  ? ` — ${w.service.name} (₦${Number(w.service.price).toLocaleString()})`
                  : ""}
              </option>
            ))}
          </SearchableSelect>
          <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 10, marginBottom: 0 }}>
            Selecting a ward generates an admission request and billing invoice.
          </p>
        </div>
      </div>

    </div>
  );
}
