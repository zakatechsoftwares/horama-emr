"use client";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { NewbornChart } from "@/components/NewbornChart";

export default function NewbornChartPage() {
  const { admissionId } = useParams<{ admissionId: string }>();
  const { data } = useQuery<any>({
    queryKey: ["neonatal", admissionId],
    queryFn: () => api.get(`/neonatal/admissions/${admissionId}`).then((r) => r.data),
  });
  const p = data?.patient;
  return (
    <>
      <TopBar title={p ? `Newborn chart — ${p.firstName} ${p.lastName}` : "Newborn chart"} subtitle={p ? `${p.hospitalNumber}${data?.admission?.ward ? ` · ${data.admission.ward.name}` : ""}${data?.admission?.bed ? ` (bed ${data.admission.bed.bedNo})` : ""}` : ""} />
      <div className="page-content">
        <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
          <Link className="btn btn-secondary btn-sm" href="/doctor/scbu">← SCBU board</Link>
          <Link className="btn btn-secondary btn-sm" href={`/doctor/admissions/${admissionId}`}>Admission record</Link>
        </div>
        <NewbornChart admissionId={admissionId} />
      </div>
    </>
  );
}
