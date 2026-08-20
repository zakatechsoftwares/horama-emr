"use client";
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { SearchableSelect } from "@/components/SearchableSelect";
import toast from "react-hot-toast";

interface LabParameter {
  id: string;
  name: string;
  unit: string | null;
  refRange: string | null;
}

interface Service {
  id: string;
  name: string;
  category: string;
}

export default function LabParametersPage() {
  const qc = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState({ name: "", unit: "", refRange: "" });
  const [error, setError] = useState("");

  const [selectedServiceId, setSelectedServiceId] = useState("");
  const [paramFilter, setParamFilter] = useState("");
  const [toAdd, setToAdd] = useState<string[]>([]);

  const { data: parameters = [], isLoading } = useQuery<LabParameter[]>({
    queryKey: ["lab-parameters"],
    queryFn: () => api.get("/investigations/parameters").then((res) => res.data),
  });

  const { data: services = [] } = useQuery<Service[]>({
    queryKey: ["services"],
    queryFn: () => api.get("/services").then((res) => res.data),
  });
  const labServices = useMemo(
    () => services.filter((s) => s.category === "LABORATORY").sort((a, b) => a.name.localeCompare(b.name)),
    [services]
  );

  const { data: testParams = [], isLoading: testParamsLoading } = useQuery<LabParameter[]>({
    queryKey: ["test-lab-parameters", selectedServiceId],
    queryFn: () => api.get(`/investigations/parameters/by-service/${selectedServiceId}`).then((res) => res.data),
    enabled: !!selectedServiceId,
  });

  const createMut = useMutation({
    mutationFn: (data: typeof formData) => api.post("/investigations/parameters", data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["lab-parameters"] });
      setFormData({ name: "", unit: "", refRange: "" });
      setError("");
    },
    onError: (err: any) => setError(err.response?.data?.error || "Failed to create parameter"),
  });

  const updateMut = useMutation({
    mutationFn: (data: { id: string } & typeof formData) => api.patch(`/investigations/parameters/${data.id}`, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["lab-parameters"] });
      setEditingId(null);
      setFormData({ name: "", unit: "", refRange: "" });
      setError("");
    },
    onError: (err: any) => setError(err.response?.data?.error || "Failed to update parameter"),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => api.delete(`/investigations/parameters/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["lab-parameters"] }),
    onError: () => toast.error("Failed to delete parameter"),
  });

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

  const moveTestParam = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= testParams.length) return;
    const reordered = [...testParams];
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    reorderMut.mutate(reordered.map((p) => p.id));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (editingId) {
      updateMut.mutate({ id: editingId, ...formData });
    } else {
      createMut.mutate(formData);
    }
  };

  const handleEdit = (param: LabParameter) => {
    setEditingId(param.id);
    setFormData({ name: param.name, unit: param.unit || "", refRange: param.refRange || "" });
    setError("");
  };

  const handleCancel = () => {
    setEditingId(null);
    setFormData({ name: "", unit: "", refRange: "" });
    setError("");
  };

  const attachedIds = useMemo(() => new Set(testParams.map((p) => p.id)), [testParams]);
  const availableToAttach = useMemo(
    () =>
      parameters
        .filter((p) => !attachedIds.has(p.id))
        .filter((p) => p.name.toLowerCase().includes(paramFilter.toLowerCase())),
    [parameters, attachedIds, paramFilter]
  );

  const toggleToAdd = (id: string) => {
    setToAdd((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <>
      <TopBar title="Standard Lab Parameters" subtitle="Manage dynamic standard parameters and reference ranges" />
      <div className="max-lg:!grid-cols-1 page-content" style={{ display: "grid", gridTemplateColumns: "350px 1fr", gap: 24 }}>

        {/* Editor Form */}
        <div className="glass animate-fade-up" style={{ padding: 24, alignSelf: "start" }}>
          <div className="section-title" style={{ marginBottom: 20 }}>
            {editingId ? "Edit Parameter" : "Add New Parameter"}
          </div>

          {error && <div style={{ color: "var(--red-400)", marginBottom: 16, fontSize: "0.85rem", background: "rgba(239,68,68,0.1)", padding: 8, borderRadius: 4 }}>{error}</div>}

          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div>
              <label className="form-label">Parameter Name *</label>
              <input
                className="form-control"
                value={formData.name}
                onChange={e => setFormData({ ...formData, name: e.target.value })}
                placeholder="e.g. Glucose, Fasting"
                required
              />
            </div>
            <div>
              <label className="form-label">Unit</label>
              <input
                className="form-control"
                value={formData.unit}
                onChange={e => setFormData({ ...formData, unit: e.target.value })}
                placeholder="e.g. mg/dL, mmol/L"
              />
            </div>
            <div>
              <label className="form-label">Reference Range</label>
              <input
                className="form-control"
                value={formData.refRange}
                onChange={e => setFormData({ ...formData, refRange: e.target.value })}
                placeholder="e.g. 70 - 100"
              />
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={createMut.isPending || updateMut.isPending}>
                {editingId ? "Update" : "Add Parameter"}
              </button>
              {editingId && (
                <button type="button" className="btn btn-secondary" onClick={handleCancel}>
                  Cancel
                </button>
              )}
            </div>
          </form>
        </div>

        {/* Parameters List */}
        <div className="glass animate-fade-up">
          <div style={{ padding: "16px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div className="section-title">All Parameters</div>
            <div className="badge badge-teal">{parameters.length} total</div>
          </div>

          {isLoading ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading parameters...</div>
          ) : (
            <div className="overflow-x-auto"><table className="emr-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Unit</th>
                  <th>Reference Range</th>
                  <th style={{ width: 120 }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {parameters.length === 0 && (
                  <tr><td colSpan={4} style={{ textAlign: "center", padding: 40, color: "var(--text-muted)" }}>No parameters defined yet. Add one to the left.</td></tr>
                )}
                {parameters.map((p) => (
                  <tr key={p.id}>
                    <td style={{ fontWeight: 600 }}>{p.name}</td>
                    <td style={{ color: "var(--text-secondary)" }}>{p.unit || "-"}</td>
                    <td style={{ color: "var(--text-secondary)" }}>{p.refRange || "-"}</td>
                    <td>
                      <div style={{ display: "flex", gap: 8 }}>
                        <button className="btn btn-secondary btn-sm" onClick={() => handleEdit(p)}>Edit</button>
                        <button
                          className="btn btn-danger btn-sm"
                          onClick={() => { if (confirm("Delete this parameter?")) deleteMut.mutate(p.id) }}
                          disabled={deleteMut.isPending}
                        >
                          ✕
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </div>

        {/* Per-Test Parameter Assignment */}
        <div className="glass animate-fade-up" style={{ gridColumn: "1 / -1" }}>
          <div style={{ padding: "16px 24px", borderBottom: "1px solid var(--border-color)" }}>
            <div className="section-title">Test Parameters</div>
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 4 }}>
              Choose which of the standard parameters above make up each laboratory test, so result entry
              shows the right fields automatically instead of a generic list.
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
                            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{p.unit || "no unit"} · {p.refRange || "no range set"}</div>
                          </div>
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
                  <div style={{ fontWeight: 700, marginBottom: 10, fontSize: "0.85rem", color: "var(--text-secondary)", textTransform: "uppercase", letterSpacing: "0.02em" }}>
                    Add Parameters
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
                        {parameters.length === 0 ? "No standard parameters defined yet — add some on the left." : "All matching parameters are already attached, or none match your search."}
                      </div>
                    ) : (
                      availableToAttach.map((p) => (
                        <label key={p.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderBottom: "1px solid var(--border-color)", cursor: "pointer" }}>
                          <input type="checkbox" checked={toAdd.includes(p.id)} onChange={() => toggleToAdd(p.id)} />
                          <div>
                            <div style={{ fontWeight: 600, fontSize: "0.85rem" }}>{p.name}</div>
                            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{p.unit || "no unit"} · {p.refRange || "no range set"}</div>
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
    </>
  );
}
