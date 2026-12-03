"use client";

/** Working queues show only orders from the last QUEUE_RECENT_DAYS days unless "Show older" is ticked. */
export const QUEUE_RECENT_DAYS = 30;

/** Query-string fragment for the list endpoints: limits to recent orders unless showing older. */
export function recentDaysParam(showOlder: boolean) {
  return showOlder ? "" : `&recentDays=${QUEUE_RECENT_DAYS}`;
}

export function ShowOlderToggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label
      title={`By default only orders from the last ${QUEUE_RECENT_DAYS} days are listed`}
      style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.8rem", color: "var(--text-muted)", whiteSpace: "nowrap", cursor: "pointer" }}
    >
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      Show older than {QUEUE_RECENT_DAYS} days
    </label>
  );
}
