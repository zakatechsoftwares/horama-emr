"use client";
import { useMemo, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { useQuery, useQueries, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { SearchableSelect } from "@/components/SearchableSelect";
import { getPacksNeeded } from "@emr/shared";

interface PrescriptionLine {
  id: string;
  drugName: string;
  dose: string;
  frequency: string;
  duration: string;
  quantity: number;
  dispensedQty: number;
  route: string;
  notes: string | null;
  status: string;
  drugItem?: { id: string; unit?: string; baseUnit?: string | null; conversionFactor?: number | null; shopStock?: { quantity: number }; brandName?: string | null; form?: string | null; strength?: string | null };
  dispenses: { id: string; quantity: number; dispensedAt: string; batchNumber: string | null }[];
  isCleared?: boolean;
}

interface Prescription {
  id: string;
  status: string;
  notes: string | null;
  doctor?: { firstName: string; lastName: string };
  encounter: {
    patient: { firstName: string; lastName: string; hospitalNumber: string; paymentType: string; dateOfBirth: string | null };
    visitId: string | null;
  };
  lines: PrescriptionLine[];
}

const statusBadge: Record<string, string> = {
  PENDING: "badge-amber",
  PARTIAL: "badge-teal",
  DISPENSED: "badge-green",
};

function formLabel(f: string) {
  return f.split("_").map((w) => w.charAt(0) + w.slice(1).toLowerCase()).join(" ");
}

function drugDetails(drugItem?: { brandName?: string | null; form?: string | null; strength?: string | null }): string {
  if (!drugItem) return "";
  return [drugItem.brandName, drugItem.form ? formLabel(drugItem.form) : null, drugItem.strength]
    .filter(Boolean)
    .join(" · ");
}

export default function DispensePage() {
  const { rxId } = useParams<{ rxId: string }>();
  const router = useRouter();
  const qc = useQueryClient();

  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [batches, setBatches] = useState<Record<string, string>>({});
  const [dispensing, setDispensing] = useState<Record<string, boolean>>({});
  const [dispensingAll, setDispensingAll] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");


  const { data: rx, isLoading } = useQuery<Prescription>({
    queryKey: ["prescription", rxId],
    queryFn: () => api.get(`/prescriptions/${rxId}`).then((r) => r.data),
  });

  // Batch numbers on record for each drug still awaiting dispensing, so the pharmacist
  // picks from what's actually been received rather than free-typing a batch number.
  // Keyed off a stable joined string (not the `rx` object) so a background refetch that
  // returns the same ids in a new object doesn't hand useQueries a new array identity —
  // that would restart every in-flight batch query before it ever resolves.
  const activeDrugItemIdsKey = (rx?.lines ?? [])
    .filter((l) => l.status !== "DISPENSED" && l.status !== "CANCELLED")
    .map((l) => l.drugItem?.id)
    .filter((id): id is string => !!id)
    .sort()
    .join(",");

  const activeDrugItemIds = useMemo(
    () => (activeDrugItemIdsKey ? Array.from(new Set(activeDrugItemIdsKey.split(","))) : []),
    [activeDrugItemIdsKey]
  );

  const batchQueries = useQueries({
    queries: activeDrugItemIds.map((drugItemId) => ({
      queryKey: ["drug-receipts", drugItemId],
      queryFn: () => api.get(`/pharmacy/receipts?drugItemId=${drugItemId}`).then((r) => r.data),
    })),
  });

  const batchOptionsByDrugId = useMemo(() => {
    const map: Record<string, { batchNumber: string; expiryDate: string | null }[]> = {};
    activeDrugItemIds.forEach((drugItemId, idx) => {
      const receipts: { batchNumber: string | null; expiryDate: string | null }[] = batchQueries[idx]?.data || [];
      const seen = new Set<string>();
      const options: { batchNumber: string; expiryDate: string | null }[] = [];
      for (const r of receipts) {
        if (r.batchNumber && !seen.has(r.batchNumber)) {
          seen.add(r.batchNumber);
          options.push({ batchNumber: r.batchNumber, expiryDate: r.expiryDate });
        }
      }
      map[drugItemId] = options;
    });
    return map;
  }, [activeDrugItemIds, batchQueries]);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["prescription", rxId] });
    qc.invalidateQueries({ queryKey: ["pharmacy-queue"] });
    qc.invalidateQueries({ queryKey: ["pharmacy-dashboard-mini"] });
  };

  const handleDispenseLine = async (line: PrescriptionLine) => {
    const packsNeeded = getPacksNeeded(line.quantity, line.drugItem?.conversionFactor ?? null);
    const remaining = packsNeeded - line.dispensedQty;
    const qty = quantities[line.id] ?? remaining;
    if (!qty || qty <= 0) return;

    setDispensing((p) => ({ ...p, [line.id]: true }));
    setError("");
    setSuccess("");
    try {
      await api.post("/pharmacy/dispense", {
        prescriptionLineId: line.id,
        quantity: qty,
        batchNumber: batches[line.id] || null,
      });
      setSuccess(`✅ Dispensed ${qty} ${line.drugItem?.baseUnit || "pack"}(s) of ${line.drugName}`);
      invalidate();
    } catch (err: any) {
      setError(err.response?.data?.error || "Failed to dispense");
    } finally {
      setDispensing((p) => ({ ...p, [line.id]: false }));
    }
  };

  const handleDispenseAll = async () => {
    setDispensingAll(true);
    setError("");
    setSuccess("");
    try {
      const res = await api.post("/pharmacy/dispense-all", { prescriptionId: rxId });
      if (res.data.errors?.length > 0) {
        setError(res.data.errors.join("; "));
      } else {
        setSuccess("✅ All drugs dispensed successfully!");
      }
      invalidate();
    } catch (err: any) {
      setError(err.response?.data?.error || "Failed to dispense all");
    } finally {
      setDispensingAll(false);
    }
  };

  if (isLoading || !rx) {
    return (
      <>
        <TopBar title="Dispense Prescription" />
        <div className="page-content" style={{ display: "flex", justifyContent: "center", paddingTop: 80 }}>
          <div style={{ color: "var(--text-muted)" }}>Loading prescription...</div>
        </div>
      </>
    );
  }

  const allDone = rx.lines.every((l) => l.status === "DISPENSED" || l.status === "CANCELLED");
  const pendingLines = rx.lines.filter((l) => l.status !== "DISPENSED" && l.status !== "CANCELLED");

  return (
    <>
      <TopBar
        title="Dispense Prescription"
        subtitle={`${rx.encounter.patient.firstName + ' ' + rx.encounter.patient.lastName} — ${rx.encounter.patient.hospitalNumber}`}
      />
      <div className="page-content">

        {/* Patient Info Card */}
        <div className="glass animate-fade-up" style={{ padding: "16px 24px", marginBottom: 20, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: "1.1rem" }}>{rx.encounter.patient.firstName + ' ' + rx.encounter.patient.lastName}</div>
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
              {rx.encounter.patient.hospitalNumber}
              {rx.doctor && <> · Prescribed by Dr. {(rx.doctor.firstName + ' ' + rx.doctor.lastName)}</>}
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span className={`badge ${rx.encounter.patient.paymentType === "INSURANCE" ? "badge-teal" : (rx.encounter.patient.paymentType === "FAMILY_DEFERRED" || rx.encounter.patient.paymentType === "CORPORATE_DEFERRED") ? "badge-amber" : "badge-slate"}`}>
              {rx.encounter.patient.paymentType.replace(/_/g, " ")}
            </span>
            <span className={`badge ${statusBadge[rx.status] || "badge-slate"}`}>RX: {rx.status}</span>
            {!allDone && (
              <button 
                className="btn btn-primary" 
                onClick={handleDispenseAll} 
                disabled={dispensingAll || !pendingLines.some(l => l.isCleared)}
              >
                {dispensingAll ? "Dispensing..." : "⚡ Dispense All Pending"}
              </button>
            )}
          </div>
        </div>

        {/* Messages */}
        {error && (
          <div style={{ padding: "12px 16px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-md)", color: "var(--red-400)", marginBottom: 16, fontSize: "0.875rem" }}>
            ⚠️ {error}
          </div>
        )}
        {success && (
          <div style={{ padding: "12px 16px", background: "rgba(34,197,94,0.1)", border: "1px solid rgba(34,197,94,0.2)", borderRadius: "var(--radius-md)", color: "var(--green-400)", marginBottom: 16, fontSize: "0.875rem" }}>
            {success}
          </div>
        )}
        {allDone && (
          <div style={{ padding: "16px 20px", background: "rgba(34,197,94,0.1)", border: "1px solid rgba(34,197,94,0.2)", borderRadius: "var(--radius-md)", color: "var(--green-400)", marginBottom: 16, fontWeight: 600 }}>
            ✅ All drugs have been fully dispensed for this prescription.
          </div>
        )}

        {/* Drug Lines */}
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {rx.lines.map((line) => {
            const packUnit = line.drugItem?.baseUnit || "pack";
            const packsNeeded = getPacksNeeded(line.quantity, line.drugItem?.conversionFactor ?? null);
            const remaining = packsNeeded - line.dispensedQty;
            const isDone = line.status === "DISPENSED";
            const isCancelled = line.status === "CANCELLED";
            const shopQty = line.drugItem?.shopStock?.quantity ?? null;
            const hasStock = shopQty === null || shopQty >= remaining;
            const batchOptions = line.drugItem?.id ? batchOptionsByDrugId[line.drugItem.id] || [] : [];

            return (
              <div
                key={line.id}
                className="glass animate-fade-up"
                style={{
                  padding: 20,
                  opacity: isDone || isCancelled ? 0.65 : 1,
                  border: isCancelled ? "1px solid rgba(239,68,68,0.3)" : isDone ? "1px solid rgba(34,197,94,0.25)" : !hasStock ? "1px solid rgba(239,68,68,0.3)" : "1px solid var(--border-color)",
                }}
              >
                {/* Drug header */}
                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: isDone ? 0 : 16 }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: "1rem", marginBottom: 4 }}>
                      {line.drugName}
                      {drugDetails(line.drugItem) && (
                        <span style={{ fontWeight: 400, color: "var(--text-muted)", fontSize: "0.85rem" }}> ({drugDetails(line.drugItem)})</span>
                      )}
                    </div>
                    <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                      {line.dose} · {line.frequency} · {line.duration} · {line.route}
                    </div>


                    <div style={{ display: "flex", gap: 16, marginTop: 8, fontSize: "0.82rem" }}>
                      <span>Ordered: <strong>{packsNeeded} {packUnit}(s)</strong> <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>({line.quantity} {line.drugItem?.unit || "unit"}s prescribed)</span></span>
                      <span>Dispensed: <strong style={{ color: "var(--teal-400)" }}>{line.dispensedQty} {packUnit}(s)</strong></span>
                      <span>Remaining: <strong style={{ color: remaining > 0 ? "var(--amber-400)" : "var(--green-400)" }}>{remaining} {packUnit}(s)</strong></span>
                      {shopQty !== null && (
                        <span>In Stock: <strong style={{ color: shopQty < remaining ? "var(--red-400)" : "var(--green-400)" }}>{shopQty}</strong></span>
                      )}
                    </div>

                    {/* Dispense history */}
                    {line.dispenses.length > 0 && (
                      <div style={{ marginTop: 8, display: "flex", gap: 8, flexWrap: "wrap" }}>
                        {line.dispenses.map((d) => (
                          <span key={d.id} style={{ fontSize: "0.72rem", padding: "2px 8px", borderRadius: 20, background: "rgba(26,94,140,0.12)", color: "var(--teal-400)" }}>
                            {d.quantity} dispensed {new Date(d.dispensedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                            {d.batchNumber && ` · Batch: ${d.batchNumber}`}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <span className={`badge ${statusBadge[line.status] || "badge-slate"}`}>{line.status}</span>
                </div>

                {/* Dispense form */}
                {isCancelled && (
                  <div style={{ padding: "8px 12px", background: "rgba(239,68,68,0.1)", borderRadius: "var(--radius-sm)", color: "var(--red-400)", fontSize: "0.82rem", fontWeight: 600 }}>
                    🚫 Discontinued — cannot be dispensed
                  </div>
                )}
                {!line.isCleared && !isDone && !isCancelled && (
                  <div style={{ padding: "8px 12px", background: "rgba(245,158,11,0.1)", borderRadius: "var(--radius-sm)", color: "var(--amber-500)", fontSize: "0.82rem", fontWeight: 600, marginBottom: 12 }}>
                    ⏳ Pending Payment / HMO Authorization — cannot be dispensed yet.
                  </div>
                )}
                {!isDone && !isCancelled && line.isCleared && (
                  <>
                    {!hasStock && (
                      <div style={{ padding: "8px 12px", background: "rgba(239,68,68,0.1)", borderRadius: "var(--radius-sm)", color: "var(--red-400)", fontSize: "0.78rem", marginBottom: 12 }}>
                        ⚠️ Insufficient shop stock ({shopQty} {packUnit}(s) available, {remaining} needed). Transfer from store first.
                      </div>
                    )}
                    <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "100px 1fr auto", gap: 12, alignItems: "flex-end" }}>
                      <div>
                        <label className="form-label">Qty ({packUnit}s)</label>
                        <input
                          type="number"
                          className="form-control"
                          value={quantities[line.id] ?? remaining}
                          onChange={(e) => setQuantities((p) => ({ ...p, [line.id]: parseInt(e.target.value) || 0 }))}
                          min={1}
                          max={remaining}
                        />
                      </div>
                      <div>
                        <label className="form-label">Batch No. <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>(optional)</span></label>
                        <SearchableSelect
                          className="form-control"
                          value={batches[line.id] || ""}
                          onChange={(e) => setBatches((p) => ({ ...p, [line.id]: e.target.value }))}
                        >
                          <option value="">— No batch selected —</option>
                          {batchOptions.map((b) => (
                            <option key={b.batchNumber} value={b.batchNumber}>
                              {b.batchNumber}{b.expiryDate ? ` (exp. ${new Date(b.expiryDate).toLocaleDateString()})` : ""}
                            </option>
                          ))}
                        </SearchableSelect>
                        {batchOptions.length === 0 && (
                          <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 4 }}>No batches on record for this drug</div>
                        )}
                      </div>
                      <button
                        className="btn btn-primary"
                        onClick={() => handleDispenseLine(line)}
                        disabled={dispensing[line.id] || !hasStock}
                      >
                        {dispensing[line.id] ? "..." : "💊 Dispense"}
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>

        <div style={{ marginTop: 24, display: "flex", gap: 12 }}>
          <button className="btn btn-secondary btn-lg" onClick={() => router.push("/pharmacy")}>← Back to Queue</button>
        </div>
      </div>
    </>
  );
}
