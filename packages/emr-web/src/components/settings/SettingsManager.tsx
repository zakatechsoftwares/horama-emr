"use client";

import React, { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import toast from "react-hot-toast";

export const SettingsManager = () => {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    HOSPITAL_NAME: "",
    HOSPITAL_TAGLINE: "",
    HOSPITAL_PHONE: "",
    HOSPITAL_EMAIL: "",
    HOSPITAL_ADDRESS: "",
    LAB_NAME: "",
    LAB_LICENSE_NO: "",
  });

  const { data: settings, isLoading } = useQuery({
    queryKey: ["app-settings"],
    queryFn: () => api.get("/settings").then((res) => res.data),
  });

  useEffect(() => {
    if (settings) {
      setForm((prev) => ({
        ...prev,
        HOSPITAL_NAME: settings.HOSPITAL_NAME || "Sample Specialist Hospital",
        HOSPITAL_TAGLINE: settings.HOSPITAL_TAGLINE || "Excellence in Healthcare",
        HOSPITAL_PHONE: settings.HOSPITAL_PHONE || "+234 800 000 0000",
        HOSPITAL_EMAIL: settings.HOSPITAL_EMAIL || "contact@samplespecialisthospital.com",
        HOSPITAL_ADDRESS: settings.HOSPITAL_ADDRESS || "123 Hospital Road, City",
        LAB_NAME: settings.LAB_NAME || "",
        LAB_LICENSE_NO: settings.LAB_LICENSE_NO || "",
      }));
    }
  }, [settings]);

  const updateMutation = useMutation({
    mutationFn: (updates: typeof form) => api.patch("/settings", updates),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["app-settings"] });
      toast.success("Settings updated successfully");
    },
    onError: (e: any) => {
      toast.error(e.response?.data?.error || "Failed to update settings");
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateMutation.mutate(form);
  };

  if (isLoading) {
    return <div style={{ padding: 40, textAlign: "center" }}>Loading settings...</div>;
  }

  return (
    <div style={{ maxWidth: 900 }}>
      <div className="glass animate-fade-up" style={{ padding: 24 }}>
        <h2 style={{ margin: "0 0 24px", fontSize: "1.25rem", color: "var(--text-primary)" }}>
          Global Hospital Settings
        </h2>
        <p style={{ color: "var(--text-muted)", marginBottom: 30, fontSize: "0.9rem" }}>
          These details are used across the application to generate official documents like receipts and invoices.
        </p>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
            <div>
              <label className="form-label">Hospital Name</label>
              <input
                className="form-control"
                value={form.HOSPITAL_NAME}
                onChange={(e) => setForm({ ...form, HOSPITAL_NAME: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="form-label">Hospital Tagline / Motto</label>
              <input
                className="form-control"
                value={form.HOSPITAL_TAGLINE}
                onChange={(e) => setForm({ ...form, HOSPITAL_TAGLINE: e.target.value })}
              />
            </div>
            <div>
              <label className="form-label">Phone Number</label>
              <input
                className="form-control"
                value={form.HOSPITAL_PHONE}
                onChange={(e) => setForm({ ...form, HOSPITAL_PHONE: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="form-label">Email Address</label>
              <input
                className="form-control"
                type="email"
                value={form.HOSPITAL_EMAIL}
                onChange={(e) => setForm({ ...form, HOSPITAL_EMAIL: e.target.value })}
              />
            </div>
          </div>
          <div>
            <label className="form-label">Official Address</label>
            <textarea
              className="form-control"
              rows={3}
              value={form.HOSPITAL_ADDRESS}
              onChange={(e) => setForm({ ...form, HOSPITAL_ADDRESS: e.target.value })}
            />
          </div>

          {/* Laboratory identification, printed in the header of every lab report. */}
          <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            <div>
              <label className="form-label">Laboratory Name (on lab reports)</label>
              <input
                className="form-control"
                value={form.LAB_NAME}
                onChange={(e) => setForm({ ...form, LAB_NAME: e.target.value })}
                placeholder="e.g. Medical Laboratory Department"
              />
            </div>
            <div>
              <label className="form-label">Laboratory Licence / Registration No.</label>
              <input
                className="form-control"
                value={form.LAB_LICENSE_NO}
                onChange={(e) => setForm({ ...form, LAB_LICENSE_NO: e.target.value })}
                placeholder="e.g. MLSCN registration number"
              />
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 10 }}>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={updateMutation.isPending}
            >
              {updateMutation.isPending ? "⏳ Saving..." : "💾 Save Settings"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
