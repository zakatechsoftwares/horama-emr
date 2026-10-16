"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import toast from "react-hot-toast";
import { SearchableSelect } from "@/components/SearchableSelect";

interface Bed {
  id: string;
  bedNo: string;
  status: string;
  admissions?: {
    patient: { firstName: string; lastName: string; hospitalNumber: string };
  }[];
}

interface WardService {
  id: string;
  name: string;
  category: string;
  price: number;
  isActive?: boolean;
}

interface Ward {
  id: string;
  name: string;
  description: string | null;
  beds: Bed[];
  serviceId?: string | null;
  service?: WardService | null;
}

const NEW_SERVICE = "__new__";

export default function AdminWardsPage() {
  const qc = useQueryClient();
  const [showWardModal, setShowWardModal] = useState(false);
  const [editWard, setEditWard] = useState<Ward | null>(null);
  // billingServiceId holds an existing Service's id, or NEW_SERVICE to create one
  // inline from newServicePrice/newServiceCategory. A ward can't bill an admission
  // fee without one (see wardController's POST /wards guard) — the discharge flow
  // recalculates this service's price as a per-night rate × nights stayed, so it
  // must exist before the ward can be used.
  const [wardForm, setWardForm] = useState({ name: "", description: "", beds: "", billingServiceId: "", newServiceCategory: "WARD", newServicePrice: "" });

  const [actionError, setActionError] = useState("");
  const [saving, setSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const { data: wards = [], isLoading } = useQuery<Ward[]>({
    queryKey: ["admin-wards"],
    queryFn: () => api.get("/wards").then((r) => r.data),
    refetchInterval: 30_000,
  });

  const { data: allServices = [] } = useQuery<WardService[]>({
    queryKey: ["services"],
    queryFn: () => api.get("/services").then((r) => r.data),
  });
  const wardServices = allServices.filter((s) => (s.category === "WARD" || s.category === "AMENITY_WARD") && s.isActive !== false);

  const fmt = (n: number) => `₦${Number(n).toLocaleString("en-NG")}`;

  const resetWardForm = () => setWardForm({ name: "", description: "", beds: "", billingServiceId: "", newServiceCategory: "WARD", newServicePrice: "" });

  const handleAddWard = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError("");

    const creatingNew = wardForm.billingServiceId === NEW_SERVICE;
    if (!wardForm.billingServiceId) {
      setActionError("Select a billing service, or choose \"+ Create new service\" and enter a price.");
      return;
    }
    if (creatingNew && (!wardForm.newServicePrice || parseFloat(wardForm.newServicePrice) <= 0)) {
      setActionError("Enter a per-night price for the new billing service.");
      return;
    }

    setSaving(true);
    try {
      let serviceId = wardForm.billingServiceId;
      if (creatingNew) {
        const resSvc = await api.post("/services", {
          name: `${wardForm.name} Admission`,
          code: `WARD-${wardForm.name.toUpperCase().replace(/[^A-Z0-9]/g, "-")}`,
          category: wardForm.newServiceCategory,
          price: parseFloat(wardForm.newServicePrice),
          description: `Per-night admission charge for ${wardForm.name}`,
        });
        serviceId = resSvc.data.id;
      }

      if (editWard) {
        await api.patch(`/wards/${editWard.id}`, { name: wardForm.name, description: wardForm.description, serviceId });
      } else {
        const bedNumbers = wardForm.beds
          ? wardForm.beds.split(",").map((b) => b.trim()).filter(Boolean)
          : [];
        await api.post("/wards", { name: wardForm.name, description: wardForm.description, beds: bedNumbers, serviceId });
      }

      qc.invalidateQueries({ queryKey: ["admin-wards"] });
      qc.invalidateQueries({ queryKey: ["services"] });
      setShowWardModal(false);
      setEditWard(null);
      resetWardForm();
    } catch (err: any) {
      setActionError(err.response?.data?.error || "Failed to save ward");
    } finally {
      setSaving(false);
    }
  };

  const openEditWard = (ward: Ward) => {
    setEditWard(ward);
    setWardForm({
      name: ward.name,
      description: ward.description || "",
      beds: "", // Initial beds are not editable here
      billingServiceId: ward.serviceId || "",
      newServiceCategory: "WARD",
      newServicePrice: "",
    });
    setShowWardModal(true);
  };

  const handleDeleteWard = async (ward: Ward) => {
    const hasActiveAdmissions = ward.beds.some((b) => b.status === "OCCUPIED");
    if (hasActiveAdmissions) {
      toast.error("Cannot delete ward while there are active patient admissions.");
      return;
    }

    const conf = window.confirm(
      `⚠️ WARNING: Deleting Ward "${ward.name}" will permanently delete all beds associated with it. This action cannot be undone. Are you sure you want to proceed?`
    );
    if (!conf) return;

    try {
      await api.delete(`/wards/${ward.id}`);
      qc.invalidateQueries({ queryKey: ["admin-wards"] });
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to delete ward");
    }
  };

  const handleAddBed = async (wardId: string) => {
    const bedNo = window.prompt("Enter new bed number / name:");
    if (!bedNo || !bedNo.trim()) return;

    try {
      await api.post(`/wards/${wardId}/beds`, { bedNo: bedNo.trim() });
      qc.invalidateQueries({ queryKey: ["admin-wards"] });
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to add bed");
    }
  };

  const handleEditBed = async (wardId: string, bed: Bed) => {
    const newBedNo = window.prompt(`Edit Bed Number for "${bed.bedNo}":`, bed.bedNo);
    if (!newBedNo || !newBedNo.trim() || newBedNo.trim() === bed.bedNo) return;

    try {
      await api.patch(`/wards/${wardId}/beds/${bed.id}`, { bedNo: newBedNo.trim() });
      qc.invalidateQueries({ queryKey: ["admin-wards"] });
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to edit bed");
    }
  };

  const handleDeleteBed = async (wardId: string, bed: Bed) => {
    if (bed.status === "OCCUPIED") {
      toast.error("Cannot delete an occupied bed.");
      return;
    }

    const conf = window.confirm(`⚠️ Are you sure you want to permanently delete Bed "${bed.bedNo}"?`);
    if (!conf) return;

    try {
      await api.delete(`/wards/${wardId}/beds/${bed.id}`);
      qc.invalidateQueries({ queryKey: ["admin-wards"] });
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to delete bed");
    }
  };

  const totalBeds = wards.reduce((sum, w) => sum + w.beds.length, 0);
  const occupiedBeds = wards.reduce((sum, w) => sum + w.beds.filter((b) => b.status === "OCCUPIED").length, 0);
  const availableBeds = totalBeds - occupiedBeds;

  return (
    <>
      <TopBar title="Wards & Beds" subtitle="Inpatient facility management" />
      <div className="page-content">

        {/* Add/Edit Ward Modal */}
        {showWardModal && (
          <div className="modal-backdrop">
            <div className="glass modal-content animate-fade-up" style={{ width: "100%", maxWidth: 540, padding: 28 }}>
              <h2 style={{ margin: "0 0 24px", fontSize: "1.125rem", fontWeight: 700 }}>
                {editWard ? `Edit Ward: ${editWard.name}` : "Create New Ward"}
              </h2>
              <form onSubmit={handleAddWard}>
                <div style={{ display: "flex", flexDirection: "column", gap: 16, marginBottom: 16 }}>
                  <div>
                    <label className="form-label">Ward Name *</label>
                    <input className="form-control" value={wardForm.name} onChange={(e) => setWardForm((p) => ({ ...p, name: e.target.value }))} required placeholder="e.g. Male Medical Ward" />
                  </div>
                  <div>
                    <label className="form-label">Description</label>
                    <input className="form-control" value={wardForm.description} onChange={(e) => setWardForm((p) => ({ ...p, description: e.target.value }))} placeholder="Optional description" />
                  </div>
                  {!editWard && (
                    <div>
                      <label className="form-label">Initial Beds (comma-separated bed numbers)</label>
                      <input className="form-control" value={wardForm.beds} onChange={(e) => setWardForm((p) => ({ ...p, beds: e.target.value }))} placeholder="e.g. A1, A2, A3, A4" />
                    </div>
                  )}

                  <div style={{ borderTop: "1px solid var(--border-color)", paddingTop: 16 }}>
                    <label className="form-label">Billing Service *</label>
                    <SearchableSelect
                      className="form-control"
                      value={wardForm.billingServiceId}
                      onChange={(e) => setWardForm((p) => ({ ...p, billingServiceId: e.target.value }))}
                      required
                    >
                      <option value="">-- Select a billing service --</option>
                      {wardServices.map((s) => (
                        <option key={s.id} value={s.id}>{s.name} ({s.category === "AMENITY_WARD" ? "Amenity" : "Ward"}, {fmt(s.price)}/night)</option>
                      ))}
                      <option value={NEW_SERVICE}>+ Create new service</option>
                    </SearchableSelect>
                    <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: 6 }}>
                      The patient is charged this as a per-night rate: one night at admission, then the full stay recalculated at discharge.
                    </div>
                  </div>

                  {wardForm.billingServiceId === NEW_SERVICE && (
                    <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                      <div>
                        <label className="form-label">Category *</label>
                        <SearchableSelect className="form-control" value={wardForm.newServiceCategory} onChange={(e) => setWardForm((p) => ({ ...p, newServiceCategory: e.target.value }))}>
                          <option value="WARD">Ward</option>
                          <option value="AMENITY_WARD">Amenity</option>
                        </SearchableSelect>
                      </div>
                      <div>
                        <label className="form-label">Price per Night (₦) *</label>
                        <input type="number" className="form-control" value={wardForm.newServicePrice} onChange={(e) => setWardForm((p) => ({ ...p, newServicePrice: e.target.value }))} required min="0.01" step="0.01" placeholder="e.g. 50000" />
                      </div>
                    </div>
                  )}
                </div>
                {actionError && (
                  <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-sm)", color: "var(--red-400)", marginBottom: 16, fontSize: "0.875rem" }}>
                    ⚠️ {actionError}
                  </div>
                )}
                <div style={{ display: "flex", gap: 10 }}>
                  <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? "Saving..." : `✅ ${editWard ? "Save Changes" : "Create Ward"}`}</button>
                  <button type="button" className="btn btn-secondary" onClick={() => { setShowWardModal(false); setEditWard(null); resetWardForm(); }}>Cancel</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* KPI Cards */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 20, marginBottom: 24 }}>
          <div className="glass animate-fade-up" style={{ padding: 20, animationDelay: "0ms" }}>
            <div style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginBottom: 8 }}>Total Wards</div>
            <div style={{ fontSize: "2rem", fontWeight: 700, color: "var(--teal-400)" }}>{wards.length}</div>
          </div>
          <div className="glass animate-fade-up" style={{ padding: 20, animationDelay: "50ms" }}>
            <div style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginBottom: 8 }}>Total Beds</div>
            <div style={{ fontSize: "2rem", fontWeight: 700 }}>{totalBeds}</div>
          </div>
          <div className="glass animate-fade-up" style={{ padding: 20, animationDelay: "100ms" }}>
            <div style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginBottom: 8 }}>Occupied</div>
            <div style={{ fontSize: "2rem", fontWeight: 700, color: "var(--red-400)" }}>{occupiedBeds}</div>
          </div>
          <div className="glass animate-fade-up" style={{ padding: 20, animationDelay: "150ms" }}>
            <div style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginBottom: 8 }}>Available</div>
            <div style={{ fontSize: "2rem", fontWeight: 700, color: "var(--green-400)" }}>{availableBeds}</div>
          </div>
        </div>

        {/* Header + Add Button */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
          <h2 style={{ margin: 0, fontSize: "1rem", fontWeight: 600 }}>Ward Layout</h2>
          <button className="btn btn-primary" onClick={() => { setEditWard(null); resetWardForm(); setShowWardModal(true); }}>+ Add Ward</button>
        </div>

        {isLoading && (
          <div className="glass" style={{ padding: "48px 24px", textAlign: "center", color: "var(--text-muted)" }}>
            Loading ward layout...
          </div>
        )}
        {!isLoading && wards.length === 0 && (
          <div className="glass" style={{ padding: "48px 24px", textAlign: "center", color: "var(--text-muted)" }}>
            No wards configured yet. Create your first ward above.
          </div>
        )}

        {/* Wards Grid */}
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          {wards.map((ward) => {
            const occ = ward.beds.filter((b) => b.status === "OCCUPIED").length;
            const occupancyPct = ward.beds.length > 0 ? Math.round((occ / ward.beds.length) * 100) : 0;
            return (
              <div key={ward.id} className="glass animate-fade-up" style={{ padding: 24 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 }}>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <div style={{ fontWeight: 700, fontSize: "1.05rem" }}>{ward.name}</div>
                      <button className="btn btn-secondary btn-sm" onClick={() => openEditWard(ward)}>Edit</button>
                      <button className="btn btn-secondary btn-sm" style={{ color: "var(--red-400)" }} onClick={() => handleDeleteWard(ward)}>Delete</button>
                    </div>
                    {ward.description && <div style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginTop: 4 }}>{ward.description}</div>}
                    {ward.service ? (
                      <div style={{ fontSize: "0.78rem", color: "var(--teal-400)", marginTop: 4 }}>
                        💰 {ward.service.name} — {fmt(ward.service.price)}/night
                      </div>
                    ) : (
                      <div style={{ fontSize: "0.78rem", color: "var(--red-400)", marginTop: 4, fontWeight: 600 }}>
                        ⚠️ No billing service linked — admissions to this ward are not being charged. Click Edit to fix.
                      </div>
                    )}
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontWeight: 700, color: occupancyPct > 75 ? "var(--red-400)" : "var(--green-400)" }}>
                      {occupancyPct}% Occupied
                    </div>
                    <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{occ}/{ward.beds.length} beds</div>
                  </div>
                </div>

                {/* Occupancy bar */}
                <div style={{ height: 6, background: "rgba(255,255,255,0.08)", borderRadius: 3, marginBottom: 20, overflow: "hidden" }}>
                  <div style={{ height: "100%", width: `${occupancyPct}%`, background: occupancyPct > 75 ? "var(--red-400)" : "var(--teal-500)", borderRadius: 3, transition: "width 0.4s ease" }} />
                </div>

                {/* Bed list header + Add Bed button */}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                  <span style={{ fontSize: "0.8rem", color: "var(--text-muted)", fontWeight: 600, textTransform: "uppercase" }}>Bed Layout</span>
                  <button className="btn btn-secondary btn-sm" onClick={() => handleAddBed(ward.id)}>+ Add Bed</button>
                </div>

                {/* Bed grid */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(130px, 1fr))", gap: 10 }}>
                  {ward.beds.map((bed) => {
                    const isOccupied = bed.status === "OCCUPIED";
                    const patient = bed.admissions?.[0]?.patient;
                    return (
                      <div key={bed.id} style={{
                        padding: "10px 12px",
                        borderRadius: "var(--radius-md)",
                        border: `1px solid ${isOccupied ? "rgba(239,68,68,0.3)" : "rgba(34,197,94,0.3)"}`,
                        background: isOccupied ? "rgba(239,68,68,0.07)" : "rgba(34,197,94,0.05)",
                        position: "relative"
                      }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                          <span style={{ fontWeight: 700, fontSize: "0.875rem" }}>🛏️ {bed.bedNo}</span>
                          {!isOccupied && (
                            <div style={{ display: "flex", gap: 6, fontSize: "0.75rem" }}>
                              <button type="button" onClick={() => handleEditBed(ward.id, bed)} style={{ border: "none", background: "none", cursor: "pointer", padding: 0, opacity: 0.6 }} title="Edit Bed">✏️</button>
                              <button type="button" onClick={() => handleDeleteBed(ward.id, bed)} style={{ border: "none", background: "none", cursor: "pointer", padding: 0, opacity: 0.6, color: "var(--red-400)" }} title="Delete Bed">✕</button>
                            </div>
                          )}
                        </div>
                        {isOccupied && patient ? (
                          <>
                            <div style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--text-default)", lineHeight: 1.3 }}>{(patient.firstName + ' ' + patient.lastName)}</div>
                            <div style={{ fontSize: "0.7rem", color: "var(--teal-400)" }}>{patient.hospitalNumber}</div>
                          </>
                        ) : (
                          <div style={{ fontSize: "0.75rem", color: "var(--green-400)" }}>Available</div>
                        )}
                      </div>
                    );
                  })}
                  {ward.beds.length === 0 && (
                    <div style={{ gridColumn: "1 / -1", color: "var(--text-muted)", fontSize: "0.875rem" }}>No beds assigned to this ward.</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

      </div>
    </>
  );
}
