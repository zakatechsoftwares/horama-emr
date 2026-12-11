"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import toast from "react-hot-toast";
import { SearchableSelect } from "@/components/SearchableSelect";

interface BirthCertificateModalProps {
  initialMother?: any;
  onClose: () => void;
  onSuccess: (newCert: any) => void;
}

export function BirthCertificateModal({ initialMother, onClose, onSuccess }: BirthCertificateModalProps) {
  const [motherSearch, setMotherSearch] = useState("");
  const [selectedMother, setSelectedMother] = useState<any>(initialMother || null);

  const [formData, setFormData] = useState({
    childName: "",
    dateOfBirth: new Date().toISOString().split("T")[0],
    timeOfBirth: "",
    sex: "Male",
    birthWeightKg: "",
    motherName: "",
    fatherName: "",
    deliveryMode: "SVD",
    placeOfBirth: "",
  });

  const [submitting, setSubmitting] = useState(false);

  // Search mother patients
  const { data: motherResults, isLoading: searchingMothers } = useQuery({
    queryKey: ["mother-search-modal", motherSearch],
    queryFn: () => api.get(`/patients?q=${motherSearch}&limit=10`).then((r) => r.data),
    enabled: motherSearch.length >= 2,
  });

  const mothers = Array.isArray(motherResults) ? motherResults : motherResults?.data || [];

  const handleSelectMother = (m: any) => {
    setSelectedMother(m);
    setFormData((prev) => ({
      ...prev,
      motherName: `${m.firstName} ${m.lastName}`,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.childName.trim()) {
      toast.error("Child name is required");
      return;
    }
    if (!formData.motherName.trim()) {
      toast.error("Mother name is required");
      return;
    }

    if (!formData.placeOfBirth.trim()) {
      toast.error("Actual place of birth is required");
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.post("/certificates/birth-certificates", {
        motherPatientId: selectedMother?.id || null,
        ...formData,
      });
      toast.success("Birth Certificate issued successfully");
      onSuccess(res.data);
    } catch (err: any) {
      console.error(err);
      toast.error(err.response?.data?.error || "Failed to issue birth certificate");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="glass modal-content animate-fade-up" style={{ width: "700px", padding: "24px", maxHeight: "90vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h3 className="section-title" style={{ margin: 0 }}>👶 Issue Official Birth Certificate</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>✕</button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Mother Patient Link (Optional) */}
          <div>
            <label className="form-label">Link Mother's Hospital Record (Optional)</label>
            {!selectedMother ? (
              <div>
                <input
                  type="text"
                  className="form-control"
                  placeholder="🔍 Type mother's name, hospital number, or phone..."
                  value={motherSearch}
                  onChange={(e) => setMotherSearch(e.target.value)}
                />
                {searchingMothers && <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 4 }}>Searching...</div>}
                {mothers.length > 0 && (
                  <div style={{ marginTop: 8, background: "var(--bg-card)", border: "1px solid var(--border-color)", borderRadius: 6, maxHeight: 150, overflowY: "auto" }}>
                    {mothers.map((m: any) => (
                      <div
                        key={m.id}
                        onClick={() => handleSelectMother(m)}
                        style={{ padding: "8px 12px", borderBottom: "1px solid rgba(255,255,255,0.05)", cursor: "pointer", display: "flex", justifyContent: "space-between", fontSize: "0.85rem" }}
                        className="hover-bg"
                      >
                        <div>
                          <strong>{m.firstName} {m.lastName}</strong>
                        </div>
                        <div style={{ fontFamily: "monospace", color: "var(--teal-400)" }}>{m.hospitalNumber}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div style={{ padding: "10px 14px", background: "rgba(20, 184, 166, 0.1)", border: "1px solid var(--teal-500)", borderRadius: 6, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <strong style={{ fontSize: "0.95rem" }}>Mother: {selectedMother.firstName} {selectedMother.lastName}</strong>
                  <span style={{ color: "var(--teal-400)", fontFamily: "monospace", marginLeft: 12 }}>{selectedMother.hospitalNumber}</span>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelectedMother(null)}>Change</button>
              </div>
            )}
          </div>

          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            {/* Child Name */}
            <div style={{ gridColumn: "span 2" }}>
              <label className="form-label">Child's Full Name</label>
              <input
                type="text"
                className="form-control"
                placeholder="e.g. Baby Emmanuel Okafor"
                value={formData.childName}
                onChange={(e) => setFormData({ ...formData, childName: e.target.value })}
                required
              />
            </div>

            {/* DOB & Time */}
            <div>
              <label className="form-label">Date of Birth</label>
              <input
                type="date"
                className="form-control"
                value={formData.dateOfBirth}
                onChange={(e) => setFormData({ ...formData, dateOfBirth: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="form-label">Time of Birth</label>
              <input
                type="time"
                className="form-control"
                value={formData.timeOfBirth}
                onChange={(e) => setFormData({ ...formData, timeOfBirth: e.target.value })}
              />
            </div>

            {/* Sex & Weight */}
            <div>
              <label className="form-label">Sex / Gender</label>
              <SearchableSelect
                className="form-control"
                value={formData.sex}
                onChange={(e) => setFormData({ ...formData, sex: e.target.value })}
              >
                <option value="Male">Male</option>
                <option value="Female">Female</option>
              </SearchableSelect>
            </div>
            <div>
              <label className="form-label">Birth Weight (kg)</label>
              <input
                type="number"
                step="0.01"
                className="form-control"
                placeholder="3.4"
                value={formData.birthWeightKg}
                onChange={(e) => setFormData({ ...formData, birthWeightKg: e.target.value })}
              />
            </div>

            {/* Mother Name & Father Name */}
            <div>
              <label className="form-label">Mother's Full Name</label>
              <input
                type="text"
                className="form-control"
                placeholder="Mother's name"
                value={formData.motherName}
                onChange={(e) => setFormData({ ...formData, motherName: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="form-label">Father's Full Name</label>
              <input
                type="text"
                className="form-control"
                placeholder="Father's name (Optional)"
                value={formData.fatherName}
                onChange={(e) => setFormData({ ...formData, fatherName: e.target.value })}
              />
            </div>

            {/* Delivery Mode & Place */}
            <div>
              <label className="form-label">Mode of Delivery</label>
              <SearchableSelect
                className="form-control"
                value={formData.deliveryMode}
                onChange={(e) => setFormData({ ...formData, deliveryMode: e.target.value })}
              >
                <option value="SVD">Spontaneous Vaginal Delivery (SVD)</option>
                <option value="CS">Caesarean Section (CS)</option>
                <option value="Instrumental">Instrumental / Vacuum Delivery</option>
                <option value="Breech">Breech Delivery</option>
              </SearchableSelect>
            </div>
            <div>
              <label className="form-label">Place of Birth</label>
              <input
                type="text"
                className="form-control"
                value={formData.placeOfBirth}
                onChange={(e) => setFormData({ ...formData, placeOfBirth: e.target.value })}
              />
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? "Issuing..." : "👶 Issue Birth Certificate"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
