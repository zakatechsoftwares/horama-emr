"use client";
import { childRangeTemplate, daysToAge, ageToDays } from "@/lib/childLabRanges";
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { SearchableSelect } from "@/components/SearchableSelect";
import { formatExponents } from "@/lib/labFormat";
import { useAuthStore } from "@/store/authStore";
import toast from "react-hot-toast";
import { matchesSearch } from "@/lib/search";

interface NamedRange {
  label: string;
  rangeText: string;
  // Who the range applies to (optional): age band [minAgeDays, maxAgeDays) and sex.
  minAgeDays?: number | null;
  maxAgeDays?: number | null;
  sex?: string | null;
}

interface LabParameter {
  id: string;
  name: string;
  unit: string | null;
  refRange: string | null;
  referenceRanges?: NamedRange[];
  criticalLow?: number | null;
  criticalHigh?: number | null;
}

interface Service {
  id: string;
  name: string;
  category: string;
  resultTemplate: string | null;
  labDiscipline: string | null;
}

const LAB_DISCIPLINE_LABELS: Record<string, string> = {
  HAEMATOLOGY: "Haematology",
  IMMUNOLOGY: "Immunology",
  CHEMICAL_PATHOLOGY: "Chemical Pathology",
  MICROBIOLOGY: "Microbiology",
  HISTOPATHOLOGY: "Histopathology",
};

// Critical limits are kept as text in the form (blank = no limit); the server parses them.
type ParamFormData = { name: string; unit: string; refRange: string; referenceRanges: NamedRange[]; criticalLow: string; criticalHigh: string };

const EMPTY_FORM: ParamFormData = { name: "", unit: "", refRange: "", referenceRanges: [], criticalLow: "", criticalHigh: "" };


/** Age bound edited as a number + unit, stored in days. */
function AgeBoundInput({ days, onChange }: { days: number | null; onChange: (d: number | null) => void }) {
  const init = daysToAge(days);
  const [value, setValue] = useState(init.value);
  const [unit, setUnit] = useState<"days" | "months" | "years">(init.unit);
  const push = (v: string, u: typeof unit) => { setValue(v); setUnit(u); onChange(ageToDays(v, u)); };
  return (
    <span style={{ display: "inline-flex", gap: 4 }}>
      <input type="number" min={0} step="any" className="form-control" style={{ width: 70, padding: "2px 6px" }} value={value} onChange={(e) => push(e.target.value, unit)} />
      <select className="form-control" style={{ width: 90, padding: "2px 6px" }} value={unit} onChange={(e) => push(value, e.target.value as typeof unit)}>
        <option value="days">days</option>
        <option value="months">months</option>
        <option value="years">years</option>
      </select>
    </span>
  );
}

