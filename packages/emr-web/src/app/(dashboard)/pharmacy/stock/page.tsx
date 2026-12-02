"use client";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import Link from "next/link";
import { useAuthStore } from "@/store/authStore";
import { UserRole } from "@emr/shared";
import toast from "react-hot-toast";
import { SearchableSelect } from "@/components/SearchableSelect";
import { matchesSearch } from "@/lib/search";

interface Drug {
  id: string;
  sku: string | null;
  genericName: string;
  brandName: string | null;
  manufacturer: string | null;
  form: string;
  strength: string | null;
  unit: string;
  baseUnit?: string | null;
  conversionFactor?: number | null;
  minimumStock: number;
  sellingPrice: string | null;
  category: string | null;
  isActive: boolean;
  requiresLoadingDose: boolean;
  paedDoseMgPerKg?: number | null;
  paedMaxDoseMg?: number | null;
  shopStock?: { quantity: number };
  storeStock?: { quantity: number };
  strengthValue?: string;
  strengthUnit?: string;
}

const DRUG_FORMS = ["TABLET", "CAPSULE", "SYRUP", "SUSPENSION", "INJECTION", "IV_FLUID", "CREAM", "OINTMENT", "DROPS", "INHALER", "SUPPOSITORY", "SACHET", "PATCH", "CONSUMABLE", "OTHER"];
const DRUG_CATEGORIES = ["Antibiotic", "Analgesic / Antipyretic", "Antihypertensive", "Antidiabetic", "Antimalarial", "Antiretroviral", "Antifungal", "Antiparasitic", "Antifibrinolytic", "Anticoagulant", "Antigout", "Cardiovascular", "Respiratory", "Gastrointestinal", "Neurological", "Hormonal", "Vitamin / Supplement", "IV Fluid", "Consumable / Supply", "Other"];
const DRUG_UNITS = ["tablet", "capsule", "card", "pack", "vial", "ampoule", "bottle", "sachet", "tube", "bag", "ml", "g", "mg", "patch", "puffs", "device", "suppository", "pessary", "Rx course"];
const STRENGTH_UNITS = ["%", "g", "g/ampoule", "g/bottle", "g/ml", "g/vial", "IU", "IU/ml", "mcg", "mcg/ml", "mg", "mg/ampoule", "mg/bottle", "mg/capsule", "mg/ml", "mg/tablet", "mg/vial", "ml", "ml/bottle", "mmol", "mmol/L"];
// Forms the prescribing-quantity calculation (calculatePrescriptionQuantity) recognizes as
// "dispense the whole container regardless of dose" — quantity is always 1 for these, so a
// liquid-style strength (e.g. "2mg/5ml") only matters if the form is one of these.
const LIQUID_FORMS = ["SYRUP", "SUSPENSION", "DROPS", "CREAM", "OINTMENT", "INHALER"];
const isVolumeStrengthUnit = (u: string) => /\/(ml|bottle)$/i.test(u || "");
const looksLiquidButFormIsnt = (strengthText: string, form: string) =>
  /\/(ml|bottle)\b/i.test(strengthText || "") && !LIQUID_FORMS.includes(form);

function formLabel(f: string) {
  return f.split("_").map((w) => w.charAt(0) + w.slice(1).toLowerCase()).join(" ");
}

function ModalOverlay({ children }: { children: React.ReactNode }) {
  return (
    <div className="modal-backdrop">
      {children}
    </div>
  );
}

