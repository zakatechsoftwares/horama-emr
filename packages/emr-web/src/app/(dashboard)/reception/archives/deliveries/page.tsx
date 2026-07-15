"use client";
import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import Link from "next/link";

export default function DeliveriesArchivePage() {
  const { data, isLoading } = useQuery({
    queryKey: ["archives", "deliveries"],
    queryFn: () => api.get(`/archives/deliveries`).then(r => r.data),
  });

  const deliveries = data || [];

  return (
    <div className="page-container">
      <TopBar title="Deliveries Archive" subtitle="View all historical delivery records" />
      
      <div className="content-area">
        <div className="glass" style={{ padding: "20px 24px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: "1.25rem" }}>Delivery Outcomes</h2>
            </div>
            <Link href="/reception/archives" className="btn btn-secondary">
              Back to Archives
            </Link>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Date & Time</th>
                  <th>Patient Name</th>
                  <th>Mode of Delivery</th>
                  <th>Baby Outcome</th>
                  <th>Birth Weight (g)</th>
                  <th>Attended By</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && (
                  <tr><td colSpan={6} style={{ textAlign: "center", padding: 24 }}>Loading deliveries...</td></tr>
                )}
                {!isLoading && deliveries.length === 0 && (
                  <tr><td colSpan={6} style={{ textAlign: "center", padding: 24 }}>No delivery records found.</td></tr>
                )}
                {deliveries.map((record: any) => (
                  <tr key={record.id}>
                    <td>{new Date(record.deliveryDatetime).toLocaleString()}</td>
                    <td style={{ fontWeight: 500 }}>
                      {record.labourRecord?.patient?.firstName} {record.labourRecord?.patient?.lastName}
                      <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                        {record.labourRecord?.patient?.hospitalNumber}
                      </div>
                    </td>
                    <td>{record.modeOfDelivery}</td>
                    <td>{record.babyOutcome}</td>
                    <td>{record.babyBirthWeightG || "—"}</td>
                    <td>{record.deliveredBy?.firstName} {record.deliveredBy?.lastName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
