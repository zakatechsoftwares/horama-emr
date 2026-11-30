"use client";
import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { SearchableSelect } from "@/components/SearchableSelect";
import Link from "next/link";
import toast from "react-hot-toast";
import { useSessionState } from "@/hooks/useSessionState";
import { groupByPatientAndDate } from "@/lib/groupByPatientAndDate";
import { useLabResultsPrint, MAX_PRINT_PAGES } from "@/hooks/useLabResultsPrint";

interface ArchiveResponse {
  data: any[];
  pagination: {
    total: number;
    /** Number of patient + order-date groups; pages are made of whole groups. */
    totalGroups?: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

interface Service {
  id: string;
  name: string;
  category: string;
}

export default function LaboratoryArchivePage() {
  const [search, setSearch] = useSessionState("search", "");
  const [startDate, setStartDate] = useSessionState("startDate", "");
  const [endDate, setEndDate] = useSessionState("endDate", "");
  const [serviceId, setServiceId] = useSessionState("serviceId", "");
  const [page, setPage] = useSessionState("page", 1);

  const [activeFilters, setActiveFilters] = useSessionState("activeFilters", { search: "", startDate: "", endDate: "", serviceId: "", page: 1 });

  const { data: services = [] } = useQuery<Service[]>({
    queryKey: ["services"],
    queryFn: () => api.get("/services?all=true").then((r) => r.data),
  });
  const labTestOptions = useMemo(
    () => services.filter((s) => s.category === "LABORATORY").sort((a, b) => a.name.localeCompare(b.name)),
    [services]
  );

  const { data, isLoading } = useQuery<ArchiveResponse>({
    queryKey: ["lab-archive", activeFilters],
    queryFn: () => {
      const queryParams = new URLSearchParams({
        page: activeFilters.page.toString(),
        limit: "25", // groups (patient + order date) per page
      });
      if (activeFilters.search) queryParams.append("search", activeFilters.search);
      if (activeFilters.startDate) queryParams.append("startDate", activeFilters.startDate);
      if (activeFilters.endDate) queryParams.append("endDate", activeFilters.endDate);
      if (activeFilters.serviceId) queryParams.append("serviceId", activeFilters.serviceId);

      return api.get(`/investigations/archive?${queryParams.toString()}`).then(r => r.data);
    },
  });

  const handleApplyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    setActiveFilters({ search, startDate, endDate, serviceId, page: 1 });
    setPage(1);
  };

  const handleNextPage = () => {
    if (data && page < data.pagination.totalPages) {
      const nextPage = page + 1;
      setPage(nextPage);
      setActiveFilters(prev => ({ ...prev, page: nextPage }));
    }
  };

  const handlePrevPage = () => {
    if (page > 1) {
      const prevPage = page - 1;
      setPage(prevPage);
      setActiveFilters(prev => ({ ...prev, page: prevPage }));
    }
  };

  const results = data?.data || [];

  // Print selection: results ticked here (on any page) are printed together as one
  // report of at most MAX_PRINT_PAGES pages. A report is for one patient, so ticks
  // are limited to one patient at a time.
  const { printResults, printingKey, printElement } = useLabResultsPrint();
  const [selected, setSelected] = useState<Record<string, any>>({}); // investigation id -> patient
  const selectedIds = Object.keys(selected);
  const selectedPatient = selectedIds.length > 0 ? selected[selectedIds[0]] : null;
  const toggleSelect = (inv: any) => {
    const patient = inv.encounter?.patient;
    setSelected((prev) => {
      if (prev[inv.id]) {
        const { [inv.id]: _removed, ...rest } = prev;
        return rest;
      }
      const current = Object.values(prev)[0];
      if (current && current.id !== patient?.id) {
        toast.error("A printout is for one patient. Clear the current selection to pick another patient's results.");
        return prev;
      }
      return { ...prev, [inv.id]: patient };
    });
  };
  // The server already pages by whole patient + order-date groups; this lays them out.
  const groups = groupByPatientAndDate(results, (inv: any) => inv.patientId ?? inv.encounter?.patient?.id);
  const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("en-GB") : "—");
  const fmtTime = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "");

  return (
    <>
      <TopBar title="Laboratory" subtitle="Results Archive" />
      {printElement}
      <div className="page-content">

        {/* Filter Section */}
        <div className="glass animate-fade-up" style={{ padding: "20px 24px", marginBottom: 24 }}>
          <form onSubmit={handleApplyFilters} style={{ display: "flex", gap: 16, alignItems: "flex-end", flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 250px" }}>
              <label className="form-label">Search Patient</label>
              <input 
                className="form-control" 
                placeholder="Name, Phone, or Hospital No." 
                value={search} 
                onChange={e => setSearch(e.target.value)} 
              />
            </div>
            <div style={{ width: 160 }}>
              <label className="form-label">Start Date</label>
              <input 
                type="date" 
                className="form-control" 
                value={startDate} 
                onChange={e => setStartDate(e.target.value)} 
              />
            </div>
            <div style={{ width: 160 }}>
              <label className="form-label">End Date</label>
              <input
                type="date"
                className="form-control"
                value={endDate}
                onChange={e => setEndDate(e.target.value)}
              />
            </div>
            <div style={{ flex: "1 1 220px" }}>
              <label className="form-label">Test Name</label>
              <SearchableSelect className="form-control" value={serviceId} onChange={e => setServiceId(e.target.value)}>
                <option value="">All Tests</option>
                {labTestOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </SearchableSelect>
            </div>
            <button type="submit" className="btn btn-primary" style={{ padding: "10px 24px" }}>
              🔍 Apply Filters
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: "10px 24px" }}
              onClick={() => {
                setSearch(""); setStartDate(""); setEndDate(""); setServiceId("");
                setActiveFilters({ search: "", startDate: "", endDate: "", serviceId: "", page: 1 });
                setPage(1);
              }}
            >
              Clear
            </button>
          </form>
        </div>

        {/* Results Table */}
        <div className="glass animate-fade-up">
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <div className="section-title">Completed Results</div>
              <div className="section-subtitle">
                {data
                  ? `Found ${data.pagination.total} results in ${data.pagination.totalGroups ?? data.pagination.total} orders, grouped by patient and order date, newest first (Page ${page} of ${data.pagination.totalPages || 1})`
                  : "Loading..."}
              </div>
            </div>
            
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn btn-secondary btn-sm" onClick={handlePrevPage} disabled={page === 1 || isLoading}>
                ◀ Previous
              </button>
              <button className="btn btn-secondary btn-sm" onClick={handleNextPage} disabled={!data || page >= (data.pagination.totalPages || 1) || isLoading}>
                Next ▶
              </button>
            </div>
          </div>

          <div style={{ padding: "10px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <div style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
              {selectedIds.length === 0
                ? `Tick the results you want to print together (one patient, up to ${MAX_PRINT_PAGES} pages).`
                : `${selectedIds.length} result${selectedIds.length === 1 ? "" : "s"} selected for ${selectedPatient?.firstName ?? ""} ${selectedPatient?.lastName ?? ""}`}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              {selectedIds.length > 0 && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelected({})}>Clear selection</button>
              )}
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={selectedIds.length === 0 || printingKey === "archive"}
                onClick={() => printResults("archive", selectedPatient, selectedIds)}
              >
                {printingKey === "archive" ? "Preparing..." : `🖨️ Print Selected${selectedIds.length ? ` (${selectedIds.length})` : ""}`}
              </button>
            </div>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th style={{ width: 36 }}></th>
                  <th>Date Ordered</th>
                  <th>Patient Name</th>
                  <th>Hospital Number</th>
                  <th>Phone Number</th>
                  <th>Requesting Doctor</th>
                  <th>Lab No</th>
                  <th>Test Name</th>
                  <th>Date Completed</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr><td colSpan={10} style={{ textAlign: "center", padding: "48px 0", color: "var(--text-muted)" }}>Loading records...</td></tr>
                ) : groups.length === 0 ? (
                  <tr><td colSpan={10} style={{ textAlign: "center", padding: "48px 0", color: "var(--text-muted)" }}>No records match your filters.</td></tr>
                ) : (
                  groups.map((g) => {
                    const first: any = g.items[0];
                    const patient = first.encounter?.patient;
                    const doctor = first.encounter?.doctor;
                    const span = g.items.length;
                    // Patient columns are shown once per group (rowSpan) so each
                    // patient's order for a day reads as one block.
                    const groupCell = { verticalAlign: "top" as const, borderTop: "2px solid var(--border-color)" };
                    return (
                      <React.Fragment key={g.key}>
                        {g.items.map((inv: any, i: number) => (
                          <tr key={inv.id}>
                            <td style={i === 0 ? { borderTop: "2px solid var(--border-color)" } : undefined}>
                              <input
                                type="checkbox"
                                aria-label={`Select ${inv.service?.name ?? "result"} for printing`}
                                checked={!!selected[inv.id]}
                                onChange={() => toggleSelect(inv)}
                              />
                            </td>
                            {i === 0 && (
                              <>
                                <td rowSpan={span} style={{ ...groupCell, color: "var(--teal-400)", fontSize: "0.85rem", whiteSpace: "nowrap" }}>
                                  {fmtDate(g.latestOrderedAt)}<br />{fmtTime(g.latestOrderedAt)}
                                </td>
                                <td rowSpan={span} style={{ ...groupCell, fontWeight: 600 }}>
                                  {patient?.firstName} {patient?.lastName}
                                  <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontWeight: 400 }}>{span} {span === 1 ? "test" : "tests"}</div>
                                </td>
                                <td rowSpan={span} style={{ ...groupCell, color: "var(--text-muted)" }}>{patient?.hospitalNumber}</td>
                                <td rowSpan={span} style={{ ...groupCell, color: "var(--text-muted)" }}>{patient?.phone || "—"}</td>
                                <td rowSpan={span} style={{ ...groupCell, color: "var(--text-muted)" }}>
                                  {doctor ? `Dr. ${doctor.firstName} ${doctor.lastName}` : "—"}
                                </td>
                              </>
                            )}
                            <td style={{ color: "var(--text-muted)", fontSize: "0.85rem", whiteSpace: "nowrap", ...(i === 0 ? { borderTop: "2px solid var(--border-color)" } : {}) }}>{inv.labResultNo || "—"}</td>
                            <td style={{ fontWeight: 600, ...(i === 0 ? { borderTop: "2px solid var(--border-color)" } : {}) }}>{inv.service?.name}</td>
                            <td style={{ color: "var(--text-muted)", fontSize: "0.85rem", ...(i === 0 ? { borderTop: "2px solid var(--border-color)" } : {}) }}>
                              {fmtDate(inv.resultedAt)} {fmtTime(inv.resultedAt)}
                            </td>
                            <td style={i === 0 ? { borderTop: "2px solid var(--border-color)" } : undefined}>
                              <Link href={`/laboratory/result/${inv.id}`} className="btn btn-primary btn-sm">
                                📄 View Result
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

      </div>
    </>
  );
}
