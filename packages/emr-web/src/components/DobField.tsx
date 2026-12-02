"use client";
import { useEffect, useState } from "react";
import { ageParts, dobFromEstimatedAge, formatAge } from "@emr/shared";

/**
 * Date of birth for registration / patient edit — required for every patient (it
 * decides whether they're a child: under 16). When the exact date isn't known,
 * reception ticks "Exact date not known" and enters an estimated age instead; the
 * date of birth is worked out from it and the record is flagged as estimated
 * (ages then show as "~4 yrs").
 */
export function DobField({
  dob,
  estimated,
  onChange,
}: {
  dob: string;
  estimated: boolean;
  onChange: (dob: string, estimated: boolean) => void;
}) {
  const today = new Date().toISOString().split("T")[0];
  const start = estimated ? ageParts(dob) : null;
  const [years, setYears] = useState(start ? String(start.years) : "");
  const [months, setMonths] = useState(start ? String(start.months) : "");

  // A saved estimated date of birth arriving after mount (edit form loading the
  // patient): show it as years/months once.
  useEffect(() => {
    if (estimated && dob && years === "" && months === "") {
      const a = ageParts(dob);
      if (a) { setYears(String(a.years)); setMonths(String(a.months)); }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estimated, dob]);

  const fromAge = (y: string, m: string) => {
    setYears(y);
    setMonths(m);
    const yy = parseInt(y || "0", 10);
    const mm = parseInt(m || "0", 10);
    if ((!y && !m) || isNaN(yy) || isNaN(mm) || yy < 0 || mm < 0 || yy > 120) return onChange("", true);
    onChange(dobFromEstimatedAge(yy, mm), true);
  };

  return (
    <div>
      {!estimated ? (
        <input
          type="date"
          className="form-control"
          value={dob}
          onChange={(e) => onChange(e.target.value, false)}
          min="1900-01-01"
          max={today}
          required
        />
      ) : (
        <div style={{ display: "flex", gap: 8 }}>
          <input
            type="number" min={0} max={120} className="form-control" placeholder="Years"
            value={years} onChange={(e) => fromAge(e.target.value, months)} required={!months}
            aria-label="Estimated age in years"
          />
          <input
            type="number" min={0} max={11} className="form-control" placeholder="Months"
            value={months} onChange={(e) => fromAge(years, e.target.value)}
            aria-label="Estimated age, extra months"
          />
        </div>
      )}
      <label style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 6, fontSize: "0.75rem", color: "var(--text-muted)", cursor: "pointer" }}>
        <input
          type="checkbox"
          checked={estimated}
          onChange={(e) => {
            setYears("");
            setMonths("");
            onChange("", e.target.checked);
          }}
        />
        Exact date not known — enter estimated age
      </label>
      {dob && (
        <div style={{ fontSize: "0.75rem", color: "var(--teal-400)", marginTop: 2 }}>
          Age: {formatAge(dob, { estimated })}
          {estimated && ` (date of birth recorded as ${new Date(dob).toLocaleDateString("en-GB", { timeZone: "UTC" })}, estimated)`}
        </div>
      )}
    </div>
  );
}