export default function PharmacyStockPage() {
  const qc = useQueryClient();
  const { user } = useAuthStore();
  const isTech = user?.role === UserRole.PHARMACY_TECH;
  const searchParams = useSearchParams();
  const highlightDrugId = searchParams.get("drugId");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [hideInactive, setHideInactive] = useState(false);
  const [highlightedRowId, setHighlightedRowId] = useState<string | null>(null);
  const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({});
  const handledHighlightIdRef = useRef<string | null>(null);

  // Modal states
  const [showAddDrug, setShowAddDrug] = useState(false);
  const [editDrug, setEditDrug] = useState<Drug | null>(null);
  const [receiveDrug, setReceiveDrug] = useState<Drug | null>(null);
  const [transferDrug, setTransferDrug] = useState<Drug | null>(null);
  const [deleteDrug, setDeleteDrug] = useState<Drug | null>(null);
  const [editItem, setEditItem] = useState<any>(null);

  // Form states
  const [drugForm, setDrugForm] = useState({ sku: "", genericName: "", brandName: "", manufacturer: "", form: "TABLET", strengthValue: "", strengthUnit: "mg", strengthPerVolume: "", unit: "", baseUnit: "tablet", conversionFactor: "", minimumStock: "10", sellingPrice: "", category: "", requiresLoadingDose: false, paedDoseMgPerKg: "", paedMaxDoseMg: "" });
  const [receiveForm, setReceiveForm] = useState({ 
    quantity: "", batchNumber: "", expiryDate: "", unitCost: "", supplier: "", supplierBankCode: "", supplierAccountNumber: ""
  });
  const [batchList, setBatchList] = useState<Array<{ batchNumber: string; expiryDate: string; quantity: string }>>([
    { batchNumber: "", expiryDate: "", quantity: "" }
  ]);
  const [transferQty, setTransferQty] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [verifiedName, setVerifiedName] = useState<string | null>(null);

  const verifyMutation = useMutation({
    mutationFn: (data: any) => api.post(`/finance/payroll/validate-account`, data).then(r => r.data),
    onSuccess: (data) => {
      setVerifiedName(data.accountName);
      toast.success("Account verified successfully!");
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.error || "Failed to verify account");
      setVerifiedName(null);
    }
  });

  interface EditStoreBatch {
    id?: string | null;
    batchNumber: string;
    expiryDate: string;
    quantity: string;
    unitCost: string;
    supplier: string;
  }

  const [editStoreDrug, setEditStoreDrug] = useState<Drug | null>(null);
  const [editStoreBatches, setEditStoreBatches] = useState<EditStoreBatch[]>([]);
  const [loadingStoreBatches, setLoadingStoreBatches] = useState(false);

  interface StoreBatch {
    id: string;
    batchNumber: string | null;
    expiryDate: string | null;
    quantity: number;
  }
  interface Disposal {
    id: string;
    batchNumber: string | null;
    expiryDate: string | null;
    quantity: number;
    reason: string;
    disposedAt: string;
    disposedBy?: { firstName: string; lastName: string };
  }

  // Deliberately its own state/flow — not the "Edit Store Record & Batches" modal above,
  // which is temporary and will be removed later. This is the durable, audited path.
  const [disposeDrug, setDisposeDrug] = useState<Drug | null>(null);
  const [disposeBatches, setDisposeBatches] = useState<StoreBatch[]>([]);
  const [disposeHistory, setDisposeHistory] = useState<Disposal[]>([]);
  const [loadingDisposeData, setLoadingDisposeData] = useState(false);
  const [selectedBatchId, setSelectedBatchId] = useState("");
  const [disposeQty, setDisposeQty] = useState("");
  const [disposeReason, setDisposeReason] = useState("");
  const [disposing, setDisposing] = useState(false);

  const batchExpiryInfo = (expiryDate: string | null) => {
    if (!expiryDate) return null;
    const days = Math.ceil((new Date(expiryDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
    if (days < 0) return { label: `Expired ${Math.abs(days)}d ago`, color: "var(--red-500)" };
    if (days <= 30) return { label: `Expires in ${days}d`, color: "var(--amber-400)" };
    return { label: `Expires ${new Date(expiryDate).toLocaleDateString("en-GB")}`, color: "var(--text-muted)" };
  };

  const openDisposeModal = async (drug: Drug) => {
    setDisposeDrug(drug);
    setSelectedBatchId("");
    setDisposeQty("");
    setDisposeReason("");
    setActionError("");
    setLoadingDisposeData(true);
    try {
      const [receiptsRes, historyRes] = await Promise.all([
        api.get(`/pharmacy/receipts?drugItemId=${drug.id}`),
        api.get(`/pharmacy/disposals?drugItemId=${drug.id}`),
      ]);
      setDisposeBatches(receiptsRes.data || []);
      setDisposeHistory(historyRes.data || []);
    } catch {
      setDisposeBatches([]);
      setDisposeHistory([]);
    } finally {
      setLoadingDisposeData(false);
    }
  };

  const selectedBatch = disposeBatches.find((b) => b.id === selectedBatchId) || null;

  const handleDispose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBatch) return;
    setDisposing(true);
    setActionError("");
    try {
      await api.post("/pharmacy/disposals", {
        stockReceiptId: selectedBatch.id,
        quantity: parseInt(disposeQty, 10),
        reason: disposeReason.trim(),
      });
      toast.success("Batch disposal recorded.");
      qc.invalidateQueries({ queryKey: ["pharmacy-drugs-all"] });
      qc.invalidateQueries({ queryKey: ["pharmacy-alerts"] });
      setDisposeDrug(null);
    } catch (err: any) {
      setActionError(err.response?.data?.error || "Failed to record disposal");
    } finally {
      setDisposing(false);
    }
  };

  const openEditStoreRecord = async (drug: Drug) => {
    setEditStoreDrug(drug);
    setActionError("");
    setLoadingStoreBatches(true);
    try {
      const res = await api.get(`/pharmacy/receipts?drugItemId=${drug.id}`);
      const receipts: any[] = res.data || [];
      if (receipts.length > 0) {
        setEditStoreBatches(
          receipts.map((rc) => ({
            id: rc.id,
            batchNumber: rc.batchNumber || "",
            expiryDate: rc.expiryDate ? new Date(rc.expiryDate).toISOString().split("T")[0] : "",
            quantity: String(rc.quantity || 0),
            unitCost: rc.unitCost ? String(rc.unitCost) : "",
            supplier: rc.supplier || "",
          }))
        );
      } else {
        setEditStoreBatches([
          {
            id: null,
            batchNumber: "",
            expiryDate: "",
            quantity: String(drug.storeStock?.quantity || 0),
            unitCost: "",
            supplier: "",
          },
        ]);
      }
    } catch {
      setEditStoreBatches([
        {
          id: null,
          batchNumber: "",
          expiryDate: "",
          quantity: String(drug.storeStock?.quantity || 0),
          unitCost: "",
          supplier: "",
        },
      ]);
    } finally {
      setLoadingStoreBatches(false);
    }
  };

  const handleSaveStoreRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editStoreDrug) return;

    for (let i = 0; i < editStoreBatches.length; i++) {
      const b = editStoreBatches[i];
      if (!b.batchNumber.trim() || !b.expiryDate || !b.quantity || parseInt(b.quantity, 10) <= 0) {
        setActionError(`Please fill in Batch Number, Expiry Date, and a valid Quantity (>0) for Batch #${i + 1}.`);
        return;
      }
    }

    setActionLoading(true);
    setActionError("");
    try {
      await api.put("/pharmacy/store-records", {
        drugItemId: editStoreDrug.id,
        batches: editStoreBatches,
      });
      toast.success("Store stock record updated successfully!");
      setEditStoreDrug(null);
      qc.invalidateQueries({ queryKey: ["pharmacy-drugs-all"] });
    } catch (err: any) {
      setActionError(err.response?.data?.error || "Failed to update store record");
    } finally {
      setActionLoading(false);
    }
  };

  const handleVerify = () => {
    if (!receiveForm.supplierBankCode || !receiveForm.supplierAccountNumber) {
      return toast.error("Please select a bank and enter account number");
    }
    verifyMutation.mutate({ bankName: receiveForm.supplierBankCode, accountNumber: receiveForm.supplierAccountNumber });
  };


  const { data: drugs = [], refetch } = useQuery<Drug[]>({
    queryKey: ["pharmacy-drugs-all"],
    queryFn: () => api.get("/pharmacy/drugs/all").then((r) => r.data),
    refetchInterval: 30_000,
  });

  const { data: alerts = [] } = useQuery<{id:string, alertType:string, drugItem: any, message: string}[]>({
    queryKey: ["pharmacy-alerts"],
    queryFn: () => api.get("/pharmacy/alerts").then(r => r.data),
  });

  const nearExpiryAlerts = alerts.filter(a => a.alertType === "NEAR_EXPIRY");

  const filtered = drugs.filter((d) => {
    if (hideInactive && !d.isActive) return false;
    if (categoryFilter !== "ALL" && d.category !== categoryFilter) return false;
    if (search) {
      return matchesSearch(search, d.genericName, d.brandName);
    }
    return true;
  });

  // Arriving from a Stock Alert link (?drugId=...): clear any filters that
  // would hide the target drug, scroll it into view, and flash-highlight the
  // row so it's obvious which one the alert was about.
  useEffect(() => {
    if (!highlightDrugId || drugs.length === 0) return;
    if (handledHighlightIdRef.current === highlightDrugId) return;
    const target = drugs.find((d) => d.id === highlightDrugId);
    if (!target) return;
    handledHighlightIdRef.current = highlightDrugId;

    if (!target.isActive) setHideInactive(false);
    if (categoryFilter !== "ALL" && target.category !== categoryFilter) setCategoryFilter("ALL");
    if (search) setSearch("");

    setHighlightedRowId(highlightDrugId);
    const scrollTimer = setTimeout(() => {
      rowRefs.current[highlightDrugId]?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 50);
    const clearTimer = setTimeout(() => setHighlightedRowId(null), 3000);
    return () => {
      clearTimeout(scrollTimer);
      clearTimeout(clearTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightDrugId, drugs]);

  const stockColor = (d: Drug) => {
    const total = (d.shopStock?.quantity || 0) + (d.storeStock?.quantity || 0);
    if (total <= d.minimumStock) return "var(--red-400)";
    if (total <= d.minimumStock * 2) return "var(--amber-400)";
    return "var(--green-400)";
  };

  const resetAction = () => {
    setActionError("");
    setActionLoading(false);
    setVerifiedName(null);
  };

  const handleAddDrug = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionLoading(true);
    setActionError("");
    try {
      const strengthUnitFinal = drugForm.strengthPerVolume && isVolumeStrengthUnit(drugForm.strengthUnit)
        ? `${drugForm.strengthUnit.replace(/\/(ml|bottle)$/i, "")}/${drugForm.strengthPerVolume}${drugForm.strengthUnit.match(/\/(ml|bottle)$/i)![1]}`
        : drugForm.strengthUnit;
      await api.post("/pharmacy/drugs", {
        ...drugForm,
        strength: drugForm.strengthValue ? `${drugForm.strengthValue}${strengthUnitFinal}` : null,
        minimumStock: parseInt(drugForm.minimumStock),
        sellingPrice: drugForm.sellingPrice || null
      });
      qc.invalidateQueries({ queryKey: ["pharmacy-drugs-all"] });
      setShowAddDrug(false);
      setDrugForm({ sku: "", genericName: "", brandName: "", manufacturer: "", form: "TABLET", strengthValue: "", strengthUnit: "mg", strengthPerVolume: "", unit: "", baseUnit: "tablet", conversionFactor: "", minimumStock: "10", sellingPrice: "", category: "", requiresLoadingDose: false, paedDoseMgPerKg: "", paedMaxDoseMg: "" });
    } catch (err: any) { setActionError(err.response?.data?.error || "Failed to add drug"); }
    finally { setActionLoading(false); }
  };

  const handleEditDrug = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDrug) return;
    setActionLoading(true);
    setActionError("");
    try {
      const rawPrice = editDrug.sellingPrice !== undefined && editDrug.sellingPrice !== null && editDrug.sellingPrice !== ""
        ? parseFloat(String(editDrug.sellingPrice))
        : null;

      await api.patch(`/pharmacy/drugs/${editDrug.id}`, {
        sku: editDrug.sku || null,
        genericName: editDrug.genericName.trim(),
        brandName: editDrug.brandName || null,
        manufacturer: editDrug.manufacturer || null,
        form: editDrug.form,
        strength: editDrug.strength ? editDrug.strength.trim() : null,
        unit: editDrug.unit || editDrug.baseUnit,
        baseUnit: editDrug.baseUnit || null,
        conversionFactor: editDrug.conversionFactor !== undefined && editDrug.conversionFactor !== null ? parseFloat(String(editDrug.conversionFactor)) : null,
        minimumStock: editDrug.minimumStock !== undefined && editDrug.minimumStock !== null ? parseInt(String(editDrug.minimumStock), 10) : 10,
        sellingPrice: rawPrice !== null && !isNaN(rawPrice) ? rawPrice : null,
        category: editDrug.category || null,
        isActive: editDrug.isActive,
        requiresLoadingDose: editDrug.requiresLoadingDose,
        paedDoseMgPerKg: editDrug.paedDoseMgPerKg ?? null,
        paedMaxDoseMg: editDrug.paedMaxDoseMg ?? null,
      });

      toast.success("Drug details updated successfully!");
      setEditDrug(null);
      await refetch();
      qc.invalidateQueries({ queryKey: ["pharmacy-drugs-all"] });
    } catch (err: any) {
      setActionError(err.response?.data?.error || "Failed to update drug");
    } finally {
      setActionLoading(false);
    }
  };

  const handleReceive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receiveDrug) return;

    for (let i = 0; i < batchList.length; i++) {
      const b = batchList[i];
      if (!b.batchNumber.trim() || !b.expiryDate || !b.quantity || parseInt(b.quantity, 10) <= 0) {
        setActionError(`Please fill in valid Batch Number, Expiry Date, and Quantity (>0) for Batch #${i + 1}.`);
        return;
      }
    }

    setActionLoading(true);
    setActionError("");
    try {
      await api.post("/pharmacy/receive", {
        drugItemId: receiveDrug.id,
        unitCost: receiveForm.unitCost || null,
        supplier: receiveForm.supplier || null,
        supplierBankCode: receiveForm.supplierBankCode || null,
        supplierAccountNumber: receiveForm.supplierAccountNumber || null,
        batches: batchList.map((b) => ({
          batchNumber: b.batchNumber.trim(),
          expiryDate: b.expiryDate,
          quantity: parseInt(b.quantity, 10),
        })),
      });
      qc.invalidateQueries({ queryKey: ["pharmacy-drugs-all"] });
      setReceiveDrug(null);
      setReceiveForm({ quantity: "", batchNumber: "", expiryDate: "", unitCost: "", supplier: "", supplierBankCode: "", supplierAccountNumber: "" });
      setBatchList([{ batchNumber: "", expiryDate: "", quantity: "" }]);
    } catch (err: any) { setActionError(err.response?.data?.error || "Failed to receive stock"); }
    finally { setActionLoading(false); }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferDrug) return;
    setActionLoading(true);
    setActionError("");
    try {
      await api.post("/pharmacy/transfer", { drugItemId: transferDrug.id, quantity: parseInt(transferQty) });
      qc.invalidateQueries({ queryKey: ["pharmacy-drugs-all"] });
      setTransferDrug(null);
      setTransferQty("");
    } catch (err: any) { setActionError(err.response?.data?.error || "Failed to transfer stock"); }
    finally { setActionLoading(false); }
  };

  const handleDeleteDrug = async () => {
    if (!deleteDrug) return;
    setActionLoading(true);
    setActionError("");
    try {
      const res = await api.delete(`/pharmacy/drugs/${deleteDrug.id}`);
      toast.success(res.data.message || "Drug removed from formulary");
      qc.invalidateQueries({ queryKey: ["pharmacy-drugs-all"] });
      setDeleteDrug(null);
    } catch (err: any) {
      setActionError(err.response?.data?.error || "Failed to delete drug");
    } finally {
      setActionLoading(false);
    }
  };

    const setD = (f: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setDrugForm((p) => ({ ...p, [f]: e.target.value }));
  
    const criticalCount = filtered.filter((d) => d.isActive && (d.shopStock?.quantity || 0) <= d.minimumStock).length;

  return (
    <>
      <TopBar title="Stock Management" subtitle="Drug inventory & formulary" />
      <div className="page-content layout-full-height">
        <div className="sticky-stats-container">

        {nearExpiryAlerts.length > 0 && (
          <div style={{ padding: "16px 20px", background: "rgba(245,158,11,0.1)", borderLeft: "4px solid var(--amber-500)", borderRadius: "var(--radius-md)", marginBottom: 24, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div style={{ fontWeight: 700, color: "var(--amber-600)", marginBottom: 4 }}>⚠️ Expiry Warning (30 Days)</div>
              <div style={{ color: "var(--text-secondary)", fontSize: "0.9rem" }}>You have {nearExpiryAlerts.length} batch(es) expiring in the next 30 days.</div>
            </div>
            <Link href="/pharmacy/alerts" className="btn btn-secondary btn-sm" style={{ borderColor: "var(--amber-300)", color: "var(--amber-700)" }}>View Expiry List</Link>
          </div>
        )}

        {/* Stats */}
        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 12, marginBottom: 12 }}>
          {[
            { label: "Total Drugs", value: filtered.filter(d => d.isActive).length, color: "var(--teal-400)" },
            { label: "Critical Stock", value: criticalCount, color: criticalCount > 0 ? "var(--red-400)" : "var(--green-400)" },
            { label: "Total Shop Units", value: filtered.reduce((s, d) => s + (d.shopStock?.quantity || 0), 0).toLocaleString(), color: "var(--text-primary)" },
            { label: "Total Store Units", value: filtered.reduce((s, d) => s + (d.storeStock?.quantity || 0), 0).toLocaleString(), color: "var(--text-primary)" },
          ].map((stat) => (
            <div key={stat.label} className="glass animate-fade-up" style={{ padding: 12 }}>
              <div style={{ fontSize: "0.68rem", textTransform: "uppercase", fontWeight: 600, color: "var(--text-muted)", marginBottom: 4, letterSpacing: "0.06em" }}>{stat.label}</div>
              <div style={{ fontSize: "1.4rem", fontWeight: 800, color: stat.color }}>{stat.value}</div>
            </div>
          ))}
        </div>
        </div>

        {/* Add Drug Modal */}
        {showAddDrug && (
          <ModalOverlay>
            <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 620, padding: 28 }}>
              <h2 style={{ margin: "0 0 24px", fontSize: "1.125rem", fontWeight: 700 }}>Add Drug to Formulary</h2>
              {actionError && <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-md)", color: "var(--red-400)", marginBottom: 16, fontSize: "0.875rem" }}>⚠️ {actionError}</div>}
              <form onSubmit={handleAddDrug}>
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 14 }}>
                  <div style={{ gridColumn: "span 2" }}>
                    <label className="form-label">Generic Name *</label>
                    <input className="form-control" value={drugForm.genericName} onChange={setD("genericName")} required placeholder="e.g. Amoxicillin" />
                  </div>
                  <div>
                    <label className="form-label">Brand Name</label>
                    <input className="form-control" value={drugForm.brandName} onChange={setD("brandName")} placeholder="e.g. Amoxil" />
                  </div>
                  <div>
                    <label className="form-label">SKU No.</label>
                    <input className="form-control" value={drugForm.sku} onChange={setD("sku")} placeholder="e.g. SKU-HSH-001" />
                  </div>
                  <div>
                    <label className="form-label">Manufacturer</label>
                    <input className="form-control" value={drugForm.manufacturer} onChange={setD("manufacturer")} placeholder="e.g. GlaxoSmithKline" />
                  </div>
                  <div>
                    <label className="form-label">Category</label>
                    <SearchableSelect className="form-control" value={drugForm.category} onChange={setD("category")}>
                      <option value="">— Select —</option>
                      {DRUG_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </SearchableSelect>
                  </div>
                  <div>
                    <label className="form-label">Form *</label>
                    <SearchableSelect className="form-control" value={drugForm.form} onChange={setD("form")}>
                      {DRUG_FORMS.map((f) => <option key={f} value={f}>{formLabel(f)}</option>)}
                    </SearchableSelect>
                  </div>
                  <div>
                    <label className="form-label">Strength</label>
                    <div style={{ display: "flex", gap: 6 }}>
                      <input type="number" className="form-control" style={{ flex: 1 }} value={drugForm.strengthValue} onChange={setD("strengthValue")} placeholder="e.g. 500" step="any" />
                      <SearchableSelect className="form-control" style={{ width: 100 }} value={drugForm.strengthUnit} onChange={setD("strengthUnit")}>
                        {STRENGTH_UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                      </SearchableSelect>
                      {isVolumeStrengthUnit(drugForm.strengthUnit) && (
                        <>
                          <span style={{ alignSelf: "center", color: "var(--text-muted)", fontSize: "0.8rem" }}>per</span>
                          <input type="number" className="form-control" style={{ width: 64 }} value={drugForm.strengthPerVolume} onChange={setD("strengthPerVolume")} min={1} step="any" placeholder="1" title="Leave blank for 'per 1 ml/bottle'. Set to e.g. 5 for a syrup labelled '120mg/5ml'." />
                        </>
                      )}
                    </div>
                    {looksLiquidButFormIsnt(`${drugForm.strengthValue}${drugForm.strengthUnit}`, drugForm.form) && (
                      <div style={{ marginTop: 6, fontSize: "0.78rem", color: "var(--amber-500)" }}>
                        ⚠️ This strength looks like a liquid concentration, but Form is "{formLabel(drugForm.form)}" — if this is actually a syrup, suspension, drops, cream, ointment, or inhaler, set Form accordingly so it dispenses as one bottle/tube rather than a dose-calculated count.
                      </div>
                    )}
                  </div>
                  <div>
                    {/* "Dispensing Unit" saves to the baseUnit column and "Quantity per
                        Dispensing Unit" (below) saves to the unit column — intentionally
                        swapped from the field names, per the pharmacy team's convention:
                        baseUnit is the small patient-facing unit (e.g. tablet), unit is the
                        bulk/purchasing unit (e.g. pack) that baseUnit converts from via
                        conversionFactor. */}
                    <label className="form-label">Dispensing Unit *</label>
                    <SearchableSelect className="form-control" value={drugForm.baseUnit} onChange={setD("baseUnit")}>
                      {DRUG_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                    </SearchableSelect>
                  </div>
                  <div style={{ gridColumn: "span 2" }}>
                    <label className="form-label">Quantity per Dispensing Unit (e.g. 10 tablets)</label>
                    <div style={{ display: "flex", gap: 6 }}>
                      <input type="number" className="form-control" style={{ flex: 1 }} value={drugForm.conversionFactor || ""} onChange={setD("conversionFactor")} min={0} step="0.01" placeholder="Quantity" />
                      <SearchableSelect className="form-control" style={{ width: 120 }} value={drugForm.unit || ""} onChange={setD("unit")}>
                        <option value="">— Unit —</option>
                        {DRUG_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                      </SearchableSelect>
                    </div>
                  </div>
                  <div>
                    <label className="form-label">Minimum Stock</label>
                    <input type="number" className="form-control" value={drugForm.minimumStock} onChange={setD("minimumStock")} min={1} />
                  </div>
                  <div style={{ gridColumn: "span 2" }}>
                    <label className="form-label">Selling Price (₦ per dispensing unit) <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>— used for invoicing</span></label>
                    <input type="number" className="form-control" value={drugForm.sellingPrice} onChange={setD("sellingPrice")} placeholder="0.00" min={0} step="0.01" />
                  </div>
                  <div style={{ gridColumn: "span 2" }}>
                    <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                      <input type="checkbox" checked={drugForm.requiresLoadingDose} onChange={(e) => setDrugForm((p) => ({ ...p, requiresLoadingDose: e.target.checked }))} />
                      <span style={{ fontSize: "0.875rem" }}>Requires loading-dose schedule (e.g. artesunate: 0h, 12h, 24h then OD)</span>
                    </label>
                  </div>
                  <div style={{ gridColumn: "span 2", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, padding: 12, borderRadius: "var(--radius-md)", border: "1px dashed var(--border-color)" }}>
                    <div style={{ gridColumn: "span 2", fontSize: "0.78rem", color: "var(--text-muted)" }}>🧒 <strong>Children&apos;s dosing</strong> (optional) — used to suggest and check doses for patients under 16.</div>
                    <div>
                      <label className="form-label">Usual dose (mg/kg per dose)</label>
                      <input type="number" step="any" min={0} className="form-control" value={drugForm.paedDoseMgPerKg} onChange={(e) => setDrugForm((p) => ({ ...p, paedDoseMgPerKg: e.target.value }))} placeholder="e.g. 15" />
                    </div>
                    <div>
                      <label className="form-label">Maximum single dose (mg)</label>
                      <input type="number" step="any" min={0} className="form-control" value={drugForm.paedMaxDoseMg} onChange={(e) => setDrugForm((p) => ({ ...p, paedMaxDoseMg: e.target.value }))} placeholder="e.g. 1000" />
                    </div>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 10 }}>
                  <button type="submit" className="btn btn-primary" disabled={actionLoading}>{actionLoading ? "Adding..." : "✅ Add Drug"}</button>
                  <button type="button" className="btn btn-secondary" onClick={() => { setShowAddDrug(false); resetAction(); }}>Cancel</button>
                </div>
              </form>
            </div>
          </ModalOverlay>
        )}

        {/* Edit Drug Modal */}
        {editDrug && (
          <ModalOverlay>
            <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 520, padding: 28 }}>
              <h2 style={{ margin: "0 0 24px", fontSize: "1.125rem", fontWeight: 700 }}>Edit Drug: {editDrug.genericName}</h2>
              {actionError && <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-md)", color: "var(--red-400)", marginBottom: 16, fontSize: "0.875rem" }}>⚠️ {actionError}</div>}
              <form onSubmit={handleEditDrug}>
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 14 }}>
                  <div style={{ gridColumn: "span 2" }}>
                    <label className="form-label">Generic Name *</label>
                    <input className="form-control" value={editDrug.genericName} onChange={(e) => setEditDrug((p) => p ? { ...p, genericName: e.target.value } : p)} required />
                  </div>
                  <div>
                    <label className="form-label">Brand Name</label>
                    <input className="form-control" value={editDrug.brandName || ""} onChange={(e) => setEditDrug((p) => p ? { ...p, brandName: e.target.value } : p)} placeholder="Optional" />
                  </div>
                  <div>
                    <label className="form-label">Form *</label>
                    <SearchableSelect className="form-control" value={editDrug.form || "TABLET"} onChange={(e) => setEditDrug((p) => p ? { ...p, form: e.target.value } : p)} required>
                      {DRUG_FORMS.map((f) => <option key={f} value={f}>{formLabel(f)}</option>)}
                    </SearchableSelect>
                  </div>
                  <div>
                    <label className="form-label">Strength</label>
                    <input className="form-control" value={editDrug.strength || ""} onChange={(e) => setEditDrug((p) => p ? { ...p, strength: e.target.value } : p)} placeholder="e.g. 500mg, 120mg/5ml, or 10%" />
                    {looksLiquidButFormIsnt(editDrug.strength || "", editDrug.form) && (
                      <div style={{ marginTop: 6, fontSize: "0.78rem", color: "var(--amber-500)" }}>
                        ⚠️ This strength looks like a liquid concentration, but Form is "{formLabel(editDrug.form)}" — if this is actually a syrup, suspension, drops, cream, ointment, or inhaler, set Form accordingly so it dispenses as one bottle/tube rather than a dose-calculated count.
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="form-label">Dispensing Unit *</label>
                    <SearchableSelect className="form-control" value={editDrug.baseUnit || "tablet"} onChange={(e) => setEditDrug((p) => p ? { ...p, baseUnit: e.target.value } : p)} required>
                      {DRUG_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                    </SearchableSelect>
                  </div>
                  <div>
                    <label className="form-label">SKU No.</label>
                    <input className="form-control" value={editDrug.sku || ""} onChange={(e) => setEditDrug((p) => p ? { ...p, sku: e.target.value } : p)} />
                  </div>
                  <div>
                    <label className="form-label">Manufacturer</label>
                    <input className="form-control" value={editDrug.manufacturer || ""} onChange={(e) => setEditDrug((p) => p ? { ...p, manufacturer: e.target.value } : p)} />
                  </div>
                  <div>
                    <label className="form-label">Category</label>
                    <SearchableSelect className="form-control" value={editDrug.category || ""} onChange={(e) => setEditDrug((p) => p ? { ...p, category: e.target.value } : p)}>
                      <option value="">— None —</option>
                      {DRUG_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </SearchableSelect>
                  </div>
                  <div>
                    <label className="form-label">Minimum Stock</label>
                    <input type="number" className="form-control" value={editDrug.minimumStock} onChange={(e) => setEditDrug((p) => p ? { ...p, minimumStock: parseInt(e.target.value) || 0 } : p)} />
                  </div>
                  <div style={{ gridColumn: "span 2" }}>
                    <label className="form-label">Quantity per Dispensing Unit (e.g. 10 tablets)</label>
                    <div style={{ display: "flex", gap: 6 }}>
                      <input type="number" className="form-control" style={{ flex: 1 }} value={editDrug.conversionFactor || ""} onChange={(e) => setEditDrug((p) => p ? { ...p, conversionFactor: e.target.value ? parseFloat(e.target.value) : null } : p)} min={0} step="0.01" placeholder="Quantity" />
                      <SearchableSelect className="form-control" style={{ width: 120 }} value={editDrug.unit || ""} onChange={(e) => setEditDrug((p) => p ? { ...p, unit: e.target.value } : p)}>
                        <option value="">— Unit —</option>
                        {DRUG_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                      </SearchableSelect>
                    </div>
                  </div>
                  <div style={{ gridColumn: "span 2" }}>
                    <label className="form-label">Selling Price (₦ per dispensing unit) <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>— used for invoicing</span></label>
                    <input type="number" className="form-control" value={editDrug.sellingPrice || ""} onChange={(e) => setEditDrug((p) => p ? { ...p, sellingPrice: e.target.value } : p)} placeholder="0.00" step="0.01" />
                  </div>
                  <div style={{ gridColumn: "span 2" }}>
                    <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                      <input type="checkbox" checked={editDrug.isActive} onChange={(e) => setEditDrug((p) => p ? { ...p, isActive: e.target.checked } : p)} />
                      <span style={{ fontSize: "0.875rem" }}>Active in formulary</span>
                    </label>
                  </div>
                  <div style={{ gridColumn: "span 2" }}>
                    <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                      <input type="checkbox" checked={editDrug.requiresLoadingDose} onChange={(e) => setEditDrug((p) => p ? { ...p, requiresLoadingDose: e.target.checked } : p)} />
                      <span style={{ fontSize: "0.875rem" }}>Requires loading-dose schedule (e.g. artesunate: 0h, 12h, 24h then OD)</span>
                    </label>
                  </div>
                  <div style={{ gridColumn: "span 2", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, padding: 12, borderRadius: "var(--radius-md)", border: "1px dashed var(--border-color)" }}>
                    <div style={{ gridColumn: "span 2", fontSize: "0.78rem", color: "var(--text-muted)" }}>🧒 <strong>Children&apos;s dosing</strong> (optional) — used to suggest and check doses for patients under 16.</div>
                    <div>
                      <label className="form-label">Usual dose (mg/kg per dose)</label>
                      <input type="number" step="any" min={0} className="form-control" value={editDrug.paedDoseMgPerKg ?? ""} onChange={(e) => setEditDrug((p) => p ? { ...p, paedDoseMgPerKg: e.target.value === "" ? null : Number(e.target.value) } : p)} placeholder="e.g. 15" />
                    </div>
                    <div>
                      <label className="form-label">Maximum single dose (mg)</label>
                      <input type="number" step="any" min={0} className="form-control" value={editDrug.paedMaxDoseMg ?? ""} onChange={(e) => setEditDrug((p) => p ? { ...p, paedMaxDoseMg: e.target.value === "" ? null : Number(e.target.value) } : p)} placeholder="e.g. 1000" />
                    </div>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 10 }}>
                  <button type="submit" className="btn btn-primary" disabled={actionLoading}>{actionLoading ? "Saving..." : "💾 Save Changes"}</button>
                  <button type="button" className="btn btn-secondary" onClick={() => { setEditDrug(null); resetAction(); }}>Cancel</button>
                </div>
              </form>
            </div>
          </ModalOverlay>
        )}

        {/* Receive Stock Modal */}
        {receiveDrug && (
          <ModalOverlay>
            <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 680, padding: 28 }}>
              <h2 style={{ margin: "0 0 6px", fontSize: "1.125rem", fontWeight: 700 }}>Receive Stock (Multi-Batch Entry)</h2>
              <p style={{ margin: "0 0 20px", color: "var(--text-muted)", fontSize: "0.875rem" }}>
                {receiveDrug.genericName} {receiveDrug.strength} — Current Store Stock: <strong>{receiveDrug.storeStock?.quantity ?? 0} {receiveDrug.baseUnit || "dispensing unit"}(s)</strong>
              </p>
              {actionError && <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-md)", color: "var(--red-400)", marginBottom: 16, fontSize: "0.875rem" }}>⚠️ {actionError}</div>}
              <form onSubmit={handleReceive}>
                {/* Cost & Supplier Info */}
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 14, marginBottom: 16 }}>
                  <div>
                    <label className="form-label" title="Supplier purchase cost per dispensing unit">Purchase Cost (₦ per {receiveDrug.baseUnit || "dispensing unit"}) *</label>
                    <input type="number" className="form-control" value={receiveForm.unitCost} onChange={(e) => setReceiveForm((p) => ({ ...p, unitCost: e.target.value }))} required placeholder="e.g. 200.00" step="0.01" />
                    <span style={{ fontSize: "0.725rem", color: "var(--text-muted)" }}>Supplier purchase cost</span>
                  </div>
                  <div>
                    <label className="form-label" title="Set from the Edit Drug modal, not here">Retail Selling Price (₦ per {receiveDrug.baseUnit || "dispensing unit"})</label>
                    <input type="text" className="form-control" value={receiveDrug.sellingPrice ? `₦${Number(receiveDrug.sellingPrice).toLocaleString()}` : "Not set"} disabled />
                    <span style={{ fontSize: "0.725rem", color: "var(--text-muted)" }}>Edit this from the drug's catalog entry, not while receiving stock</span>
                  </div>
                  <div>
                    <label className="form-label">Supplier Name</label>
                    <input className="form-control" value={receiveForm.supplier} onChange={(e) => setReceiveForm((p) => ({ ...p, supplier: e.target.value }))} placeholder="Vendor name (optional)" />
                  </div>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                      <div>
                        <label className="form-label">Supplier Bank Name</label>
                        <SearchableSelect
                          className="form-control"
                          value={receiveForm.supplierBankCode}
                          onChange={(e) => {
                            setReceiveForm((p) => ({ ...p, supplierBankCode: e.target.value }));
                            setVerifiedName(null);
                          }}
                        >
                          <option value="">Select Bank...</option>
                          <option value="Access Bank">Access Bank</option>
                          <option value="Citibank">Citibank</option>
                          <option value="Ecobank">Ecobank</option>
                          <option value="FCMB">FCMB</option>
                          <option value="Fidelity Bank">Fidelity Bank</option>
                          <option value="First Bank">First Bank</option>
                          <option value="Globus Bank">Globus Bank</option>
                          <option value="GTBank">GTBank</option>
                          <option value="Heritage Bank">Heritage Bank</option>
                          <option value="Keystone Bank">Keystone Bank</option>
                          <option value="Kuda Bank">Kuda Bank</option>
                          <option value="Moniepoint">Moniepoint</option>
                          <option value="Opay">Opay</option>
                          <option value="Palmpay">Palmpay</option>
                          <option value="Polaris Bank">Polaris Bank</option>
                          <option value="PremiumTrust Bank">PremiumTrust Bank</option>
                          <option value="Providus Bank">Providus Bank</option>
                          <option value="Stanbic IBTC">Stanbic IBTC</option>
                          <option value="Standard Chartered">Standard Chartered</option>
                          <option value="Sterling Bank">Sterling Bank</option>
                          <option value="SunTrust Bank">SunTrust Bank</option>
                          <option value="Taj Bank">Taj Bank</option>
                          <option value="Titan Trust Bank">Titan Trust Bank</option>
                          <option value="UBA">UBA (United Bank for Africa)</option>
                          <option value="Union Bank">Union Bank</option>
                          <option value="Unity Bank">Unity Bank</option>
                          <option value="Wema Bank">Wema Bank</option>
                          <option value="Zenith Bank">Zenith Bank</option>
                        </SearchableSelect>
                      </div>
                      <div>
                        <label className="form-label">Supplier Account Number</label>
                        <div style={{ display: "flex", gap: 8 }}>
                          <input 
                            className="form-control" 
                            style={{ flex: 1 }}
                            value={receiveForm.supplierAccountNumber} 
                            onChange={(e) => {
                              setReceiveForm((p) => ({ ...p, supplierAccountNumber: e.target.value }));
                              setVerifiedName(null);
                            }} 
                            placeholder="10-digit account" 
                          />
                          <button 
                            type="button"
                            className="btn btn-secondary" 
                            onClick={handleVerify}
                            disabled={verifyMutation.isPending || !receiveForm.supplierBankCode || !receiveForm.supplierAccountNumber}
                          >
                            {verifyMutation.isPending ? "..." : "Verify"}
                          </button>
                        </div>
                        {verifiedName && <div style={{ fontSize: '0.8rem', color: 'var(--success-color)', marginTop: 4 }}>✓ {verifiedName}</div>}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Multi-Batch Section */}
                <div style={{ background: "rgba(0,0,0,0.15)", borderRadius: "var(--radius-md)", padding: 16, marginBottom: 20, border: "1px solid var(--border-color)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                    <h4 style={{ margin: 0, fontSize: "0.925rem", fontWeight: 700 }}>📦 Batches & Expiry Dates</h4>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setBatchList((prev) => [...prev, { batchNumber: "", expiryDate: "", quantity: "" }])}
                    >
                      + Add Another Batch
                    </button>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    {batchList.map((batch, index) => (
                      <div key={index} style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr auto", gap: 10, alignItems: "end", background: "rgba(255,255,255,0.03)", padding: 10, borderRadius: 6, border: "1px solid rgba(255,255,255,0.06)" }}>
                        <div>
                          <label className="form-label" style={{ fontSize: "0.75rem", marginBottom: 4 }}>Batch Number #{index + 1} *</label>
                          <input
                            className="form-control"
                            value={batch.batchNumber}
                            onChange={(e) => {
                              const updated = [...batchList];
                              updated[index].batchNumber = e.target.value;
                              setBatchList(updated);
                            }}
                            required
                            placeholder="e.g. BATCH-101"
                          />
                        </div>
                        <div>
                          <label className="form-label" style={{ fontSize: "0.75rem", marginBottom: 4 }}>Expiry Date *</label>
                          <input
                            type="date"
                            className="form-control"
                            value={batch.expiryDate}
                            onChange={(e) => {
                              const updated = [...batchList];
                              updated[index].expiryDate = e.target.value;
                              setBatchList(updated);
                            }}
                            required
                          />
                        </div>
                        <div>
                          <label className="form-label" style={{ fontSize: "0.75rem", marginBottom: 4 }}>Quantity ({receiveDrug.baseUnit || "dispensing unit"}s) *</label>
                          <input
                            type="number"
                            className="form-control"
                            value={batch.quantity}
                            onChange={(e) => {
                              const updated = [...batchList];
                              updated[index].quantity = e.target.value;
                              setBatchList(updated);
                            }}
                            required
                            min={1}
                            placeholder="e.g. 100"
                          />
                        </div>
                        {batchList.length > 1 && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            style={{ padding: "8px 12px" }}
                            onClick={() => setBatchList((prev) => prev.filter((_, i) => i !== index))}
                            title="Remove Batch"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  <div style={{ marginTop: 12, fontSize: "0.85rem", fontWeight: 700, textAlign: "right", color: "var(--teal-400)" }}>
                    Total Stock to Receive: {batchList.reduce((sum, b) => sum + (parseInt(b.quantity, 10) || 0), 0)} {receiveDrug.baseUnit || "dispensing unit"}(s)
                  </div>
                </div>

                <div style={{ display: "flex", gap: 10 }}>
                  <button type="submit" className="btn btn-primary" disabled={actionLoading}>{actionLoading ? "Receiving..." : "📦 Receive Batches to Store"}</button>
                  <button type="button" className="btn btn-secondary" onClick={() => { setReceiveDrug(null); resetAction(); }}>Cancel</button>
                </div>
              </form>
            </div>
          </ModalOverlay>
        )}

        {/* Transfer Modal */}
        {transferDrug && (
          <ModalOverlay>
            <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 380, padding: 28 }}>
              <h2 style={{ margin: "0 0 6px", fontSize: "1.125rem", fontWeight: 700 }}>Transfer to Shop</h2>
              <p style={{ margin: "0 0 20px", color: "var(--text-muted)", fontSize: "0.875rem" }}>
                {transferDrug.genericName} {transferDrug.strength}<br />
                Store: <strong>{transferDrug.storeStock?.quantity ?? 0}</strong> · Shop: <strong>{transferDrug.shopStock?.quantity ?? 0}</strong>
              </p>
              {actionError && <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-md)", color: "var(--red-400)", marginBottom: 16, fontSize: "0.875rem" }}>⚠️ {actionError}</div>}
              <form onSubmit={handleTransfer}>
                <div style={{ marginBottom: 16 }}>
                  <label className="form-label">Quantity to Transfer *</label>
                  <input type="number" className="form-control" value={transferQty} onChange={(e) => setTransferQty(e.target.value)} required min={1} max={transferDrug.storeStock?.quantity ?? 0} placeholder="e.g. 100" />
                  <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 4 }}>Max: {transferDrug.storeStock?.quantity ?? 0}</div>
                </div>
                <div style={{ display: "flex", gap: 10 }}>
                  <button type="submit" className="btn btn-primary" disabled={actionLoading}>{actionLoading ? "Transferring..." : "→ Transfer to Shop"}</button>
                  <button type="button" className="btn btn-secondary" onClick={() => { setTransferDrug(null); resetAction(); }}>Cancel</button>
                </div>
              </form>
            </div>
          </ModalOverlay>
        )}

        {/* Delete Drug Confirmation Modal */}
        {deleteDrug && (
          <ModalOverlay>
            <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 480, padding: 28, border: "1px solid rgba(239,68,68,0.3)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
                <span style={{ fontSize: "1.8rem" }}>⚠️</span>
                <div>
                  <h2 style={{ margin: 0, fontSize: "1.125rem", fontWeight: 700, color: "var(--red-400)" }}>Delete Drug from Formulary?</h2>
                  <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 2 }}>This action will remove the drug from the active formulary.</div>
                </div>
              </div>

              {actionError && (
                <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-md)", color: "var(--red-400)", marginBottom: 16, fontSize: "0.875rem" }}>
                  ⚠️ {actionError}
                </div>
              )}

              <div style={{ background: "rgba(255,255,255,0.03)", padding: 16, borderRadius: 8, border: "1px solid var(--border-color)", marginBottom: 20, fontSize: "0.875rem" }}>
                <div style={{ marginBottom: 6 }}><strong>Generic Name:</strong> {deleteDrug.genericName}</div>
                {deleteDrug.brandName && <div style={{ marginBottom: 6 }}><strong>Brand Name:</strong> {deleteDrug.brandName}</div>}
                <div style={{ marginBottom: 6 }}><strong>Form / Strength:</strong> {deleteDrug.form} {deleteDrug.strength ? `· ${deleteDrug.strength}` : ""}</div>
                <div><strong>Current Stock:</strong> Store: {deleteDrug.storeStock?.quantity ?? 0} | Shop: {deleteDrug.shopStock?.quantity ?? 0}</div>
              </div>

              <p style={{ fontSize: "0.85rem", color: "var(--text-secondary)", marginBottom: 24, lineHeight: 1.5 }}>
                Are you sure you want to delete <strong>{deleteDrug.genericName}</strong>? If this item has existing historical prescription transactions, it will be safely deactivated and archived to preserve medical audit records.
              </p>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 12 }}>
                <button type="button" className="btn btn-secondary" onClick={() => { setDeleteDrug(null); setActionError(""); }} disabled={actionLoading}>
                  Cancel
                </button>
                <button type="button" className="btn btn-danger" onClick={handleDeleteDrug} disabled={actionLoading} style={{ background: "var(--red-500)", color: "#fff", border: "none" }}>
                  {actionLoading ? "Deleting..." : "🗑️ Confirm Delete Drug"}
                </button>
              </div>
            </div>
          </ModalOverlay>
        )}

        {/* Dispose Expired/Damaged Batch Modal — independent of the Edit Store Record
            modal below (that one is temporary and slated for removal); this records a
            permanent, audited write-off instead of a silent quantity edit. */}
        {disposeDrug && (
          <ModalOverlay>
            <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 620, padding: 28 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                <h2 style={{ margin: 0, fontSize: "1.125rem", fontWeight: 700 }}>🚮 Dispose Batch: {disposeDrug.genericName}</h2>
                <button className="btn btn-secondary btn-sm" onClick={() => setDisposeDrug(null)}>✕ Close</button>
              </div>
              <p style={{ margin: "0 0 20px", color: "var(--text-muted)", fontSize: "0.875rem" }}>
                Store Quantity: <strong>{disposeDrug.storeStock?.quantity ?? 0} {disposeDrug.baseUnit || "dispensing unit"}(s)</strong>
              </p>

              {actionError && <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-md)", color: "var(--red-400)", marginBottom: 16, fontSize: "0.875rem" }}>⚠️ {actionError}</div>}

              {loadingDisposeData ? (
                <div style={{ padding: "24px 0", textAlign: "center", color: "var(--text-muted)" }}>Loading batches...</div>
              ) : disposeBatches.length === 0 ? (
                <div style={{ padding: "24px 0", textAlign: "center", color: "var(--text-muted)" }}>No store batches found for this drug.</div>
              ) : (
                <form onSubmit={handleDispose}>
                  <div style={{ marginBottom: 16 }}>
                    <label className="form-label">Batch to Dispose *</label>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 200, overflowY: "auto" }}>
                      {disposeBatches.map((b) => {
                        const info = batchExpiryInfo(b.expiryDate);
                        const isSelected = selectedBatchId === b.id;
                        return (
                          <div
                            key={b.id}
                            onClick={() => { setSelectedBatchId(b.id); setDisposeQty(String(b.quantity)); }}
                            style={{
                              padding: 12, borderRadius: "var(--radius-sm)", cursor: "pointer",
                              border: `1px solid ${isSelected ? "var(--teal-400)" : "var(--border-color)"}`,
                              background: isSelected ? "rgba(26,94,140,0.08)" : "transparent",
                              display: "flex", justifyContent: "space-between", alignItems: "center",
                            }}
                          >
                            <div>
                              <div style={{ fontWeight: 600, fontSize: "0.85rem" }}>Batch {b.batchNumber || "—"}</div>
                              {info && <div style={{ fontSize: "0.75rem", color: info.color, fontWeight: 600 }}>{info.label}</div>}
                            </div>
                            <div style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>{b.quantity} unit(s)</div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {selectedBatch && (
                    <>
                      <div style={{ marginBottom: 16 }}>
                        <label className="form-label">Quantity to Dispose ({disposeDrug.baseUnit || "unit"}s) *</label>
                        <input
                          type="number" className="form-control" value={disposeQty}
                          onChange={(e) => setDisposeQty(e.target.value)}
                          min={1} max={selectedBatch.quantity} required
                        />
                        <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 4 }}>Max: {selectedBatch.quantity}</div>
                      </div>
                      <div style={{ marginBottom: 20 }}>
                        <label className="form-label">Reason *</label>
                        <textarea
                          className="form-control" rows={2} value={disposeReason}
                          onChange={(e) => setDisposeReason(e.target.value)}
                          placeholder="e.g. Expired, damaged in transit, contaminated..."
                          required
                        />
                      </div>
                      <div style={{ display: "flex", gap: 10, marginBottom: 24 }}>
                        <button type="submit" className="btn btn-primary" disabled={disposing || !disposeQty || !disposeReason.trim()}>
                          {disposing ? "Recording..." : "🚮 Confirm Disposal"}
                        </button>
                        <button type="button" className="btn btn-secondary" onClick={() => setDisposeDrug(null)}>Cancel</button>
                      </div>
                    </>
                  )}
                </form>
              )}

              <div style={{ borderTop: "1px solid var(--border-color)", paddingTop: 16 }}>
                <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 8 }}>
                  Disposal History
                </div>
                {disposeHistory.length === 0 ? (
                  <div style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>No prior disposals recorded for this drug.</div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 160, overflowY: "auto" }}>
                    {disposeHistory.map((d) => (
                      <div key={d.id} style={{ fontSize: "0.78rem", padding: 10, background: "rgba(255,255,255,0.03)", borderRadius: 6, border: "1px solid rgba(255,255,255,0.06)" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 600 }}>
                          <span>Batch {d.batchNumber || "—"} · {d.quantity} unit(s)</span>
                          <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>{new Date(d.disposedAt).toLocaleString("en-GB")}</span>
                        </div>
                        <div style={{ color: "var(--text-muted)", marginTop: 2 }}>
                          {d.reason} {d.disposedBy && <>— by {d.disposedBy.firstName} {d.disposedBy.lastName}</>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </ModalOverlay>
        )}

        {/* Direct Edit Store Record & Batches Modal */}
        {editStoreDrug && (
          <ModalOverlay>
            <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 780, padding: 28 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 700 }}>✏️ Edit Store Record & Batches</h2>
                  <div style={{ color: "var(--text-muted)", fontSize: "0.875rem", marginTop: 2 }}>
                    {editStoreDrug.genericName} {editStoreDrug.strength} · Store Quantity: <strong>{editStoreDrug.storeStock?.quantity ?? 0}</strong>
                  </div>
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => { setEditStoreDrug(null); setActionError(""); }}>✕ Close</button>
              </div>

              {actionError && (
                <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-md)", color: "var(--red-400)", marginBottom: 16, fontSize: "0.875rem" }}>
                  ⚠️ {actionError}
                </div>
              )}

              {loadingStoreBatches ? (
                <div style={{ padding: "36px 0", textAlign: "center", color: "var(--text-muted)" }}>
                  Loading batch records...
                </div>
              ) : (
                <form onSubmit={handleSaveStoreRecord}>
                  <div style={{ background: "rgba(0,0,0,0.15)", borderRadius: "var(--radius-md)", padding: 16, marginBottom: 20, border: "1px solid var(--border-color)" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                      <h4 style={{ margin: 0, fontSize: "0.925rem", fontWeight: 700 }}>📦 Store Batches & Expiry Dates</h4>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setEditStoreBatches((prev) => [...prev, { id: null, batchNumber: "", expiryDate: "", quantity: "", unitCost: "", supplier: "" }])}
                      >
                        + Add Batch
                      </button>
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                      {editStoreBatches.map((b, index) => (
                        <div key={index} style={{ display: "grid", gridTemplateColumns: "1.2fr 1.2fr 1fr 1fr 1.2fr auto", gap: 10, alignItems: "end", background: "rgba(255,255,255,0.03)", padding: 12, borderRadius: 6, border: "1px solid rgba(255,255,255,0.06)" }}>
                          <div>
                            <label className="form-label" style={{ fontSize: "0.725rem", marginBottom: 4 }}>Batch Number #{index + 1} *</label>
                            <input
                              className="form-control"
                              value={b.batchNumber}
                              onChange={(e) => {
                                const updated = [...editStoreBatches];
                                updated[index].batchNumber = e.target.value;
                                setEditStoreBatches(updated);
                              }}
                              required
                              placeholder="e.g. BATCH-101"
                            />
                          </div>
                          <div>
                            <label className="form-label" style={{ fontSize: "0.725rem", marginBottom: 4 }}>Expiry Date *</label>
                            <input
                              type="date"
                              className="form-control"
                              value={b.expiryDate}
                              onChange={(e) => {
                                const updated = [...editStoreBatches];
                                updated[index].expiryDate = e.target.value;
                                setEditStoreBatches(updated);
                              }}
                              required
                            />
                          </div>
                          <div>
                            <label className="form-label" style={{ fontSize: "0.725rem", marginBottom: 4 }}>Quantity ({editStoreDrug?.baseUnit || "dispensing unit"}s) *</label>
                            <input
                              type="number"
                              className="form-control"
                              value={b.quantity}
                              onChange={(e) => {
                                const updated = [...editStoreBatches];
                                updated[index].quantity = e.target.value;
                                setEditStoreBatches(updated);
                              }}
                              required
                              min={1}
                              placeholder="e.g. 100"
                            />
                          </div>
                          <div>
                            <label className="form-label" style={{ fontSize: "0.725rem", marginBottom: 4 }}>Unit Cost (₦)</label>
                            <input
                              type="number"
                              step="0.01"
                              className="form-control"
                              value={b.unitCost}
                              onChange={(e) => {
                                const updated = [...editStoreBatches];
                                updated[index].unitCost = e.target.value;
                                setEditStoreBatches(updated);
                              }}
                              placeholder="0.00"
                            />
                          </div>
                          <div>
                            <label className="form-label" style={{ fontSize: "0.725rem", marginBottom: 4 }}>Supplier</label>
                            <input
                              className="form-control"
                              value={b.supplier}
                              onChange={(e) => {
                                const updated = [...editStoreBatches];
                                updated[index].supplier = e.target.value;
                                setEditStoreBatches(updated);
                              }}
                              placeholder="Vendor"
                            />
                          </div>
                          {editStoreBatches.length > 1 && (
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              style={{ padding: "8px 10px" }}
                              onClick={() => setEditStoreBatches((prev) => prev.filter((_, i) => i !== index))}
                              title="Remove Batch"
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    <div style={{ marginTop: 14, fontSize: "0.85rem", fontWeight: 700, textAlign: "right", color: "var(--teal-400)" }}>
                      Updated Store Stock Balance: {editStoreBatches.reduce((sum, b) => sum + (parseInt(b.quantity, 10) || 0), 0)} {editStoreDrug?.baseUnit || "dispensing unit"}(s)
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: 10 }}>
                    <button type="submit" className="btn btn-primary" disabled={actionLoading}>
                      {actionLoading ? "Saving..." : "💾 Save Changes"}
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={() => { setEditStoreDrug(null); setActionError(""); }}>
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </div>
          </ModalOverlay>
        )}

        {/* Drug Table */}
        <div className="table-scroll-container animate-fade-up">
          <div className="sticky-toolbar-inner" style={{ padding: "16px 24px", borderBottom: "1px solid rgba(255,255,255,0.05)", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <div style={{ flex: 1 }}>
              <div className="section-title">Drug Formulary ({filtered.length} drugs)</div>
              <div className="section-subtitle">Manage inventory, prices & stock levels</div>
            </div>
            <input className="form-control" style={{ width: 200 }} placeholder="Search drugs..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <SearchableSelect className="form-control" style={{ width: 180 }} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
              <option value="ALL">All Categories</option>
              {DRUG_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </SearchableSelect>
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.82rem", cursor: "pointer", whiteSpace: "nowrap" }}>
              <input type="checkbox" checked={hideInactive} onChange={(e) => setHideInactive(e.target.checked)} />
              Hide inactive
            </label>
            <Link href="/pharmacy/alerts" className="btn btn-secondary">⚠️ Alerts</Link>
            <button className="btn btn-primary" onClick={() => setShowAddDrug(true)}>+ Add Drug</button>
          </div>

            <table className="emr-table">
              <thead>
                <tr>
                  <th>Drug</th>
                  <th>Category</th>
                  <th>Form / Strength</th>
                  <th>Store</th>
                  <th>Shop</th>
                  <th>Total</th>
                  <th>Min.</th>
                  <th>Price (₦/unit)</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 && (
                  <tr><td colSpan={10} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>No drugs found</td></tr>
                )}
                {filtered.map((drug) => {
                  const storeQty = drug.storeStock?.quantity ?? 0;
                  const shopQty = drug.shopStock?.quantity ?? 0;
                  const total = storeQty + shopQty;
                  const isHighlighted = drug.id === highlightedRowId;
                  return (
                    <tr
                      key={drug.id}
                      ref={(el) => { rowRefs.current[drug.id] = el; }}
                      style={{
                        opacity: drug.isActive ? 1 : 0.5,
                        transition: "background-color 0.5s ease",
                        background: isHighlighted ? "rgba(13,148,136,0.18)" : undefined,
                      }}
                    >
                      <td>
                        <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>
                          {drug.brandName || drug.genericName}
                          {drug.requiresLoadingDose && <span className="badge badge-amber" style={{ marginLeft: 6, fontSize: "0.65rem" }} title="Requires loading-dose schedule (0h, 12h, 24h then OD)">🕐 Loading dose</span>}
                        </div>
                        {drug.brandName && (
                          <div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>{drug.genericName}</div>
                        )}
                        {drug.manufacturer && (
                          <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{drug.manufacturer}</div>
                        )}
                        {drug.sku && <div style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>{drug.sku}</div>}
                      </td>
                      <td style={{ color: "var(--text-muted)", fontSize: "0.82rem" }}>{drug.category || "—"}</td>
                      <td style={{ color: "var(--text-muted)" }}>
                        {formLabel(drug.form)}
                        {drug.strength && ` · ${drug.strength}`}
                      </td>
                      <td style={{ fontWeight: 600 }}>{storeQty}</td>
                      <td style={{ fontWeight: 600 }}>{shopQty}</td>
                      <td style={{ fontWeight: 700, color: stockColor(drug) }}>{total}</td>
                      <td style={{ color: "var(--text-muted)" }}>{drug.minimumStock}</td>
                      <td style={{ fontWeight: 600, color: drug.sellingPrice ? "var(--teal-400)" : "var(--text-muted)" }}>
                        {drug.sellingPrice ? `₦${Number(drug.sellingPrice).toLocaleString()}` : "—"}
                      </td>
                      <td>
                        <span className={`badge ${drug.isActive ? "badge-green" : "badge-slate"}`}>
                          {drug.isActive ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: 4 }}>
                          {!isTech && (
                            <>
                              <button className="btn btn-secondary btn-sm" onClick={() => { setEditDrug({ ...drug }); setActionError(""); }} title="Edit drug details">✏️</button>
                              <button className="btn btn-secondary btn-sm" onClick={() => { setReceiveDrug(drug); setActionError(""); setBatchList([{ batchNumber: "", expiryDate: "", quantity: "" }]); }} title="Receive stock">📦</button>
                              <button className="btn btn-secondary btn-sm" onClick={() => openEditStoreRecord(drug)} title="Edit Store Record & Batches">📜</button>
                              <button className="btn btn-secondary btn-sm" onClick={() => { setTransferDrug(drug); setActionError(""); }} title="Transfer to shop" disabled={storeQty === 0}>→ Shop</button>
                              <button className="btn btn-secondary btn-sm" style={{ color: "var(--amber-500)", borderColor: "rgba(245,158,11,0.3)" }} onClick={() => openDisposeModal(drug)} title="Dispose expired/damaged batch" disabled={storeQty === 0}>🚮</button>
                              <button className="btn btn-secondary btn-sm" style={{ color: "var(--red-400)", borderColor: "rgba(239,68,68,0.3)" }} onClick={() => { setDeleteDrug(drug); setActionError(""); }} title="Delete drug from formulary">🗑️</button>
                            </>
                          )}
                        </div>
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

