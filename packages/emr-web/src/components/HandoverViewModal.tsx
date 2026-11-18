"use client";

// Read-only view of a single shift handover note, shared by the staff
// (/staff/handovers) and admin (/admin/handovers) tables — their Notes column
// truncates to one line, so this is where the full note is read.
// Pass onTakeOver to offer the takeover shortcut while the note is pending.
export function HandoverViewModal({
  handover,
  onClose,
  onTakeOver,
}: {
  handover: any;
  onClose: () => void;
  onTakeOver?: (id: string) => void;
}) {
  const fmt = (d: string) => new Date(d).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  const box: React.CSSProperties = {
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
    lineHeight: 1.6,
    padding: "12px 14px",
    borderRadius: "var(--radius-md)",
    border: "1px solid var(--border-color)",
    background: "rgba(255,255,255,0.03)",
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="glass modal-content animate-fade-up" style={{ maxWidth: 600, width: "100%", padding: 0, overflow: "hidden" }} onClick={e => e.stopPropagation()}>
        <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", background: "rgba(0,0,0,0.02)", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <div>
            <div className="section-title">Handover Note</div>
            <div className="section-subtitle">
              {handover.department} • {handover.shift} Shift • {fmt(handover.createdAt)}
            </div>
          </div>
          {handover.takenOverById ? (
            <span className="badge badge-emerald" style={{ fontSize: "0.75rem", padding: "4px 10px", whiteSpace: "nowrap" }}>Taken Over</span>
          ) : (
            <span className="badge badge-amber" style={{ fontSize: "0.75rem", padding: "4px 10px", whiteSpace: "nowrap" }}>Pending</span>
          )}
        </div>

        <div style={{ padding: 24, display: "flex", flexDirection: "column", gap: 20, maxHeight: "65vh", overflowY: "auto" }}>
          <div>
            <label className="form-label">Submitted By</label>
            <div style={{ fontWeight: 600 }}>{handover.submittedBy?.firstName} {handover.submittedBy?.lastName}</div>
            <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>{handover.submittedBy?.role?.replace(/_/g, " ")}</div>
          </div>

          <div>
            <label className="form-label">Handover Notes</label>
            <div style={{ ...box, fontSize: "0.9rem" }}>{handover.notes}</div>
          </div>

          {handover.takenOverById ? (
            <div>
              <label className="form-label">Taken Over By</label>
              <div style={{ fontWeight: 600 }}>{handover.takenOverBy?.firstName} {handover.takenOverBy?.lastName}</div>
              <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                {handover.takenOverBy?.role?.replace(/_/g, " ")} • {fmt(handover.updatedAt)}
              </div>
              {handover.takeOverNotes && (
                <div style={{ ...box, fontSize: "0.88rem", marginTop: 10 }}>{handover.takeOverNotes}</div>
              )}
            </div>
          ) : (
            <div style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>⚠️ This handover has not been taken over yet.</div>
          )}
        </div>

        <div style={{ padding: "16px 24px", background: "rgba(0,0,0,0.02)", borderTop: "1px solid var(--border-color)", display: "flex", gap: 12, justifyContent: "flex-end" }}>
          {onTakeOver && !handover.takenOverById && (
            <button className="btn btn-primary" onClick={() => onTakeOver(handover.id)}>
              Take Over Shift
            </button>
          )}
          <button className="btn btn-secondary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
