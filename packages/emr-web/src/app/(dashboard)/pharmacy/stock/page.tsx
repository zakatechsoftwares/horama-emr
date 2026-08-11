"use client";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import Link from "next/link";
import { useAuthStore } from "@/store/authStore";
import { UserRole } from "@emr/shared";
import toast from "react-hot-toast";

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
  shopStock?: { quantity: number };
  storeStock?: { quantity: number };
  strengthValue?: string;
  strengthUnit?: string;
}

const DRUG_FORMS = ["TABLET", "CAPSULE", "SYRUP", "SUSPENSION", "INJECTION", "IV_FLUID", "CREAM", "OINTMENT", "DROPS", "INHALER", "SUPPOSITORY", "SACHET", "PATCH", "CONSUMABLE", "OTHER"];
const DRUG_CATEGORIES = ["Antibiotic", "Analgesic / Antipyretic", "Antihypertensive", "Antidiabetic", "Antimalarial", "Antiretroviral", "Antifungal", "Antiparasitic", "Antifibrinolytic", "Anticoagulant", "Antigout", "Cardiovascular", "Respiratory", "Gastrointestinal", "Neurological", "Hormonal", "Vitamin / Supplement", "IV Fluid", "Consumable / Supply", "Other"];
const DRUG_UNITS = ["tablet", "capsule", "card", "pack", "vial", "ampoule", "bottle", "sachet", "tube", "bag", "ml", "g", "mg", "patch", "puffs", "device", "suppository", "pessary"];
const STRENGTH_UNITS = ["%", "g", "g/ampoule", "g/bottle", "g/ml", "g/vial", "IU", "IU/ml", "mcg", "mcg/ml", "mg", "mg/ampoule", "mg/bottle", "mg/capsule", "mg/ml", "mg/tablet", "mg/vial", "ml", "ml/bottle", "mmol", "mmol/L"];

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
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [showInactive, setShowInactive] = useState(false);

  // Modal states
  const [showAddDrug, setShowAddDrug] = useState(false);
  const [editDrug, setEditDrug] = useState<Drug | null>(null);
  const [receiveDrug, setReceiveDrug] = useState<Drug | null>(null);
  const [transferDrug, setTransferDrug] = useState<Drug | null>(null);
  const [deleteDrug, setDeleteDrug] = useState<Drug | null>(null);
  const [editItem, setEditItem] = useState<any>(null);

  // Form states
  const [drugForm, setDrugForm] = useState({ sku: "", genericName: "", brandName: "", manufacturer: "", form: "TABLET", strengthValue: "", strengthUnit: "mg", unit: "tablet", baseUnit: "", conversionFactor: "", minimumStock: "10", sellingPrice: "", category: "" });
  const [receiveForm, setReceiveForm] = useState({ 
    quantity: "", batchNumber: "", expiryDate: "", unitCost: "", sellingPrice: "", supplier: "", supplierBankCode: "", supplierAccountNumber: "" 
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

  const [receiptsDrug, setReceiptsDrug] = useState<Drug | null>(null);
  const [editingReceipt, setEditingReceipt] = useState<any | null>(null);
  const [editReceiptForm, setEditReceiptForm] = useState({
    batchNumber: "",
    expiryDate: "",
    quantity: "",
    unitCost: "",
    supplier: ""
  });

  const { data: storeReceipts = [], refetch: refetchReceipts, isLoading: loadingReceipts } = useQuery({
    queryKey: ["pharmacy-receipts", receiptsDrug?.id],
    queryFn: () => api.get(`/pharmacy/receipts?drugItemId=${receiptsDrug?.id}`).then(r => r.data),
    enabled: !!receiptsDrug,
  });

  const handleVerify = () => {
    if (!receiveForm.supplierBankCode || !receiveForm.supplierAccountNumber) {
      return toast.error("Please select a bank and enter account number");
    }
    verifyMutation.mutate({ bankName: receiveForm.supplierBankCode, accountNumber: receiveForm.supplierAccountNumber });
  };

  const handleSaveReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReceipt) return;
    setActionLoading(true);
    setActionError("");
    try {
      await api.put(`/pharmacy/receipts/${editingReceipt.id}`, {
        batchNumber: editReceiptForm.batchNumber,
        expiryDate: editReceiptForm.expiryDate,
        quantity: parseInt(editReceiptForm.quantity, 10),
        unitCost: editReceiptForm.unitCost ? parseFloat(editReceiptForm.unitCost) : null,
        supplier: editReceiptForm.supplier || null,
      });
      toast.success("Stock receipt record updated successfully!");
      setEditingReceipt(null);
      refetchReceipts();
      qc.invalidateQueries({ queryKey: ["pharmacy-drugs-all"] });
    } catch (err: any) {
      setActionError(err.response?.data?.error || "Failed to update stock receipt entry");
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteReceipt = async (receiptId: string) => {
    if (!confirm("Are you sure you want to delete this received stock entry? Store stock quantity will be updated.")) return;
    setActionLoading(true);
    try {
      await api.delete(`/pharmacy/receipts/${receiptId}`);
      toast.success("Stock receipt entry deleted!");
      refetchReceipts();
      qc.invalidateQueries({ queryKey: ["pharmacy-drugs-all"] });
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to delete entry");
    } finally {
      setActionLoading(false);
    }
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
    if (!showInactive && !d.isActive) return false;
    if (categoryFilter !== "ALL" && d.category !== categoryFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      return d.genericName.toLowerCase().includes(q) || (d.brandName?.toLowerCase().includes(q) ?? false);
    }
    return true;
  });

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
      await api.post("/pharmacy/drugs", { 
        ...drugForm, 
        strength: drugForm.strengthValue ? `${drugForm.strengthValue}${drugForm.strengthUnit}` : null,
        minimumStock: parseInt(drugForm.minimumStock), 
        sellingPrice: drugForm.sellingPrice || null 
      });
      qc.invalidateQueries({ queryKey: ["pharmacy-drugs-all"] });
      setShowAddDrug(false);
      setDrugForm({ sku: "", genericName: "", brandName: "", manufacturer: "", form: "TABLET", strengthValue: "", strengthUnit: "mg", unit: "tablet", baseUnit: "", conversionFactor: "", minimumStock: "10", sellingPrice: "", category: "" });
    } catch (err: any) { setActionError(err.response?.data?.error || "Failed to add drug"); }
    finally { setActionLoading(false); }
  };

  const handleEditDrug = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDrug) return;
    setActionLoading(true);
    setActionError("");
    try {
      await api.patch(`/pharmacy/drugs/${editDrug.id}`, {
        sku: editDrug.sku, genericName: editDrug.genericName, brandName: editDrug.brandName,
        manufacturer: editDrug.manufacturer,
        strength: editDrug.strengthValue ? `${editDrug.strengthValue}${editDrug.strengthUnit}` : null,
        unit: editDrug.unit,
        baseUnit: editDrug.baseUnit, conversionFactor: editDrug.conversionFactor,
        minimumStock: editDrug.minimumStock, sellingPrice: editDrug.sellingPrice || null,
        category: editDrug.category, isActive: editDrug.isActive,
      });
      qc.invalidateQueries({ queryKey: ["pharmacy-drugs-all"] });
      setEditDrug(null);
    } catch (err: any) { setActionError(err.response?.data?.error || "Failed to update drug"); }
    finally { setActionLoading(false); }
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
        sellingPrice: receiveForm.sellingPrice || null,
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
      setReceiveForm({ quantity: "", batchNumber: "", expiryDate: "", unitCost: "", sellingPrice: "", supplier: "", supplierBankCode: "", supplierAccountNumber: "" });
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
        <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 16, marginBottom: 16 }}>
          {[
            { label: "Total Drugs", value: filtered.filter(d => d.isActive).length, color: "var(--teal-400)" },
            { label: "Critical Stock", value: criticalCount, color: criticalCount > 0 ? "var(--red-400)" : "var(--green-400)" },
            { label: "Total Shop Units", value: filtered.reduce((s, d) => s + (d.shopStock?.quantity || 0), 0).toLocaleString(), color: "var(--text-primary)" },
            { label: "Total Store Units", value: filtered.reduce((s, d) => s + (d.storeStock?.quantity || 0), 0).toLocaleString(), color: "var(--text-primary)" },
          ].map((stat) => (
            <div key={stat.label} className="glass animate-fade-up" style={{ padding: 20 }}>
              <div style={{ fontSize: "0.72rem", textTransform: "uppercase", fontWeight: 600, color: "var(--text-muted)", marginBottom: 8, letterSpacing: "0.06em" }}>{stat.label}</div>
              <div style={{ fontSize: "1.75rem", fontWeight: 800, color: stat.color }}>{stat.value}</div>
            </div>
          ))}
        </div>

        {/* Add Drug Modal */}
        {showAddDrug && (
          <ModalOverlay>
            <div className="glass animate-fade-up" style={{ width: "100%", maxWidth: 620, padding: 28, maxHeight: "90vh", overflowY: "auto" }}>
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
                    <select className="form-control" value={drugForm.category} onChange={setD("category")}>
                      <option value="">— Select —</option>
                      {DRUG_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="form-label">Form *</label>
                    <select className="form-control" value={drugForm.form} onChange={setD("form")}>
                      {DRUG_FORMS.map((f) => <option key={f} value={f}>{formLabel(f)}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="form-label">Strength</label>
                    <div style={{ display: "flex", gap: 6 }}>
                      <input type="number" className="form-control" style={{ flex: 1 }} value={drugForm.strengthValue} onChange={setD("strengthValue")} placeholder="e.g. 500" step="any" />
                      <select className="form-control" style={{ width: 100 }} value={drugForm.strengthUnit} onChange={setD("strengthUnit")}>
                        {STRENGTH_UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="form-label">Dispensing Unit *</label>
                    <select className="form-control" value={drugForm.unit} onChange={setD("unit")}>
                      {DRUG_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </div>
                  <div style={{ gridColumn: "span 2" }}>
                    <label className="form-label">Quantity per Dispensing Unit (e.g. 10 tablets)</label>
                    <div style={{ display: "flex", gap: 6 }}>
                      <input type="number" className="form-control" style={{ flex: 1 }} value={drugForm.conversionFactor || ""} onChange={setD("conversionFactor")} min={0} step="0.01" placeholder="Quantity" />
                      <select className="form-control" style={{ width: 120 }} value={drugForm.baseUnit || ""} onChange={setD("baseUnit")}>
                        <option value="">— Unit —</option>
                        {DRUG_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                      </select>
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
            <div className="glass animate-fade-up" style={{ width: "100%", maxWidth: 500, padding: 28 }}>
              <h2 style={{ margin: "0 0 24px", fontSize: "1.125rem", fontWeight: 700 }}>Edit Drug: {editDrug.genericName}</h2>
              {actionError && <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-md)", color: "var(--red-400)", marginBottom: 16, fontSize: "0.875rem" }}>⚠️ {actionError}</div>}
              <form onSubmit={handleEditDrug}>
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 14 }}>
                  <div style={{ gridColumn: "span 2" }}>
                    <label className="form-label">Generic Name</label>
                    <input className="form-control" value={editDrug.genericName} onChange={(e) => setEditDrug((p) => p ? { ...p, genericName: e.target.value } : p)} />
                  </div>
                  <div>
                    <label className="form-label">Brand Name</label>
                    <input className="form-control" value={editDrug.brandName || ""} onChange={(e) => setEditDrug((p) => p ? { ...p, brandName: e.target.value } : p)} />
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
                    <select className="form-control" value={editDrug.category || ""} onChange={(e) => setEditDrug((p) => p ? { ...p, category: e.target.value } : p)}>
                      <option value="">— None —</option>
                      {DRUG_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="form-label">Strength</label>
                    <div style={{ display: "flex", gap: 6 }}>
                      <input type="number" className="form-control" style={{ flex: 1 }} value={editDrug.strengthValue ?? ""} onChange={(e) => setEditDrug((p) => p ? { ...p, strengthValue: e.target.value } : p)} placeholder="e.g. 500" step="any" />
                      <select className="form-control" style={{ width: 100 }} value={editDrug.strengthUnit ?? "mg"} onChange={(e) => setEditDrug((p) => p ? { ...p, strengthUnit: e.target.value } : p)}>
                        {STRENGTH_UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="form-label">Dispensing Unit *</label>
                    <select className="form-control" value={editDrug.unit} onChange={(e) => setEditDrug((p) => p ? { ...p, unit: e.target.value } : p)}>
                      {DRUG_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </div>
                  <div style={{ gridColumn: "span 2" }}>
                    <label className="form-label">Quantity per Dispensing Unit (e.g. 10 tablets)</label>
                    <div style={{ display: "flex", gap: 6 }}>
                      <input type="number" className="form-control" style={{ flex: 1 }} value={editDrug.conversionFactor || ""} onChange={(e) => setEditDrug((p) => p ? { ...p, conversionFactor: e.target.value ? parseFloat(e.target.value) : null } : p)} min={0} step="0.01" placeholder="Quantity" />
                      <select className="form-control" style={{ width: 120 }} value={editDrug.baseUnit || ""} onChange={(e) => setEditDrug((p) => p ? { ...p, baseUnit: e.target.value } : p)}>
                        <option value="">— Unit —</option>
                        {DRUG_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="form-label">Minimum Stock</label>
                    <input type="number" className="form-control" value={editDrug.minimumStock} onChange={(e) => setEditDrug((p) => p ? { ...p, minimumStock: parseInt(e.target.value) || 0 } : p)} />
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
            <div className="animate-fade-up" style={{ width: "100%", maxWidth: 680, padding: 28, background: "var(--navy-900, #0c1a2e)", border: "1px solid var(--border-color)", borderRadius: 16, boxShadow: "0 25px 60px rgba(0,0,0,0.9)" }}>
              <h2 style={{ margin: "0 0 6px", fontSize: "1.125rem", fontWeight: 700 }}>Receive Stock (Multi-Batch Entry)</h2>
              <p style={{ margin: "0 0 20px", color: "var(--text-muted)", fontSize: "0.875rem" }}>
                {receiveDrug.genericName} {receiveDrug.strength} — Current Store Stock: <strong>{receiveDrug.storeStock?.quantity ?? 0}</strong>
              </p>
              {actionError && <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-md)", color: "var(--red-400)", marginBottom: 16, fontSize: "0.875rem" }}>⚠️ {actionError}</div>}
              <form onSubmit={handleReceive}>
                {/* Cost & Supplier Info */}
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 14, marginBottom: 16 }}>
                  <div>
                    <label className="form-label" title="Supplier purchase cost per unit">Purchase Cost / Unit (₦) *</label>
                    <input type="number" className="form-control" value={receiveForm.unitCost} onChange={(e) => setReceiveForm((p) => ({ ...p, unitCost: e.target.value }))} required placeholder="e.g. 200.00" step="0.01" />
                    <span style={{ fontSize: "0.725rem", color: "var(--text-muted)" }}>Supplier purchase cost</span>
                  </div>
                  <div>
                    <label className="form-label" title="Optional: Update retail price charged to patients">Retail Selling Price / Unit (₦)</label>
                    <input type="number" className="form-control" value={receiveForm.sellingPrice} onChange={(e) => setReceiveForm((p) => ({ ...p, sellingPrice: e.target.value }))} placeholder={`Current: ₦${receiveDrug.sellingPrice || '0.00'}`} step="0.01" />
                    <span style={{ fontSize: "0.725rem", color: "var(--text-muted)" }}>Leave blank to keep ₦{receiveDrug.sellingPrice || '0.00'}</span>
                  </div>
                  <div>
                    <label className="form-label">Supplier Name</label>
                    <input className="form-control" value={receiveForm.supplier} onChange={(e) => setReceiveForm((p) => ({ ...p, supplier: e.target.value }))} placeholder="Vendor name (optional)" />
                  </div>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                      <div>
                        <label className="form-label">Supplier Bank Name</label>
                        <select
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
                        </select>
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
                          <label className="form-label" style={{ fontSize: "0.75rem", marginBottom: 4 }}>Quantity *</label>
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
                    Total Stock to Receive: {batchList.reduce((sum, b) => sum + (parseInt(b.quantity, 10) || 0), 0)} units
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
            <div className="glass animate-fade-up" style={{ width: "100%", maxWidth: 380, padding: 28 }}>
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
            <div className="glass animate-fade-up" style={{ width: "100%", maxWidth: 480, padding: 28, border: "1px solid rgba(239,68,68,0.3)" }}>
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

        {/* View & Edit Store Receipts / Batches Modal */}
        {receiptsDrug && (() => {
          const totalBatches = storeReceipts.length;
          const totalReceived = storeReceipts.reduce((sum: number, rc: any) => sum + (Number(rc.quantity) || 0), 0);
          const upcomingExpiry = storeReceipts
            .filter((rc: any) => rc.expiryDate)
            .map((rc: any) => new Date(rc.expiryDate).getTime())
            .sort((a: number, b: number) => a - b)[0];
          const upcomingExpiryNear = upcomingExpiry && (upcomingExpiry - Date.now()) < 30 * 86400000;

          return (
          <ModalOverlay>
            <div className="animate-fade-up" style={{ width: "100%", maxWidth: 980, minHeight: 480, maxHeight: "85vh", display: "flex", flexDirection: "column", padding: 0, background: "var(--navy-900, #0c1a2e)", border: "1px solid var(--border-color)", borderRadius: 16, boxShadow: "0 25px 60px rgba(0,0,0,0.9)", boxSizing: "border-box", overflow: "hidden" }}>
              {/* Header */}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, padding: "22px 28px", borderBottom: "1px solid var(--border-color)", flexShrink: 0, background: "linear-gradient(180deg, rgba(42,125,183,0.08), transparent)" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                  <div style={{ width: 44, height: 44, borderRadius: 12, background: "rgba(42,125,183,0.15)", border: "1px solid rgba(42,125,183,0.3)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1.35rem", flexShrink: 0 }}>
                    📜
                  </div>
                  <div>
                    <h2 style={{ margin: 0, fontSize: "1.15rem", fontWeight: 700, color: "#fff" }}>Store Stock Records & Batches</h2>
                    <div style={{ color: "var(--text-muted)", fontSize: "0.85rem", marginTop: 3 }}>
                      {receiptsDrug.genericName} {receiptsDrug.strength && `· ${receiptsDrug.strength}`}
                    </div>
                  </div>
                </div>
                <button className="btn btn-secondary btn-sm" style={{ flexShrink: 0 }} onClick={() => { setReceiptsDrug(null); setEditingReceipt(null); setActionError(""); }}>✕ Close</button>
              </div>

              {/* Stat strip */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12, padding: "18px 28px", borderBottom: "1px solid var(--border-color)", flexShrink: 0 }} className="max-md:!grid-cols-2">
                <div style={{ background: "rgba(0,0,0,0.15)", border: "1px solid var(--border-color)", borderRadius: "var(--radius-md)", padding: "10px 14px" }}>
                  <div style={{ fontSize: "0.68rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>Current Store Stock</div>
                  <div style={{ fontSize: "1.15rem", fontWeight: 700, color: "var(--teal-400)", marginTop: 2 }}>{receiptsDrug.storeStock?.quantity ?? 0}</div>
                </div>
                <div style={{ background: "rgba(0,0,0,0.15)", border: "1px solid var(--border-color)", borderRadius: "var(--radius-md)", padding: "10px 14px" }}>
                  <div style={{ fontSize: "0.68rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>Batches on Record</div>
                  <div style={{ fontSize: "1.15rem", fontWeight: 700, color: "#fff", marginTop: 2 }}>{totalBatches}</div>
                </div>
                <div style={{ background: "rgba(0,0,0,0.15)", border: "1px solid var(--border-color)", borderRadius: "var(--radius-md)", padding: "10px 14px" }}>
                  <div style={{ fontSize: "0.68rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>Total Units Received</div>
                  <div style={{ fontSize: "1.15rem", fontWeight: 700, color: "#fff", marginTop: 2 }}>{totalReceived.toLocaleString()}</div>
                </div>
                <div style={{ background: "rgba(0,0,0,0.15)", border: "1px solid var(--border-color)", borderRadius: "var(--radius-md)", padding: "10px 14px" }}>
                  <div style={{ fontSize: "0.68rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>Nearest Expiry</div>
                  <div style={{ fontSize: "1.15rem", fontWeight: 700, color: upcomingExpiryNear ? "var(--red-400)" : "#fff", marginTop: 2 }}>
                    {upcomingExpiry ? new Date(upcomingExpiry).toLocaleDateString() : "—"}
                  </div>
                </div>
              </div>

              <div style={{ flex: 1, overflowY: "auto", padding: "20px 28px 28px" }}>
                {actionError && (
                  <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.15)", border: "1px solid rgba(239,68,68,0.3)", borderRadius: "var(--radius-md)", color: "var(--red-400)", marginBottom: 16, fontSize: "0.875rem" }}>
                    ⚠️ {actionError}
                  </div>
                )}

                {/* Edit Store Entry Form */}
                {editingReceipt && (
                  <div style={{ background: "#0d2137", border: "1px solid var(--teal-500)", borderRadius: 12, padding: 20, marginBottom: 20 }}>
                    <h4 style={{ margin: "0 0 14px", color: "var(--teal-400)", fontSize: "1rem", fontWeight: 700 }}>✏️ Edit Store Record Entry</h4>
                    <form onSubmit={handleSaveReceipt}>
                      <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginBottom: 14 }}>
                        <div>
                          <label className="form-label" style={{ fontSize: "0.75rem" }}>Batch Number *</label>
                          <input className="form-control" style={{ background: "var(--navy-950, #040d1a)" }} value={editReceiptForm.batchNumber} onChange={(e) => setEditReceiptForm(p => ({ ...p, batchNumber: e.target.value }))} required />
                        </div>
                        <div>
                          <label className="form-label" style={{ fontSize: "0.75rem" }}>Expiry Date *</label>
                          <input type="date" className="form-control" style={{ background: "var(--navy-950, #040d1a)" }} value={editReceiptForm.expiryDate} onChange={(e) => setEditReceiptForm(p => ({ ...p, expiryDate: e.target.value }))} required />
                        </div>
                        <div>
                          <label className="form-label" style={{ fontSize: "0.75rem" }}>Quantity Received *</label>
                          <input type="number" className="form-control" style={{ background: "var(--navy-950, #040d1a)" }} value={editReceiptForm.quantity} onChange={(e) => setEditReceiptForm(p => ({ ...p, quantity: e.target.value }))} required min={1} />
                        </div>
                        <div>
                          <label className="form-label" style={{ fontSize: "0.75rem" }}>Purchase Cost / Unit (₦)</label>
                          <input type="number" step="0.01" className="form-control" style={{ background: "var(--navy-950, #040d1a)" }} value={editReceiptForm.unitCost} onChange={(e) => setEditReceiptForm(p => ({ ...p, unitCost: e.target.value }))} placeholder="0.00" />
                        </div>
                        <div style={{ gridColumn: "span 2" }}>
                          <label className="form-label" style={{ fontSize: "0.75rem" }}>Supplier Name</label>
                          <input className="form-control" style={{ background: "var(--navy-950, #040d1a)" }} value={editReceiptForm.supplier} onChange={(e) => setEditReceiptForm(p => ({ ...p, supplier: e.target.value }))} placeholder="Supplier / Vendor" />
                        </div>
                      </div>

                      <div style={{ display: "flex", gap: 10 }}>
                        <button type="submit" className="btn btn-primary btn-sm" disabled={actionLoading}>
                          {actionLoading ? "Saving..." : "💾 Save Changes"}
                        </button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingReceipt(null)}>
                          Cancel
                        </button>
                      </div>
                    </form>
                  </div>
                )}

                {/* Receipts List */}
                {/* <div style={{ border: "1px solid var(--border-color)", borderRadius: 10, background: "var(--navy-950, #040d1a)", overflow: "hidden" }}>
                  <div style={{ maxHeight: 360, overflowY: "auto" }}>
                    <table className="emr-table" style={{ width: "100%", margin: 0, borderCollapse: "collapse" }}>
                      <thead style={{ position: "sticky", top: 0, zIndex: 5 }}>
                        <tr>
                          <th style={{ background: "rgba(10,22,40,0.97)", backdropFilter: "blur(12px)", padding: "12px 14px", fontSize: "0.7rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em", borderBottom: "1px solid var(--border-color)" }}>Received</th>
                          <th style={{ background: "rgba(10,22,40,0.97)", backdropFilter: "blur(12px)", padding: "12px 14px", fontSize: "0.7rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em", borderBottom: "1px solid var(--border-color)" }}>Batch No.</th>
                          <th style={{ background: "rgba(10,22,40,0.97)", backdropFilter: "blur(12px)", padding: "12px 14px", fontSize: "0.7rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em", borderBottom: "1px solid var(--border-color)" }}>Expiry</th>
                          <th style={{ background: "rgba(10,22,40,0.97)", backdropFilter: "blur(12px)", padding: "12px 14px", fontSize: "0.7rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em", borderBottom: "1px solid var(--border-color)", textAlign: "right" }}>Qty</th>
                          <th style={{ background: "rgba(10,22,40,0.97)", backdropFilter: "blur(12px)", padding: "12px 14px", fontSize: "0.7rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em", borderBottom: "1px solid var(--border-color)", textAlign: "right" }}>Unit Cost</th>
                          <th style={{ background: "rgba(10,22,40,0.97)", backdropFilter: "blur(12px)", padding: "12px 14px", fontSize: "0.7rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em", borderBottom: "1px solid var(--border-color)" }}>Supplier</th>
                          <th style={{ background: "rgba(10,22,40,0.97)", backdropFilter: "blur(12px)", padding: "12px 14px", fontSize: "0.7rem", fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em", borderBottom: "1px solid var(--border-color)", textAlign: "right" }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {loadingReceipts ? (
                          <tr><td colSpan={7} style={{ textAlign: "center", padding: 40, color: "var(--text-muted)" }}>Loading store records…</td></tr>
                        ) : storeReceipts.length === 0 ? (
                          <tr><td colSpan={7} style={{ textAlign: "center", padding: 40 }}>
                            <div style={{ fontSize: "1.75rem", marginBottom: 6, opacity: 0.5 }}>📭</div>
                            <div style={{ color: "var(--text-muted)", fontSize: "0.875rem" }}>No store receipts recorded for this drug yet.</div>
                          </td></tr>
                        ) : (
                          storeReceipts.map((rc: any) => {
                            const expDateStr = rc.expiryDate ? new Date(rc.expiryDate).toISOString().split("T")[0] : "—";
                            const isNearExp = rc.expiryDate && (new Date(rc.expiryDate).getTime() - Date.now()) < 30 * 86400000;
                            const isExpired = rc.expiryDate && new Date(rc.expiryDate).getTime() < Date.now();
                            return (
                              <tr key={rc.id} style={{ borderBottom: "1px solid rgba(255,255,255,0.06)", transition: "background 0.15s" }}
                                onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(255,255,255,0.03)")}
                                onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                              >
                                <td style={{ fontSize: "0.8rem", padding: "12px 14px", color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                                  {new Date(rc.receivedAt).toLocaleDateString()}
                                  <div style={{ fontSize: "0.72rem", opacity: 0.7 }}>{new Date(rc.receivedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
                                </td>
                                <td style={{ padding: "12px 14px" }}>
                                  <span style={{ fontFamily: "monospace", fontWeight: 700, fontSize: "0.82rem", color: "var(--teal-400)", background: "rgba(42,125,183,0.12)", padding: "3px 8px", borderRadius: 6 }}>
                                    {rc.batchNumber || "N/A"}
                                  </span>
                                </td>
                                <td style={{ padding: "12px 14px", fontSize: "0.85rem" }}>
                                  <span className={`badge ${isExpired ? "badge-red" : isNearExp ? "badge-amber" : "badge-slate"}`}>
                                    {expDateStr}
                                  </span>
                                </td>
                                <td style={{ padding: "12px 14px", fontWeight: 700, color: "var(--text-color, #f8fafc)", textAlign: "right" }}>{rc.quantity}</td>
                                <td style={{ padding: "12px 14px", color: "var(--text-color, #f8fafc)", textAlign: "right" }}>{rc.unitCost ? `₦${Number(rc.unitCost).toLocaleString()}` : "—"}</td>
                                <td style={{ padding: "12px 14px", color: "var(--text-muted)", fontSize: "0.85rem" }}>{rc.supplier || "—"}</td>
                                <td style={{ padding: "12px 14px" }}>
                                  <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                                    <button
                                      className="btn btn-secondary btn-sm"
                                      onClick={() => {
                                        setEditingReceipt(rc);
                                        setEditReceiptForm({
                                          batchNumber: rc.batchNumber || "",
                                          expiryDate: expDateStr !== "—" ? expDateStr : "",
                                          quantity: String(rc.quantity),
                                          unitCost: rc.unitCost ? String(rc.unitCost) : "",
                                          supplier: rc.supplier || ""
                                        });
                                      }}
                                      title="Edit Store Record"
                                    >
                                      ✏️
                                    </button>
                                    <button
                                      className="btn btn-secondary btn-sm"
                                      style={{ color: "var(--red-400)", borderColor: "rgba(239,68,68,0.3)" }}
                                      onClick={() => handleDeleteReceipt(rc.id)}
                                      title="Delete Store Record"
                                    >
                                      🗑️
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div> */}
              </div>
            </div>
          </ModalOverlay>
          );
        })()}

        {/* Drug Table */}
        </div>
        <div className="table-scroll-container animate-fade-up">
          <div style={{ padding: "16px 24px", borderBottom: "1px solid rgba(255,255,255,0.05)", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <div style={{ flex: 1 }}>
              <div className="section-title">Drug Formulary ({filtered.length} drugs)</div>
              <div className="section-subtitle">Manage inventory, prices & stock levels</div>
            </div>
            <input className="form-control" style={{ width: 200 }} placeholder="Search drugs..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <select className="form-control" style={{ width: 180 }} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
              <option value="ALL">All Categories</option>
              {DRUG_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.82rem", cursor: "pointer", whiteSpace: "nowrap" }}>
              <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
              Show inactive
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
                  return (
                    <tr key={drug.id} style={{ opacity: drug.isActive ? 1 : 0.5 }}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{drug.genericName}</div>
                        {(drug.brandName || drug.manufacturer) && (
                          <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                            {[drug.brandName, drug.manufacturer].filter(Boolean).join(" · ")}
                          </div>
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
                              <button className="btn btn-secondary btn-sm" onClick={() => { 
                                const match = drug.strength?.match(/^([\d.]+)\s*(.*)$/);
                                setEditDrug({ 
                                  ...drug, 
                                  strengthValue: match ? match[1] : (drug.strength || ""),
                                  strengthUnit: match && match[2] ? match[2] : "mg"
                                }); 
                                setActionError(""); 
                              }} title="Edit drug details">✏️</button>
                              <button className="btn btn-secondary btn-sm" onClick={() => { setReceiveDrug(drug); setActionError(""); setBatchList([{ batchNumber: "", expiryDate: "", quantity: "" }]); }} title="Receive stock">📦</button>
                              <button className="btn btn-secondary btn-sm" onClick={() => { setReceiptsDrug(drug); setEditingReceipt(null); setActionError(""); }} title="View & Edit Store Records / Batches">📜</button>
                              <button className="btn btn-secondary btn-sm" onClick={() => { setTransferDrug(drug); setActionError(""); }} title="Transfer to shop" disabled={storeQty === 0}>→ Shop</button>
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
