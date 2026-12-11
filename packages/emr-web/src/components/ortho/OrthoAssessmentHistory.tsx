"use client";
import { useQuery } from "@tanstack/react-query";
import { getOrthoAssessment } from "@/lib/api/orthoAssessment";

export function OrthoAssessmentHistory({ encounterId }: { encounterId: string }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["ortho-assessment", encounterId],
    queryFn: () => getOrthoAssessment(encounterId),
  });
  if (isLoading) return <p>Loading orthopaedic assessment...</p>;
  if (isError) return <p role="alert">Unable to retrieve orthopaedic assessment.</p>;
  if (!data) return <p>No orthopaedic assessment recorded.</p>;
  return <div style={{ fontSize: "0.85rem", marginTop: 10 }}>
    <p>Recorded: {new Date(data.recordedAt).toLocaleDateString("en-GB")}</p>
    {Array.isArray(data.rangeOfMotionData) && data.rangeOfMotionData.length > 0 && (
      <table className="emr-table">
        <thead><tr><th>Joint</th><th>Movement</th><th>Degrees</th><th>Side</th></tr></thead>
        <tbody>{data.rangeOfMotionData.map((entry,i)=><tr key={i}><td>{entry.joint}</td><td>{entry.movement}</td><td>{entry.degrees}</td><td>{entry.side || "—"}</td></tr>)}</tbody>
      </table>
    )}
    {[["Gait",data.gaitDescription],["Joint stability",data.jointStabilityFindings],["Special tests",data.specialTestsPerformed],["Additional findings",data.findingsNotes]].map(([label,value])=>value ? <p key={label}><strong>{label}: </strong>{value}</p> : null)}
  </div>;
}