export default function LabParametersPage() {
  const qc = useQueryClient();
  const { user } = useAuthStore();
  const canSetLabDiscipline = user?.role === "ADMIN" || (user?.role === "LAB_SCIENTIST" && user?.isHeadOfCadre === true);
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<ParamFormData>(EMPTY_FORM);
  const [error, setError] = useState("");

  const [selectedServiceId, setSelectedServiceId] = useState("");
  const [paramFilter, setParamFilter] = useState("");
  const [toAdd, setToAdd] = useState<string[]>([]);

  const { data: parameters = [] } = useQuery<LabParameter[]>({
    queryKey: ["lab-parameters"],
    queryFn: () => api.get("/investigations/parameters").then((res) => res.data),
  });

  const { data: services = [] } = useQuery<Service[]>({
    queryKey: ["services"],
    queryFn: () => api.get("/services").then((res) => res.data),
  });
  // Lab-type tests aren't consistently categorized LABORATORY in this catalog — many
  // predate that category and are still tagged the older, catch-all INVESTIGATION
  // (e.g. "Liver Function Tests", "Full Blood Count"), so this must stay as broad as
  // resultFormatEligibleServices below or those tests silently can't have parameters attached.
  const labServices = useMemo(
    () => services.filter((s) => s.category === "LABORATORY" || s.category === "INVESTIGATION").sort((a, b) => a.name.localeCompare(b.name)),
    [services]
  );

  const { data: testParams = [], isLoading: testParamsLoading } = useQuery<LabParameter[]>({
    queryKey: ["test-lab-parameters", selectedServiceId],
    queryFn: () => api.get(`/investigations/parameters/by-service/${selectedServiceId}`).then((res) => res.data),
    enabled: !!selectedServiceId,
  });

  const selectedService = useMemo(
    () => labServices.find((s) => s.id === selectedServiceId),
    [labServices, selectedServiceId]
  );

  const closeModal = () => {
    setShowModal(false);
    setEditingId(null);
    setFormData(EMPTY_FORM);
    setError("");
  };

  const attachMut = useMutation({
    mutationFn: (labParameterIds: string[]) =>
      api.post(`/investigations/parameters/by-service/${selectedServiceId}`, { labParameterIds }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["test-lab-parameters", selectedServiceId] });
      setToAdd([]);
      setParamFilter("");
    },
    onError: () => toast.error("Failed to add parameters to this test"),
  });

  const createMut = useMutation({
    mutationFn: (data: ParamFormData) =>
      api.post("/investigations/parameters", data).then((res) => res.data as LabParameter),
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: ["lab-parameters"] });
      if (selectedServiceId) {
        attachMut.mutate([created.id]);
      }
      closeModal();
    },
    onError: (err: any) => setError(err.response?.data?.error || "Failed to create parameter"),
  });

  const updateMut = useMutation({
    mutationFn: (data: { id: string } & ParamFormData) => api.patch(`/investigations/parameters/${data.id}`, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["lab-parameters"] });
      qc.invalidateQueries({ queryKey: ["test-lab-parameters", selectedServiceId] });
      closeModal();
    },
    onError: (err: any) => setError(err.response?.data?.error || "Failed to update parameter"),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.delete(`/investigations/parameters/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["lab-parameters"] });
      qc.invalidateQueries({ queryKey: ["test-lab-parameters", selectedServiceId] });
      closeModal();
    },
    onError: () => toast.error("Failed to delete parameter"),
  });

  const detachMut = useMutation({
    mutationFn: (paramId: string) =>
      api.delete(`/investigations/parameters/by-service/${selectedServiceId}/${paramId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["test-lab-parameters", selectedServiceId] }),
    onError: () => toast.error("Failed to remove parameter from this test"),
  });

  const reorderMut = useMutation({
    mutationFn: (labParameterIds: string[]) =>
      api.patch(`/investigations/parameters/by-service/${selectedServiceId}/reorder`, { labParameterIds }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["test-lab-parameters", selectedServiceId] }),
  });

  const resultFormatMut = useMutation({
    mutationFn: ({ serviceId, resultTemplate }: { serviceId: string; resultTemplate: string }) =>
      api.patch(`/services/${serviceId}/result-format`, { resultTemplate: resultTemplate || null }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["services"] });
      toast.success("Result format updated");
    },
    onError: (err: any) => toast.error(err.response?.data?.error || "Failed to update result format"),
  });

  const [formatServiceId, setFormatServiceId] = useState("");
  // Lab-type tests aren't consistently categorized LABORATORY in this catalog — many
  // predate that category and are still tagged the older, catch-all INVESTIGATION
  // (e.g. "Blood Culture"), so this list is deliberately broader than labServices above.
  const resultFormatEligibleServices = useMemo(
    () => services.filter((s) => s.category === "LABORATORY" || s.category === "INVESTIGATION").sort((a, b) => a.name.localeCompare(b.name)),
    [services]
  );
  const formatService = useMemo(() => resultFormatEligibleServices.find((s) => s.id === formatServiceId), [resultFormatEligibleServices, formatServiceId]);

  const labDisciplineMut = useMutation({
    mutationFn: ({ serviceId, labDiscipline }: { serviceId: string; labDiscipline: string }) =>
      api.patch(`/services/${serviceId}/lab-discipline`, { labDiscipline: labDiscipline || null }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["services"] });
      toast.success("Lab discipline updated");
    },
    onError: (err: any) => toast.error(err.response?.data?.error || "Failed to update lab discipline"),
  });

  const moveTestParam = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= testParams.length) return;
    const reordered = [...testParams];
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    reorderMut.mutate(reordered.map((p) => p.id));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = { ...formData, referenceRanges: formData.referenceRanges.filter((r) => r.label.trim() && r.rangeText.trim()) };
    if (editingId) {
      updateMut.mutate({ id: editingId, ...cleaned });
    } else {
      createMut.mutate(cleaned);
    }
  };

  const openCreateModal = () => {
    setEditingId(null);
    setFormData(EMPTY_FORM);
    setError("");
    setShowModal(true);
  };

  const openEditModal = (param: LabParameter) => {
    setEditingId(param.id);
    setFormData({
      name: param.name, unit: param.unit || "", refRange: param.refRange || "", referenceRanges: param.referenceRanges || [],
      criticalLow: param.criticalLow != null ? String(param.criticalLow) : "",
      criticalHigh: param.criticalHigh != null ? String(param.criticalHigh) : "",
    });
    setError("");
    setShowModal(true);
  };

  const handleDelete = () => {
    if (!editingId) return;
    if (confirm("Delete this parameter? It will be removed from every test it's attached to.")) {
      deleteMut.mutate(editingId);
    }
  };

  const attachedIds = useMemo(() => new Set(testParams.map((p) => p.id)), [testParams]);
  const availableToAttach = useMemo(
    () =>
      parameters
        .filter((p) => !attachedIds.has(p.id))
        .filter((p) => matchesSearch(paramFilter, p.name)),
    [parameters, attachedIds, paramFilter]
  );

  const toggleToAdd = (id: string) => {
    setToAdd((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <>
      <TopBar title="Standard Lab Parameters" subtitle="Manage which parameters make up each laboratory test" />
      <div className="page-content">
        <div className="glass animate-fade-up" style={{ marginBottom: 20 }}>
          <div style={{ padding: "16px 24px", borderBottom: "1px solid var(--border-color)" }}>
            <div className="section-title">Result Format</div>
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 4 }}>
              Choose how result entry works for a test — Standard (structured parameters or free text),
              Microscopy, Culture &amp; Sensitivity (MCS), or Blood Grouping.
            </div>
          </div>
          <div style={{ padding: 24, display: "flex", flexDirection: "column", gap: 16, maxWidth: 420 }}>
            <div>
              <label className="form-label">Test</label>
              <SearchableSelect
                className="form-control"
                value={formatServiceId}
                onChange={(e) => setFormatServiceId(e.target.value)}
              >
                <option value="">-- Select a test --</option>
                {resultFormatEligibleServices.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </SearchableSelect>
            </div>
            {formatService && (
              <div>
                <label className="form-label">Format</label>
                <SearchableSelect
                  className="form-control"
                  value={formatService.resultTemplate || ""}
                  onChange={(e) => resultFormatMut.mutate({ serviceId: formatService.id, resultTemplate: e.target.value })}
                  disabled={resultFormatMut.isPending}
                >
                  <option value="">Standard (auto-detect / free text)</option>
                  <option value="MCS">Microscopy, Culture &amp; Sensitivity (MCS)</option>
                  <option value="BLOOD_GROUPING">Blood Grouping</option>
                </SearchableSelect>
              </div>
            )}
            {formatService && (
              <div>
                <label className="form-label">Lab Discipline</label>
                <SearchableSelect
                  className="form-control"
                  value={formatService.labDiscipline || ""}
                  onChange={(e) => labDisciplineMut.mutate({ serviceId: formatService.id, labDiscipline: e.target.value })}
                  disabled={!canSetLabDiscipline || labDisciplineMut.isPending}
                >
                  <option value="">Unclassified</option>
                  {Object.entries(LAB_DISCIPLINE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </SearchableSelect>
                {!canSetLabDiscipline && (
                  <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 6 }}>
                    Only the head of the laboratory scientist cadre can change a test's discipline.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="glass animate-fade-up">
          <div style={{ padding: "16px 24px", borderBottom: "1px solid var(--border-color)" }}>
            <div className="section-title">Test Parameters</div>
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 4 }}>
              Choose which standard parameters make up each laboratory test, so result entry shows the
              right fields automatically instead of a generic list.
            </div>
          </div>

          <div style={{ padding: 24, display: "flex", flexDirection: "column", gap: 20 }}>
            <div style={{ maxWidth: 420 }}>
              <label className="form-label">Laboratory Test</label>
              <SearchableSelect
                className="form-control"
                value={selectedServiceId}
                onChange={(e) => { setSelectedServiceId(e.target.value); setToAdd([]); setParamFilter(""); }}
              >
                <option value="">-- Select a laboratory test --</option>
                {labServices.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </SearchableSelect>
              {labServices.length === 0 && (
                <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: 6 }}>
                  No active services under the LABORATORY category yet.
                </div>
              )}
            </div>

            {selectedServiceId && (
              <div className="max-lg:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24 }}>
                {/* Currently attached */}
                <div>
                  <div style={{ fontWeight: 700, marginBottom: 10, fontSize: "0.85rem", color: "var(--text-secondary)", textTransform: "uppercase", letterSpacing: "0.02em" }}>
                    Attached Parameters ({testParams.length})
                  </div>
                  {testParamsLoading ? (
                    <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>Loading...</div>
                  ) : testParams.length === 0 ? (
                    <div style={{ color: "var(--text-muted)", fontSize: "0.85rem", padding: 16, background: "rgba(255,255,255,0.02)", borderRadius: 8 }}>
                      No parameters attached to this test yet. Add some from the right.
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      {testParams.map((p, idx) => (
                        <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", background: "rgba(255,255,255,0.02)", border: "1px solid var(--border-color)", borderRadius: 8 }}>
                          <div style={{ flex: 1 }}>
                            <div style={{ fontWeight: 600, fontSize: "0.88rem" }}>{p.name}</div>
                            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{p.unit || "no unit"} · {p.refRange ? formatExponents(p.refRange) : "no range set"}
                            {(p.referenceRanges?.length ?? 0) > 0 && ` · +${p.referenceRanges!.length} named range${p.referenceRanges!.length === 1 ? "" : "s"}`}</div>
                          </div>
                          <button className="btn btn-secondary btn-sm" title="Edit parameter" onClick={() => openEditModal(p)}>Edit</button>
                          <button className="btn btn-secondary btn-sm" title="Move up" disabled={idx === 0 || reorderMut.isPending} onClick={() => moveTestParam(idx, -1)}>↑</button>
                          <button className="btn btn-secondary btn-sm" title="Move down" disabled={idx === testParams.length - 1 || reorderMut.isPending} onClick={() => moveTestParam(idx, 1)}>↓</button>
                          <button className="btn btn-danger btn-sm" title="Remove from test" disabled={detachMut.isPending} onClick={() => detachMut.mutate(p.id)}>✕</button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Add more */}
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                    <div style={{ fontWeight: 700, fontSize: "0.85rem", color: "var(--text-secondary)", textTransform: "uppercase", letterSpacing: "0.02em" }}>
                      Add Parameters
                    </div>
                    <button className="btn btn-primary btn-sm" onClick={openCreateModal}>+ New Parameter</button>
                  </div>
                  <input
                    className="form-control"
                    placeholder="Search standard parameters..."
                    value={paramFilter}
                    onChange={(e) => setParamFilter(e.target.value)}
                    style={{ marginBottom: 10 }}
                  />
                  <div style={{ maxHeight: 260, overflowY: "auto", border: "1px solid var(--border-color)", borderRadius: 8 }}>
                    {availableToAttach.length === 0 ? (
                      <div style={{ padding: 16, color: "var(--text-muted)", fontSize: "0.85rem" }}>
                        {parameters.length === 0 ? "No standard parameters defined yet — create one above." : "All matching parameters are already attached, or none match your search."}
                      </div>
                    ) : (
                      availableToAttach.map((p) => (
                        <label key={p.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderBottom: "1px solid var(--border-color)", cursor: "pointer" }}>
                          <input type="checkbox" checked={toAdd.includes(p.id)} onChange={() => toggleToAdd(p.id)} />
                          <div>
                            <div style={{ fontWeight: 600, fontSize: "0.85rem" }}>{p.name}</div>
                            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{p.unit || "no unit"} · {p.refRange ? formatExponents(p.refRange) : "no range set"}
                            {(p.referenceRanges?.length ?? 0) > 0 && ` · +${p.referenceRanges!.length} named range${p.referenceRanges!.length === 1 ? "" : "s"}`}</div>
                          </div>
                        </label>
                      ))
                    )}
                  </div>
                  <button
                    className="btn btn-primary btn-sm"
                    style={{ marginTop: 12 }}
                    disabled={toAdd.length === 0 || attachMut.isPending}
                    onClick={() => attachMut.mutate(toAdd)}
                  >
                    {attachMut.isPending ? "Adding..." : `Add ${toAdd.length || ""} Selected Parameter${toAdd.length === 1 ? "" : "s"}`.replace("  ", " ")}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {showModal && (
        <ParameterModal
          mode={editingId ? "edit" : "create"}
          formData={formData}
          setFormData={setFormData}
          error={error}
          testName={selectedService?.name}
          isSaving={createMut.isPending || updateMut.isPending}
          isDeleting={deleteMut.isPending}
          onSubmit={handleSubmit}
          onClose={closeModal}
          onDelete={editingId ? handleDelete : undefined}
        />
      )}
    </>
  );
}

function ParameterModal({
  mode,
  formData,
  setFormData,
  error,
  testName,
  isSaving,
  isDeleting,
  onSubmit,
  onClose,
  onDelete,
}: {
  mode: "create" | "edit";
  formData: ParamFormData;
  setFormData: (d: ParamFormData) => void;
  error: string;
  testName?: string;
  isSaving: boolean;
  isDeleting: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
  onDelete?: () => void;
}) {
  return (
    <div className="modal-overlay">
      <div className="modal-content glass animate-fade-up" style={{ maxWidth: 460 }}>
        <div className="modal-header" style={{ padding: "16px 24px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h3 style={{ margin: 0 }}>{mode === "edit" ? "Edit Parameter" : "New Parameter"}</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>✕</button>
        </div>

        <div style={{ padding: 24 }}>
          {mode === "create" && testName && (
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: 16 }}>
              Will be added to <strong style={{ color: "var(--text-secondary)" }}>{testName}</strong> once created.
            </div>
          )}

          {error && <div style={{ color: "var(--red-400)", marginBottom: 16, fontSize: "0.85rem", background: "rgba(239,68,68,0.1)", padding: 8, borderRadius: 4 }}>{error}</div>}

          <form onSubmit={onSubmit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div>
              <label className="form-label">Parameter Name *</label>
              <input
                className="form-control"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="e.g. Glucose, Fasting"
                required
                autoFocus
              />
            </div>
            <div>
              <label className="form-label">Unit</label>
              <input
                className="form-control"
                value={formData.unit}
                onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                placeholder="e.g. mg/dL, mmol/L"
              />
            </div>
            <div>
              <label className="form-label">Reference Range <span style={{ color: "var(--text-muted)", fontWeight: 400, textTransform: "none" }}>(default, used when no named ranges apply)</span></label>
              <input
                className="form-control"
                value={formData.refRange}
                onChange={(e) => setFormData({ ...formData, refRange: e.target.value })}
                placeholder="e.g. 70 - 100"
              />
            </div>
            <div>
              <label className="form-label">Named Reference Ranges <span style={{ color: "var(--text-muted)", fontWeight: 400, textTransform: "none" }}>(optional — e.g. Male/Female/Child)</span></label>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {formData.referenceRanges.map((r, i) => {
                  const upd = (f: Partial<NamedRange>) => setFormData({ ...formData, referenceRanges: formData.referenceRanges.map((x, j) => (j === i ? { ...x, ...f } : x)) });
                  return (
                    <div key={i} style={{ display: "flex", flexDirection: "column", gap: 4, padding: 8, borderRadius: "var(--radius-md)", border: "1px solid var(--border-color)" }}>
                      <div style={{ display: "flex", gap: 6 }}>
                        <input className="form-control" placeholder="Label (e.g. Male, 2–6 years)" value={r.label} onChange={(e) => upd({ label: e.target.value })} style={{ flex: "0 1 170px" }} />
                        <input className="form-control" placeholder="Range (e.g. 13.5 - 17.5)" value={r.rangeText} onChange={(e) => upd({ rangeText: e.target.value })} style={{ flex: 1 }} />
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => setFormData({ ...formData, referenceRanges: formData.referenceRanges.filter((_, j) => j !== i) })}>✕</button>
                      </div>
                      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", fontSize: "0.75rem", color: "var(--text-muted)" }}>
                        <span>Applies to</span>
                        <select className="form-control" style={{ width: 110, padding: "2px 6px" }} value={r.sex || ""} onChange={(e) => upd({ sex: e.target.value || null })}>
                          <option value="">both sexes</option>
                          <option value="MALE">males</option>
                          <option value="FEMALE">females</option>
                        </select>
                        <span>aged from</span>
                        <AgeBoundInput days={r.minAgeDays ?? null} onChange={(d) => upd({ minAgeDays: d })} />
                        <span>up to (not incl.)</span>
                        <AgeBoundInput days={r.maxAgeDays ?? null} onChange={(d) => upd({ maxAgeDays: d })} />
                        <span>— leave blank for any age</span>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setFormData({ ...formData, referenceRanges: [...formData.referenceRanges, { label: "", rangeText: "" }] })}
                >
                  + Add Named Range
                </button>
                {(() => {
                  const t = childRangeTemplate(formData.name);
                  if (!t) return null;
                  const unitOk = !formData.unit || t.unitHint.test(formData.unit);
                  return (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      title="Harriet Lane Handbook children's ranges — check against your analyser before saving"
                      onClick={() => {
                        if (!unitOk && !confirm(`These children's ranges are in ${t.unitLabel}, but this parameter's unit is "${formData.unit}". Add them anyway?`)) return;
                        const existing = new Set(formData.referenceRanges.map((x) => x.label));
                        setFormData({ ...formData, referenceRanges: [...formData.referenceRanges, ...t.ranges.filter((x) => !existing.has(x.label))] });
                      }}
                    >
                      🧒 Add children&apos;s ranges ({t.unitLabel})
                    </button>
                  );
                })()}
              </div>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 4 }}>
                When ranges are marked with an age band or sex, the result form picks the one that fits the patient (e.g. a 3-year-old gets the 2–6 years range) and prints only that one. Children&apos;s ranges added here are a starting point (Harriet Lane Handbook) — check them against your analyser before saving.
              </div>
            </div>
            <div>
              <label className="form-label">Critical Limits <span style={{ color: "var(--text-muted)", fontWeight: 400, textTransform: "none" }}>(optional — results beyond these are flagged CRITICAL and the doctor is alerted)</span></label>
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  className="form-control" type="number" step="any"
                  value={formData.criticalLow}
                  onChange={(e) => setFormData({ ...formData, criticalLow: e.target.value })}
                  placeholder="Critical low, e.g. 7"
                />
                <input
                  className="form-control" type="number" step="any"
                  value={formData.criticalHigh}
                  onChange={(e) => setFormData({ ...formData, criticalHigh: e.target.value })}
                  placeholder="Critical high, e.g. 20"
                />
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={isSaving}>
                {isSaving ? "Saving..." : mode === "edit" ? "Update" : "Add Parameter"}
              </button>
              <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            </div>
            {onDelete && (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                style={{ alignSelf: "flex-start" }}
                disabled={isDeleting}
                onClick={onDelete}
              >
                {isDeleting ? "Deleting..." : "Delete Parameter"}
              </button>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
