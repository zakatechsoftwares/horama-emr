"use client";
/** Every start, drip-rate change and stop of a ward IV fluid bag: when, old → new, who, why. */
export function IvRateHistory({ changes }: { changes?: any[] }) {
  const rows = changes || [];
  if (!rows.length) return null;
  const r = (v: any) => (v == null ? "?" : `${v} drops/min`);
  const what = (c: any) =>
    c.action === "START" ? `Started${c.toDropsPerMinute != null ? ` at ${r(c.toDropsPerMinute)}` : ""}`
    : c.action === "STOP" ? `Stopped (was ${r(c.fromDropsPerMinute)})`
    : `${r(c.fromDropsPerMinute)} → ${r(c.toDropsPerMinute)}`;
  return (
    <details style={{ fontSize: "0.75rem", marginTop: 6 }}>
      <summary style={{ cursor: "pointer", color: "var(--text-muted)" }}>Rate history ({rows.length})</summary>
      <table className="emr-table" style={{ fontSize: "0.75rem", marginTop: 4 }}>
        <thead><tr><th>Time</th><th>Change</th><th>By</th><th>Reason</th></tr></thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.id}>
              <td style={{ whiteSpace: "nowrap" }}>{new Date(c.changedAt).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
              <td>{what(c)}</td>
              <td>{c.changedBy ? `${c.changedBy.firstName} ${c.changedBy.lastName}` : "—"}</td>
              <td>{c.reason || ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
