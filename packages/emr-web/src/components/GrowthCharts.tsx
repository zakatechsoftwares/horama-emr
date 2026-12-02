"use client";
/**
 * WHO growth charts for a child (under 16): weight-, length/height-, BMI- and head
 * circumference-for-age, with the WHO reference curves (median, ±2 and ±3 SD), the
 * child's measurements over time, z-scores and WHO flags. Data: GET
 * /patients/:id/growth (triage vitals + birth weight). A table view sits under the chart.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { formatAge } from "@emr/shared";
import {
  GROWTH_MEASURE_LABELS, MAX_MONTHS, ageInMonths, interpretZ, lmsAt, valueAtZ, zScore,
  type GrowthMeasure, type GrowthSex,
} from "@/lib/whoGrowth";

interface GrowthPoint { date: string; weight: number | null; height: number | null; headCircumference: number | null; muac: number | null; source: string }
interface GrowthData { dob: string | null; dobEstimated: boolean; gender: string | null; points: GrowthPoint[] }

const W = 640, H = 300, PAD = { l: 44, r: 34, t: 12, b: 34 };
const REF_Z = [-3, -2, 0, 2, 3];

function valueOf(p: GrowthPoint, m: GrowthMeasure): number | null {
  if (m === "weight") return p.weight;
  if (m === "height") return p.height;
  if (m === "ofc") return p.headCircumference;
  return p.weight && p.height ? Math.round((p.weight / (p.height / 100) ** 2) * 10) / 10 : null;
}

const niceStep = (span: number) => {
  const raw = span / 6;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  return [1, 2, 5, 10].map((k) => k * pow).find((s) => s >= raw) ?? raw;
};

export function GrowthCharts({ patientId }: { patientId: string }) {
  const { data } = useQuery<GrowthData>({
    queryKey: ["growth", patientId],
    queryFn: () => api.get(`/patients/${patientId}/growth`).then((r) => r.data),
    enabled: !!patientId,
  });
  const [measure, setMeasure] = useState<GrowthMeasure>("weight");
  const [hover, setHover] = useState<number | null>(null);

  const sex: GrowthSex | null = data?.gender === "MALE" ? "male" : data?.gender === "FEMALE" ? "female" : null;
  const nowMonths = data?.dob ? ageInMonths(data.dob, new Date()) : 0;
  const measures = (Object.keys(GROWTH_MEASURE_LABELS) as GrowthMeasure[]).filter((m) => nowMonths <= MAX_MONTHS[m] || m === "height" || m === "bmi");

  const chart = useMemo(() => {
    if (!data?.dob || !sex) return null;
    const maxM = MAX_MONTHS[measure];
    const end = Math.min(maxM, nowMonths <= 24 ? 24 : nowMonths <= 60 ? 60 : Math.ceil((nowMonths + 6) / 12) * 12);
    const start = end <= 60 ? 0 : Math.max(0, end - 120);
    const pts = (data.points || [])
      .map((p) => {
        const age = ageInMonths(data.dob!, p.date);
        const v = valueOf(p, measure);
        if (v == null || age < start - 0.01 || age > end + 0.01) return null;
        const z = zScore(measure, sex, Math.max(0, age), v);
        return { ...p, age, v, z, flag: interpretZ(measure, z, age) };
      })
      .filter(Boolean) as (GrowthPoint & { age: number; v: number; z: number | null; flag: ReturnType<typeof interpretZ> })[];
    const curves = REF_Z.map((z) => {
      const line: [number, number][] = [];
      for (let m = start; m <= end; m += end - start > 60 ? 2 : 0.5) {
        const lms = lmsAt(measure, sex, m);
        if (lms) line.push([m, valueAtZ(lms, z)]);
      }
      return { z, line };
    });
    const ys = [...curves.flatMap((c) => c.line.map((p) => p[1])), ...pts.map((p) => p.v)];
    let yMin = Math.min(...ys), yMax = Math.max(...ys);
    const padY = (yMax - yMin) * 0.05;
    yMin -= padY; yMax += padY;
    const x = (m: number) => PAD.l + ((m - start) / (end - start)) * (W - PAD.l - PAD.r);
    const y = (v: number) => H - PAD.b - ((v - yMin) / (yMax - yMin)) * (H - PAD.t - PAD.b);
    const yStep = niceStep(yMax - yMin);
    const yTicks: number[] = [];
    for (let t = Math.ceil(yMin / yStep) * yStep; t <= yMax; t += yStep) yTicks.push(Math.round(t * 100) / 100);
    const xStep = end - start <= 24 ? 3 : end - start <= 60 ? 6 : 12;
    const xTicks: number[] = [];
    for (let t = start; t <= end; t += xStep) xTicks.push(t);
    return { start, end, pts, curves, x, y, yTicks, xTicks };
  }, [data, sex, measure, nowMonths]);

  if (!data) return null;
  if (!data.dob || !sex) {
    return <div style={{ fontSize: "0.82rem", color: "var(--text-muted)" }}>Growth charts need the patient&apos;s date of birth and sex.</div>;
  }
  const label = GROWTH_MEASURE_LABELS[measure];
  const ageLabel = (m: number) => (chart && chart.end - chart.start <= 60 ? `${m}m` : `${Math.round(m / 12)}y`);
  const latest = chart?.pts[chart.pts.length - 1];

  return (
    <div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
        {measures.map((m) => (
          <button
            key={m} type="button" onClick={() => { setMeasure(m); setHover(null); }}
            className={`btn btn-sm ${m === measure ? "btn-primary" : "btn-secondary"}`}
          >
            {GROWTH_MEASURE_LABELS[m].title}
          </button>
        ))}
      </div>
      {measure === "weight" && nowMonths > MAX_MONTHS.weight && (
        <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginBottom: 6 }}>WHO publishes weight-for-age only up to 10 years — use BMI-for-age for older children.</div>
      )}
      {chart && (
        <>
          <div style={{ fontSize: "0.85rem", fontWeight: 700, marginBottom: 2 }}>
            {label.title} ({sex === "male" ? "boys" : "girls"}, {chart.start === 0 && chart.end <= 60 ? `0–${chart.end} months` : `${Math.round(chart.start / 12)}–${Math.round(chart.end / 12)} years`})
          </div>
          {latest ? (
            <div style={{ fontSize: "0.78rem", marginBottom: 6 }}>
              Latest: <strong>{latest.v} {label.unit}</strong> at {formatAge(data.dob, { on: latest.date })} — z = <strong>{latest.z ?? "—"}</strong>
              {latest.flag && (
                <span style={{ marginLeft: 8, fontWeight: 700, color: latest.flag.severity === "severe" ? "var(--red-400)" : "var(--amber-400)" }}>
                  {latest.flag.severity === "severe" ? "⛔" : "⚠️"} {latest.flag.label}
                </span>
              )}
            </div>
          ) : (
            <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginBottom: 6 }}>No {label.title.toLowerCase().replace("-for-age", "")} measurements yet for this age range.</div>
          )}
          <div style={{ position: "relative" }}>
            <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label={`${label.title} chart`}>
              {chart.yTicks.map((t) => (
                <g key={`y${t}`}>
                  <line x1={PAD.l} x2={W - PAD.r} y1={chart.y(t)} y2={chart.y(t)} stroke="var(--border-color)" strokeWidth={1} />
                  <text x={PAD.l - 6} y={chart.y(t) + 4} textAnchor="end" fontSize={10} fill="var(--text-muted)">{t}</text>
                </g>
              ))}
              {chart.xTicks.map((t) => (
                <text key={`x${t}`} x={chart.x(t)} y={H - PAD.b + 16} textAnchor="middle" fontSize={10} fill="var(--text-muted)">{ageLabel(t)}</text>
              ))}
              <text x={(PAD.l + W - PAD.r) / 2} y={H - 4} textAnchor="middle" fontSize={10} fill="var(--text-muted)">Age</text>
              <text x={12} y={PAD.t + 8} fontSize={10} fill="var(--text-muted)">{label.unit}</text>
              {chart.curves.map((c) => (
                <g key={c.z}>
                  <polyline
                    points={c.line.map(([m, v]) => `${chart.x(m)},${chart.y(v)}`).join(" ")}
                    fill="none" stroke="var(--text-muted)"
                    strokeOpacity={c.z === 0 ? 0.9 : Math.abs(c.z) === 2 ? 0.7 : 0.45}
                    strokeWidth={c.z === 0 ? 2 : 1.5}
                    strokeDasharray={c.z === 0 ? undefined : Math.abs(c.z) === 2 ? "6 4" : "2 4"}
                  />
                  {c.line.length > 0 && (
                    <text x={chart.x(c.line[c.line.length - 1][0]) + 4} y={chart.y(c.line[c.line.length - 1][1]) + 3} fontSize={10} fill="var(--text-muted)">
                      {c.z > 0 ? `+${c.z}` : c.z === 0 ? "0" : `−${-c.z}`}
                    </text>
                  )}
                </g>
              ))}
              {chart.pts.length > 1 && (
                <polyline points={chart.pts.map((p) => `${chart.x(p.age)},${chart.y(p.v)}`).join(" ")} fill="none" stroke="var(--teal-400)" strokeWidth={2} />
              )}
              {chart.pts.map((p, i) => (
                <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0}>
                  <circle cx={chart.x(p.age)} cy={chart.y(p.v)} r={12} fill="transparent" />
                  <circle cx={chart.x(p.age)} cy={chart.y(p.v)} r={hover === i ? 6 : 4.5} fill="var(--teal-400)" stroke="var(--bg-primary, #0b1220)" strokeWidth={2} />
                </g>
              ))}
            </svg>
            {hover != null && chart.pts[hover] && (() => {
              const p = chart.pts[hover];
              const left = (chart.x(p.age) / W) * 100;
              return (
                <div style={{ position: "absolute", left: `${Math.min(Math.max(left, 12), 78)}%`, top: 4, transform: "translateX(-50%)", padding: "6px 10px", borderRadius: 8, background: "var(--bg-secondary, #111827)", border: "1px solid var(--border-color)", fontSize: "0.75rem", pointerEvents: "none", whiteSpace: "nowrap", zIndex: 2 }}>
                  <div style={{ fontWeight: 700 }}>{p.v} {label.unit} · z {p.z ?? "—"}</div>
                  <div style={{ color: "var(--text-muted)" }}>{new Date(p.date).toLocaleDateString("en-GB")} · {formatAge(data.dob, { on: p.date })}{p.source === "Birth" ? " · birth" : ""}</div>
                  {p.flag && <div style={{ color: p.flag.severity === "severe" ? "var(--red-400)" : "var(--amber-400)", fontWeight: 600 }}>{p.flag.label}</div>}
                </div>
              );
            })()}
          </div>
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 4 }}>
            <span><span style={{ display: "inline-block", width: 18, borderTop: "2px solid var(--teal-400)", verticalAlign: "middle", marginRight: 4 }} />This child</span>
            <span><span style={{ display: "inline-block", width: 18, borderTop: "2px solid var(--text-muted)", verticalAlign: "middle", marginRight: 4 }} />WHO median</span>
            <span><span style={{ display: "inline-block", width: 18, borderTop: "1.5px dashed var(--text-muted)", verticalAlign: "middle", marginRight: 4 }} />±2 SD</span>
            <span><span style={{ display: "inline-block", width: 18, borderTop: "1.5px dotted var(--text-muted)", verticalAlign: "middle", marginRight: 4 }} />±3 SD</span>
          </div>
          {chart.pts.length > 0 && (
            <details style={{ marginTop: 8 }}>
              <summary style={{ cursor: "pointer", fontSize: "0.78rem", color: "var(--teal-400)" }}>Table view</summary>
              <table className="emr-table" style={{ marginTop: 6, fontSize: "0.8rem" }}>
                <thead><tr><th>Date</th><th>Age</th><th style={{ textAlign: "right" }}>{label.unit}</th><th style={{ textAlign: "right" }}>z-score</th><th>WHO</th></tr></thead>
                <tbody>
                  {chart.pts.map((p, i) => (
                    <tr key={i}>
                      <td>{new Date(p.date).toLocaleDateString("en-GB")}{p.source === "Birth" ? " (birth)" : ""}</td>
                      <td>{formatAge(data.dob, { on: p.date })}</td>
                      <td style={{ textAlign: "right" }}>{p.v}</td>
                      <td style={{ textAlign: "right" }}>{p.z ?? "—"}</td>
                      <td style={{ color: p.flag ? (p.flag.severity === "severe" ? "var(--red-400)" : "var(--amber-400)") : "var(--text-muted)" }}>{p.flag?.label ?? "Normal range"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}
        </>
      )}
    </div>
  );
}
