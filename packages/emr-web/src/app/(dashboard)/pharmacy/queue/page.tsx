"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { useWebSocket } from "@/hooks/useWebSocket";
import { NotificationType } from "@emr/shared";
import Link from "next/link";

interface Prescription {
  id: string;
  status: string;
  notes: string | null;
  createdAt: string;
  lines: any[];
  encounter: {
    patient: {
      firstName: string;
      lastName: string;
      hospitalNumber: string;
      paymentType: string;
    };
  };
  doctor: {
    firstName: string;
    lastName: string;
  };
}

export default function PharmacyQueuePage() {
  const { data: queue = [], refetch } = useQuery<Prescription[]>({
    queryKey: ["pharmacy-queue"],
    queryFn: () => api.get("/prescriptions?status=PENDING").then((r) => r.data),
    refetchInterval: 20_000,
  });

  useWebSocket({
    [NotificationType.PRESCRIPTION_READY]: () => refetch(),
    [NotificationType.PAYMENT_RECEIVED]: () => refetch(), // In case a payment clears a prescription into the queue
  });

  return (
    <>
      <TopBar title="Pharmacy" subtitle="Prescription dispensing queue" />
      <div className="page-content">

        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 16, marginBottom: 24 }}>
          {[
            { label: "Pending Prescriptions", value: queue.length, icon: "💊", color: "var(--amber-400)" },
            { label: "Total Drug Items", value: queue.reduce((acc, rx) => acc + rx.lines.length, 0), icon: "📦", color: "var(--teal-400)" },
          ].map((s) => (
            <div key={s.label} className="glass stat-card animate-fade-up">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                <span style={{ fontSize: "1.5rem" }}>{s.icon}</span>
                <span style={{ fontSize: "2.25rem", fontWeight: 800, color: s.color }}>{s.value}</span>
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", fontWeight: 600, textTransform: "uppercase" }}>{s.label}</div>
            </div>
          ))}
        </div>

        <div className="glass animate-fade-up">
          <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div className="section-title">Prescription Queue ({queue.length})</div>
              <div className="section-subtitle">Cleared for dispensing</div>
            </div>
            <button className="btn btn-secondary btn-sm" onClick={() => refetch()}>↻</button>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="emr-table">
              <thead>
                <tr>
                  <th>Time Ordered</th>
                  <th>Patient</th>
                  <th>Requesting Doctor</th>
                  <th>Items</th>
                  <th>Payment Type</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {queue.length === 0 && (
                  <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--text-muted)", padding: "48px 0" }}>🎉 Pharmacy queue is clear</td></tr>
                )}
                {queue.map((rx) => (
                  <tr key={rx.id}>
                    <td style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>
                      {new Date(rx.createdAt).toLocaleDateString("en-GB")} <br />
                      {new Date(rx.createdAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{rx.encounter.patient.firstName + ' ' + rx.encounter.patient.lastName}</div>
                      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{rx.encounter.patient.hospitalNumber}</div>
                    </td>
                    <td style={{ color: "var(--text-muted)" }}>
                      {rx.doctor ? `Dr. ${rx.doctor.firstName} ${rx.doctor.lastName}` : '—'}
                    </td>
                    <td style={{ fontWeight: 600, color: "var(--teal-400)" }}>
                      {rx.lines.length} items
                    </td>
                    <td>
                      <span className={`badge ${rx.encounter.patient.paymentType === 'INSURANCE' ? 'badge-blue' : 'badge-slate'}`}>
                        {rx.encounter.patient.paymentType.replace("_", " ")}
                      </span>
                    </td>
                    <td>
                      <Link href={`/pharmacy/dispense/${rx.id}`} className="btn btn-primary btn-sm">
                        💊 Dispense
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
