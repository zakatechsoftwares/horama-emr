"use client";

/**
 * "Clinical details" for an investigation request — required whenever lab or imaging
 * tests are ordered (the server rejects a submitted request without them). The doctor
 * types it once; it's stored on every test row in the order lists (`clinicalDetails`),
 * so it travels with the orders through drafts and into each investigation.
 */
type Order = { serviceId?: string; clinicalDetails?: string };

/** Current text: from the first row that has any. */
export function clinicalDetailsOf(...lists: Order[][]): string {
  for (const list of lists) for (const o of list || []) if (o?.clinicalDetails) return o.clinicalDetails;
  return "";
}

/** Writes the text onto every row of a list (used as a setState updater). */
export const withClinicalDetails = <T extends Order>(list: T[], text: string): T[] => list.map((o) => ({ ...o, clinicalDetails: text }));

/** True when tests are ordered but no clinical details have been entered. */
export function missingClinicalDetails(...lists: Order[][]): boolean {
  const hasTests = lists.some((l) => (l || []).some((o) => o?.serviceId));
  return hasTests && !clinicalDetailsOf(...lists).trim();
}

export function ClinicalDetailsField({
  value,
  onChange,
  required = true,
  disabled = false,
}: {
  value: string;
  onChange: (text: string) => void;
  required?: boolean;
  disabled?: boolean;
}) {
  const empty = required && !value.trim();
  return (
    <div style={{ marginBottom: 12 }}>
      <label className="form-label">
        Clinical details for the laboratory {required && <span style={{ color: "var(--red-400)" }}>*</span>}
      </label>
      <textarea
        className="form-control"
        rows={2}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        placeholder="e.g. Fever for 3 days, chills; ?malaria ?typhoid. On no antibiotics."
        style={empty ? { borderColor: "var(--amber-400)" } : undefined}
      />
      <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 4 }}>
        Relevant history, working diagnosis and current treatment. Printed on the request and the lab report.
        {required && " Required for every test request."}
      </div>
    </div>
  );
}
