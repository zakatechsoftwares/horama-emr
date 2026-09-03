"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { TopBar } from "@/components/TopBar";
import toast from "react-hot-toast";
import { getTheaterRooms, createTheaterRoom, updateTheaterRoom, TheaterRoom } from "@/lib/api/theater";

export default function AdminTheaterRoomsPage() {
  const qc = useQueryClient();
  const [showModal, setShowModal] = useState(false);
  const [editRoom, setEditRoom] = useState<TheaterRoom | null>(null);
  const [form, setForm] = useState({ name: "", description: "" });
  const [actionError, setActionError] = useState("");

  const { data: rooms = [], isLoading } = useQuery<TheaterRoom[]>({
    queryKey: ["admin-theater-rooms"],
    queryFn: getTheaterRooms,
    refetchInterval: 30_000,
  });

  const openEdit = (room: TheaterRoom) => {
    setEditRoom(room);
    setForm({ name: room.name, description: room.description || "" });
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError("");
    try {
      if (editRoom) {
        await updateTheaterRoom(editRoom.id, { name: form.name, description: form.description });
      } else {
        await createTheaterRoom({ name: form.name, description: form.description });
      }
      qc.invalidateQueries({ queryKey: ["admin-theater-rooms"] });
      setShowModal(false);
      setEditRoom(null);
      setForm({ name: "", description: "" });
    } catch (err: any) {
      setActionError(err.response?.data?.error || "Failed to save theater room");
    }
  };

  const handleToggleActive = async (room: TheaterRoom) => {
    try {
      await updateTheaterRoom(room.id, { isActive: !room.isActive });
      qc.invalidateQueries({ queryKey: ["admin-theater-rooms"] });
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to update theater room");
    }
  };

  return (
    <>
      <TopBar title="Theater Rooms" subtitle="Manage operating theater rooms for case scheduling" />
      <div className="page-content">
        {showModal && (
          <div className="modal-overlay">
            <div className="modal-content glass animate-fade-up" style={{ maxWidth: 480 }}>
              <div className="modal-header">
                <h3 style={{ margin: 0 }}>{editRoom ? `Edit ${editRoom.name}` : "Add Theater Room"}</h3>
                <button className="btn-icon" onClick={() => { setShowModal(false); setEditRoom(null); }}>×</button>
              </div>
              <form onSubmit={handleSubmit} style={{ padding: "20px 24px" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 16, marginBottom: 16 }}>
                  <div>
                    <label className="form-label">Room Name *</label>
                    <input className="form-control" value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} required placeholder="e.g. Theater 1" />
                  </div>
                  <div>
                    <label className="form-label">Description</label>
                    <input className="form-control" value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} placeholder="Optional description" />
                  </div>
                </div>
                {actionError && (
                  <div style={{ padding: "10px 14px", background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.2)", borderRadius: "var(--radius-sm)", color: "var(--red-400)", marginBottom: 16, fontSize: "0.875rem" }}>
                    ⚠️ {actionError}
                  </div>
                )}
                <div style={{ display: "flex", gap: 10, borderTop: "1px solid var(--border-color)", paddingTop: 18 }}>
                  <button type="submit" className="btn btn-primary">✅ {editRoom ? "Save Changes" : "Create Room"}</button>
                  <button type="button" className="btn btn-secondary" onClick={() => { setShowModal(false); setEditRoom(null); }}>Cancel</button>
                </div>
              </form>
            </div>
          </div>
        )}

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
          <h2 style={{ margin: 0, fontSize: "1rem", fontWeight: 600 }}>Theater Rooms ({rooms.length})</h2>
          <button className="btn btn-primary" onClick={() => { setEditRoom(null); setForm({ name: "", description: "" }); setShowModal(true); }}>+ Add Room</button>
        </div>

        {isLoading && (
          <div className="glass" style={{ padding: "48px 24px", textAlign: "center", color: "var(--text-muted)" }}>Loading theater rooms...</div>
        )}
        {!isLoading && rooms.length === 0 && (
          <div className="glass" style={{ padding: "48px 24px", textAlign: "center", color: "var(--text-muted)" }}>No theater rooms configured yet.</div>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16 }}>
          {rooms.map((room) => (
            <div key={room.id} className="glass animate-fade-up" style={{ padding: 20 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
                <div style={{ fontWeight: 700 }}>🏥 {room.name}</div>
                <span className={`badge ${room.isActive ? "badge-green" : "badge-slate"}`}>{room.isActive ? "Active" : "Inactive"}</span>
              </div>
              {room.description && <div style={{ fontSize: "0.875rem", color: "var(--text-muted)", marginBottom: 16 }}>{room.description}</div>}
              <div style={{ display: "flex", gap: 8 }}>
                <button className="btn btn-secondary btn-sm" onClick={() => openEdit(room)}>Edit</button>
                <button className="btn btn-secondary btn-sm" onClick={() => handleToggleActive(room)}>{room.isActive ? "Deactivate" : "Activate"}</button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
