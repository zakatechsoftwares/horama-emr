"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import toast from "react-hot-toast";

interface Bed {
  id: string;
  bedNo: string;
  status: string;
  admissions?: {
    patient: { firstName: string; lastName: string; hospitalNumber: string };
  }[];
}

interface Ward {
  id: string;
  name: string;
  description: string | null;
  beds: Bed[];
  serviceId?: string | null;
}

export default function AdminWardsPage() {
  const qc = useQueryClient();
  const [showWardModal, setShowWardModal] = useState(false);
  const [editWard, setEditWard] = useState<Ward | null>(null);
  const [wardForm, setWardForm] = useState({ name: "", description: "", beds: "" });
  
  // Billing service prefill states
  const [showServiceModal, setShowServiceModal] = useState(false);
  const [createdWardId, setCreatedWardId] = useState<string | null>(null);
  const [serviceForm, setServiceForm] = useState({ name: "", code: "", category: "WARD", price: "", description: "" });

  const [actionError, setActionError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  const { data: wards = [], isLoading } = useQuery<Ward[]>({
    queryKey: ["admin-wards"],
    queryFn: () => api.get("/wards").then((r) => r.data),
    refetchInterval: 30_000,
  });

  const handleAddWard = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError("");
    try {
      if (editWard) {
        await api.patch(`/wards/${editWard.id}`, { name: wardForm.name, description: wardForm.description });
        qc.invalidateQueries({ queryKey: ["admin-wards"] });
        setShowWardModal(false);
        setEditWard(null);
        setWardForm({ name: "", description: "", beds: "" });
      } else {
        const bedNumbers = wardForm.beds
          ? wardForm.beds.split(",").map((b) => b.trim()).filter(Boolean)
          : [];
        const res = await api.post("/wards", { name: wardForm.name, description: wardForm.description, beds: bedNumbers });
        const createdWard = res.data;
        qc.invalidateQueries({ queryKey: ["admin-wards"] });
        setShowWardModal(false);
        setWardForm({ name: "", description: "", beds: "" });

        // Prefill Service Modal
        setCreatedWardId(createdWard.id);
        setServiceForm({
          name: `${createdWard.name} Admission`,
          code: `WARD-${createdWard.name.toUpperCase().replace(/[^A-Z0-9]/g, "-")}`,
          category: "WARD",
          price: "",
          description: `Daily admission charge for ${createdWard.name}`
        });
        setShowServiceModal(true);
      }
    } catch (err: any) {
      setActionError(err.response?.data?.error || "Failed to save ward");
    }
  };

  const handleAddService = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError("");
    if (!serviceForm.price || parseFloat(serviceForm.price) < 0) {
      setActionError("Price is a mandatory field.");
      return;
    }
    try {
      // 1. Create Service
      const resSvc = await api.post("/services", {
        name: serviceForm.name,
        code: serviceForm.code || undefined,
        category: serviceForm.category,
        price: parseFloat(serviceForm.price),
        description: serviceForm.description
      });
      const createdService = resSvc.data;

      // 2. Link Ward to Service
      if (createdWardId) {
        await api.patch(`/wards/${createdWardId}`, { serviceId: createdService.id });
      }

      qc.invalidateQueries({ queryKey: ["admin-wards"] });
      setShowServiceModal(false);
      setCreatedWardId(null);
    } catch (err: any) {
      setActionError(err.response?.data?.error || "Failed to create ward billing service");
    }
  };

  const openEditWard = (ward: Ward) => {
    setEditWard(ward);
    setWardForm({
      name: ward.name,
      description: ward.description || "",
      beds: "" // Initial beds are not editable here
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
          <div style={{ position: "fixed", inset: 0, background: "rgba(4,13,26,0.85)", zIndex: 200, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
            <div className="glass animate-fade-up" style={{ width: "100%", maxWidth: 480, padding: 28 }}>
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
                </div>
                {actionError && (
                  <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-sm)", color: "var(--red-400)", marginBottom: 16, fontSize: "0.875rem" }}>
                    ⚠️ {actionError}
                  </div>
                )}
                <div style={{ display: "flex", gap: 10 }}>
                  <button type="submit" className="btn btn-primary">✅ {editWard ? "Save Changes" : "Create Ward"}</button>
                  <button type="button" className="btn btn-secondary" onClick={() => { setShowWardModal(false); setEditWard(null); setWardForm({ name: "", description: "", beds: "" }); }}>Cancel</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Add New Service Modal (Ward Billing) */}
        {showServiceModal && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(4,13,26,0.85)", zIndex: 200, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
            <div className="glass animate-fade-up" style={{ width: "100%", maxWidth: 540, padding: 28 }}>
              <h2 style={{ margin: "0 0 24px", fontSize: "1.125rem", fontWeight: 700 }}>Add New Service (Ward Billing)</h2>
              <form onSubmit={handleAddService}>
                <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <label className="form-label">Service Name *</label>
                    <input className="form-control" value={serviceForm.name} onChange={(e) => setServiceForm(p => ({ ...p, name: e.target.value }))} required placeholder="e.g. Female Ward Admission" />
                  </div>
                  <div>
                    <label className="form-label">Code</label>
                    <input className="form-control" value={serviceForm.code} onChange={(e) => setServiceForm(p => ({ ...p, code: e.target.value }))} placeholder="e.g. WARD-001" />
                  </div>
                  <div>
                    <label className="form-label">Category *</label>
                    <select className="form-control" value={serviceForm.category} onChange={(e) => setServiceForm(p => ({ ...p, category: e.target.value }))}>
                      <option value="WARD">WARD</option>
                      <option value="AMENITY_WARD">AMENITY_WARD</option>
                    </select>
                  </div>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <label className="form-label">Price (₦) *</label>
                    <input type="number" className="form-control" value={serviceForm.price} onChange={(e) => setServiceForm(p => ({ ...p, price: e.target.value }))} required min="0" step="0.01" placeholder="Enter admission charge (mandatory)" />
                  </div>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <label className="form-label">Description</label>
                    <input className="form-control" value={serviceForm.description} onChange={(e) => setServiceForm(p => ({ ...p, description: e.target.value }))} placeholder="Optional description" />
                  </div>
                </div>
                {actionError && (
                  <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-sm)", color: "var(--red-400)", marginBottom: 16, fontSize: "0.875rem" }}>
                    ⚠️ {actionError}
                  </div>
                )}
                <div style={{ display: "flex", gap: 10 }}>
                  <button type="submit" className="btn btn-primary">✅ Add Service</button>
                  <button type="button" className="btn btn-secondary" onClick={() => { setShowServiceModal(false); setCreatedWardId(null); }}>Skip Service Link</button>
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
          <button className="btn btn-primary" onClick={() => { setEditWard(null); setShowWardModal(true); }}>+ Add Ward</button>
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
