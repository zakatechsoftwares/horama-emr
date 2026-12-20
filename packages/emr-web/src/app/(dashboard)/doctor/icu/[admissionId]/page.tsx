"use client";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { TopBar } from "@/components/TopBar";
import { IcuChart } from "@/components/IcuChart";

export default function IcuChartPage() {
  const { admissionId } = useParams<{ admissionId: string }>();
  const { data } = useQuery<any>({
    queryKey: ["icu", admissionId],
    queryFn: () => api.get(`/icu/admissions/${admissionId}`).then((r) => r.data),
  });
  const p = data?.admission?.patient;
  const a = data?.admission;
  return (
    <>
      <TopBar title={p ? `ICU / HDU chart — ${p.firstName} ${p.lastName}` : "ICU / HDU chart"} subtitle={p ? `${p.hospitalNumber}${a?.ward ? ` · ${a.ward.name}` : ""}${a?.bed ? ` (bed ${a.bed.bedNo})` : ""}${a?.admissionDiagnosis ? ` · ${a.admissionDiagnosis}` : ""}` : ""} />
      <div className="page-content">
        <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
          <Link className="btn btn-secondary btn-sm" href="/doctor/icu">← ICU / HDU board</Link>
          <Link className="btn btn-secondary btn-sm" href={`/doctor/admissions/${admissionId}`}>Admission record</Link>
        </div>
        <IcuChart admissionId={admissionId} canPrescribe={true} />
      </div>
    </>
  );
}
