"use client";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";

export function Tab3Visits({ booking }: { booking: any }) {
  const queryClient = useQueryClient();
  const [showModal, setShowModal] = useState(false);
  const [formData, setFormData] = useState({
    visitDate: new Date().toISOString().split("T")[0],
    fundalHeightCm: "",
    lie: "",
    presentationPosition: "",
    descent: "",
    fetalHeartSounds: "",
    bpMmhg: "",
    weightKg: "",
    oedema: "",
    urineProtein: "",
    urineSugar: "",
    pcv: "",
    remarks: ""
  });

  const visits = booking.followupVisits || [];

  const addVisitMutation = useMutation({
    mutationFn: (data: any) => api.post("/maternity/visits", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["anc-booking", booking.id] });
      setShowModal(false);
      alert("Visit recorded successfully");
    }
  });

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    addVisitMutation.mutate({ bookingId: booking.id, ...formData });
  };

  // Chart Data Formatting
  const chartData = visits.map((v: any) => ({
    name: `Visit ${v.visitNumber}`,
    ga: v.gestationalAgeDays ? Math.floor(v.gestationalAgeDays / 7) : 0,
    fundalHeight: v.fundalHeightCm,
    weight: v.weightKg,
    systolic: v.bpMmhg ? parseInt(v.bpMmhg.split("/")[0]) : null,
    diastolic: v.bpMmhg ? parseInt(v.bpMmhg.split("/")[1]) : null,
  })).sort((a: any, b: any) => a.ga - b.ga);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      
      {/* Visits Table */}
      <div className="glass" style={{ padding: "20px 24px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "16px", alignItems: "center" }}>
          <h3 className="section-title" style={{ margin: 0 }}>Follow-up Visits</h3>
          <button className="btn btn-primary btn-sm" onClick={() => setShowModal(true)}>+ Record Visit</button>
        </div>

        <div style={{ overflowX: "auto" }}>
          <table className="emr-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>GA</th>
                <th>Fundal Ht.</th>
                <th>Lie / Pres.</th>
                <th>FHS</th>
                <th>BP (mmHg)</th>
                <th>Wt (kg)</th>
                <th>Urine</th>
                <th>Remarks</th>
              </tr>
            </thead>
            <tbody>
              {visits.length === 0 && (
                <tr><td colSpan={9} style={{ textAlign: "center", padding: "24px", color: "var(--text-muted)" }}>No visits recorded yet.</td></tr>
              )}
              {visits.map((v: any) => (
                <tr key={v.id}>
                  <td>{new Date(v.visitDate).toLocaleDateString()}</td>
                  <td>{v.gestationalAgeDays ? `${Math.floor(v.gestationalAgeDays/7)}w ${v.gestationalAgeDays%7}d` : "—"}</td>
                  <td>{v.fundalHeightCm || "—"} cm</td>
                  <td>{v.lie} / {v.presentationPosition}</td>
                  <td>{v.fetalHeartSounds || "—"}</td>
                  <td style={{ color: v.bpMmhg && parseInt(v.bpMmhg.split("/")[0]) >= 160 ? "var(--red-400)" : "inherit" }}>
                    {v.bpMmhg || "—"}
                  </td>
                  <td>{v.weightKg || "—"}</td>
                  <td>{v.urineProtein && `Prot: ${v.urineProtein}`}<br/>{v.urineSugar && `Sug: ${v.urineSugar}`}</td>
                  <td>{v.remarks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Charts */}
      {visits.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "24px" }}>
          <div className="glass" style={{ padding: "20px" }}>
            <h4 style={{ marginBottom: "16px", fontSize: "1rem" }}>Fundal Height Trend</h4>
            <div style={{ height: "250px" }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
                  <XAxis dataKey="ga" name="GA (weeks)" stroke="rgba(255,255,255,0.5)" />
                  <YAxis stroke="rgba(255,255,255,0.5)" />
                  <Tooltip contentStyle={{ background: "#111", border: "1px solid #333", borderRadius: 8 }} />
                  <Line type="monotone" dataKey="fundalHeight" name="SFH (cm)" stroke="var(--teal-400)" strokeWidth={3} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="glass" style={{ padding: "20px" }}>
            <h4 style={{ marginBottom: "16px", fontSize: "1rem" }}>Blood Pressure Trend</h4>
            <div style={{ height: "250px" }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
                  <XAxis dataKey="ga" name="GA (weeks)" stroke="rgba(255,255,255,0.5)" />
                  <YAxis stroke="rgba(255,255,255,0.5)" />
                  <Tooltip contentStyle={{ background: "#111", border: "1px solid #333", borderRadius: 8 }} />
                  <Legend />
                  <Line type="monotone" dataKey="systolic" name="Systolic" stroke="var(--red-400)" strokeWidth={2} />
                  <Line type="monotone" dataKey="diastolic" name="Diastolic" stroke="var(--blue-400)" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Modal */}
      {showModal && (
        <div className="modal-backdrop">
          <div className="glass modal-content" style={{ width: "600px", padding: "24px" }}>
            <h3 className="section-title">Record Follow-up Visit</h3>
            <form onSubmit={handleSave} style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px", marginTop: "16px" }}>
              <div>
                <label className="form-label">Visit Date</label>
                <input type="date" className="form-control" value={formData.visitDate} onChange={e => setFormData({...formData, visitDate: e.target.value})} required />
              </div>
              <div>
                <label className="form-label">BP (mmHg)</label>
                <input type="text" className="form-control" placeholder="120/80" value={formData.bpMmhg} onChange={e => setFormData({...formData, bpMmhg: e.target.value})} />
              </div>
              <div>
                <label className="form-label">Weight (kg)</label>
                <input type="number" step="0.1" className="form-control" value={formData.weightKg} onChange={e => setFormData({...formData, weightKg: e.target.value})} />
              </div>
              <div>
                <label className="form-label">Fundal Height (cm)</label>
                <input type="number" className="form-control" value={formData.fundalHeightCm} onChange={e => setFormData({...formData, fundalHeightCm: e.target.value})} />
              </div>
              <div>
                <label className="form-label">Lie</label>
                <input type="text" className="form-control" value={formData.lie} onChange={e => setFormData({...formData, lie: e.target.value})} />
              </div>
              <div>
                <label className="form-label">Presentation</label>
                <input type="text" className="form-control" value={formData.presentationPosition} onChange={e => setFormData({...formData, presentationPosition: e.target.value})} />
              </div>
              <div>
                <label className="form-label">Descent</label>
                <input type="text" className="form-control" value={formData.descent} onChange={e => setFormData({...formData, descent: e.target.value})} />
              </div>
              <div>
                <label className="form-label">Fetal Heart Sounds</label>
                <input type="text" className="form-control" value={formData.fetalHeartSounds} onChange={e => setFormData({...formData, fetalHeartSounds: e.target.value})} />
              </div>
              <div>
                <label className="form-label">Urine Protein</label>
                <input type="text" className="form-control" placeholder="Nil / +" value={formData.urineProtein} onChange={e => setFormData({...formData, urineProtein: e.target.value})} />
              </div>
              <div>
                <label className="form-label">Urine Sugar</label>
                <input type="text" className="form-control" placeholder="Nil / +" value={formData.urineSugar} onChange={e => setFormData({...formData, urineSugar: e.target.value})} />
              </div>
              <div style={{ gridColumn: "span 2" }}>
                <label className="form-label">Remarks (IPT, TT, etc.)</label>
                <input type="text" className="form-control" value={formData.remarks} onChange={e => setFormData({...formData, remarks: e.target.value})} />
              </div>

              <div style={{ gridColumn: "span 2", display: "flex", justifyContent: "flex-end", gap: "12px", marginTop: "16px" }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={addVisitMutation.isPending}>Save Visit</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
