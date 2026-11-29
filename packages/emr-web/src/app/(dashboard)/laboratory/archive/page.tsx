"use client";
import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { SearchableSelect } from "@/components/SearchableSelect";
import Link from "next/link";
import { useSessionState } from "@/hooks/useSessionState";

interface ArchiveResponse {
  data: any[];
  pagination: {
    total: number;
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
        limit: "50",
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

  return (
    <>
      <TopBar title="Laboratory" subtitle="Results Archive" />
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
                {data ? `Found ${data.pagination.total} records (Page ${page} of ${data.pagination.totalPages || 1})` : "Loading..."}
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

          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Date Completed</th>
                  <th>Test Name</th>
                  <th>Patient Name</th>
                  <th>Hospital Number</th>
                  <th>Phone Number</th>
                  <th>Requesting Doctor</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr><td colSpan={7} style={{ textAlign: "center", padding: "48px 0", color: "var(--text-muted)" }}>Loading records...</td></tr>
                ) : results.length === 0 ? (
                  <tr><td colSpan={7} style={{ textAlign: "center", padding: "48px 0", color: "var(--text-muted)" }}>No records match your filters.</td></tr>
                ) : (
                  results.map((inv) => (
                    <tr key={inv.id}>
                      <td style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>
                        {inv.resultedAt ? new Date(inv.resultedAt).toLocaleDateString("en-GB") : "—"}<br />
                        {inv.resultedAt ? new Date(inv.resultedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : ""}
                      </td>
                      <td style={{ fontWeight: 600 }}>{inv.service?.name}</td>
                      <td style={{ fontWeight: 500 }}>{inv.encounter?.patient?.firstName} {inv.encounter?.patient?.lastName}</td>
                      <td style={{ color: "var(--text-muted)" }}>{inv.encounter?.patient?.hospitalNumber}</td>
                      <td style={{ color: "var(--text-muted)" }}>{inv.encounter?.patient?.phone || "—"}</td>
                      <td style={{ color: "var(--text-muted)" }}>
                        {inv.encounter?.doctor ? `Dr. ${inv.encounter.doctor.firstName} ${inv.encounter.doctor.lastName}` : "—"}
                      </td>
                      <td>
                        <Link href={`/laboratory/result/${inv.id}`} className="btn btn-primary btn-sm">
                          📄 View Result
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

      </div>
    </>
  );
}
