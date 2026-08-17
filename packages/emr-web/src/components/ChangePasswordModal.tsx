"use client";
import React, { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { api } from "@/lib/api";
import toast from "react-hot-toast";
import { KeyRound, X } from "lucide-react";

export function ChangePasswordModal({ onClose }: { onClose: () => void }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const mutation = useMutation({
    mutationFn: async () => {
      if (newPassword !== confirmPassword) {
        throw new Error("New passwords do not match");
      }
      if (newPassword.length < 6) {
        throw new Error("New password must be at least 6 characters");
      }
      const res = await api.post("/auth/change-password", { currentPassword, newPassword });
      return res.data;
    },
    onSuccess: () => {
      toast.success("Password changed successfully!");
      onClose();
    },
    onError: (err: any) => {
      toast.error(err.message || err.response?.data?.error || "Failed to change password");
    }
  });

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="glass modal-content animate-fade-up" onClick={e => e.stopPropagation()} style={{ width: "100%", maxWidth: 400 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <div className="section-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <KeyRound size={18} color="#3b82f6" /> Change Password
          </div>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div>
            <label className="form-label">Current Password</label>
            <input 
              type="password" 
              className="form-control" 
              value={currentPassword} 
              onChange={e => setCurrentPassword(e.target.value)} 
            />
          </div>
          <div>
            <label className="form-label">New Password</label>
            <input 
              type="password" 
              className="form-control" 
              value={newPassword} 
              onChange={e => setNewPassword(e.target.value)} 
            />
          </div>
          <div>
            <label className="form-label">Confirm New Password</label>
            <input 
              type="password" 
              className="form-control" 
              value={confirmPassword} 
              onChange={e => setConfirmPassword(e.target.value)} 
            />
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 24 }}>
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button 
            className="btn btn-primary" 
            onClick={() => mutation.mutate()}
            disabled={mutation.isPending || !currentPassword || !newPassword || !confirmPassword}
          >
            {mutation.isPending ? "Changing..." : "Save Password"}
          </button>
        </div>
      </div>
    </div>
  );
}