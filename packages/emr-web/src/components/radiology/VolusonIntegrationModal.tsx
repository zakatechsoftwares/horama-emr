"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { X, Wifi, Radio, Cpu, RefreshCw, Upload, CheckCircle2, Copy, FileCode, HardDrive, UserPlus, UserMinus } from "lucide-react";
import { SearchableSelect } from "@/components/SearchableSelect";
import toast from "react-hot-toast";
import { format } from "date-fns";

interface VolusonIntegrationModalProps {
  onClose: () => void;
  onScanSelected?: (scan: any) => void;
}

export function VolusonIntegrationModal({ onClose, onScanSelected }: VolusonIntegrationModalProps) {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<"live" | "setup" | "import">("live");
  const [importing, setImporting] = useState(false);
  const [hospNumInput, setHospNumInput] = useState("");
  const [captionInput, setCaptionInput] = useState("");
  const [assigningScanIds, setAssigningScanIds] = useState<string[] | null>(null);
  const [assignInvestigationId, setAssignInvestigationId] = useState("");
  const [assigning, setAssigning] = useState(false);
  const [selectedScanIds, setSelectedScanIds] = useState<Set<string>>(new Set());
  const [unassigningId, setUnassigningId] = useState<string | null>(null);

  // Fetch Voluson Config Settings
  const { data: config } = useQuery({
    queryKey: ["voluson-config"],
    queryFn: () => api.get("/voluson/config").then((r) => r.data),
  });

  // Fetch Received Voluson Scans
  const { data: scansData, refetch: refetchScans, isLoading: loadingScans } = useQuery({
    queryKey: ["voluson-received-scans"],
    queryFn: () => api.get("/voluson/received-scans").then((r) => r.data),
    refetchInterval: 3000, // Poll every 3 seconds for live machine uploads
  });

  const receivedScans = scansData?.scans || [];
  const unmatchedScanIds: string[] = receivedScans.filter((s: any) => !s.matchedInvestigationId).map((s: any) => s.id);
  const allUnmatchedSelected = unmatchedScanIds.length > 0 && unmatchedScanIds.every((id) => selectedScanIds.has(id));
  const assigningScans = assigningScanIds ? receivedScans.filter((s: any) => assigningScanIds.includes(s.id)) : [];

  // Pending radiology/ultrasound investigations to assign an unmatched scan
  // to — only fetched while the "Assign to Patient" picker is actually open.
  const { data: pendingInvestigations = [], isLoading: loadingInvestigations } = useQuery({
    queryKey: ["voluson-pending-investigations"],
    queryFn: () => api.get("/investigations?category=RADIOLOGY&status=PENDING,PARTIAL").then((r) => r.data),
    enabled: !!assigningScanIds,
  });

  const toggleSelectScan = (id: string) => {
    setSelectedScanIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const toggleSelectAllUnmatched = () => {
    setSelectedScanIds(allUnmatchedSelected ? new Set() : new Set(unmatchedScanIds));
  };

  // Handles both a single scan (the per-row "Assign to Patient" button) and
  // several at once (the selection toolbar's bulk button) — always through
  // the bulk endpoint, which assigns sequentially so scans headed to the
  // same investigation don't race each other overwriting resultData.images.
  const handleAssignScan = async () => {
    if (!assigningScanIds || assigningScanIds.length === 0 || !assignInvestigationId) return;
    setAssigning(true);
    try {
      const { data } = await api.patch("/voluson/received-scans/assign-bulk", {
        scanIds: assigningScanIds,
        investigationId: assignInvestigationId,
      });
      if (data.failedCount > 0) {
        toast.error(`${data.assignedCount} assigned, ${data.failedCount} failed`);
      } else {
        toast.success(assigningScanIds.length > 1 ? `${data.assignedCount} scans assigned to patient` : "Scan assigned to patient");
      }
      setAssigningScanIds(null);
      setAssignInvestigationId("");
      setSelectedScanIds(new Set());
      refetchScans();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to assign scan(s)");
    } finally {
      setAssigning(false);
    }
  };

  const handleUnassignScan = async (scan: any) => {
    if (!window.confirm(`Remove "${scan.filename}" from the patient's record and make it assignable again?`)) return;
    setUnassigningId(scan.id);
    try {
      await api.patch(`/voluson/received-scans/${scan.id}/unassign`);
      toast.success("Scan unassigned — you can assign it to a patient again");
      refetchScans();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to unassign scan");
    } finally {
      setUnassigningId(null);
    }
  };

  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    toast.success(`${label} copied to clipboard!`);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setImporting(true);
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const reader = new FileReader();
        const base64Promise = new Promise<string>((resolve, reject) => {
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = reject;
        });
        reader.readAsDataURL(file);

        const base64Data = await base64Promise;

        const res = await api.post("/voluson/auto-import", {
          base64Data,
          filename: file.name,
          patientHospitalNumber: hospNumInput || undefined,
          caption: captionInput || "GE Voluson Ultrasound Scan",
        });

        toast.success(`Imported ${file.name}`);
        if (onScanSelected && res.data?.scan) {
          onScanSelected(res.data.scan);
        }
      }
      refetchScans();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to import Voluson scan");
    } finally {
      setImporting(false);
    }
  };

  return (
    <>
    <div className="modal-backdrop">
      <div className="glass modal-content animate-fade-up" style={{ maxWidth: 780, padding: 0, overflow: "hidden" }}>

        {/* Header */}
        <div style={{ padding: "20px 24px", borderBottom: "1px solid var(--border-color)", background: "rgba(0,0,0,0.02)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: "1.15rem", display: "flex", alignItems: "center", gap: 10, color: "var(--text-primary)" }}>
              <span>📡 GE Voluson Scanner Integration</span>
              <span
                className={`badge ${config?.listenerActive ? "badge-green" : "badge-amber"}`}
                style={{ fontSize: "0.72rem", background: config?.listenerActive ? "#10b981" : "#f59e0b", color: "#fff" }}
              >
                {config?.listenerActive ? "DICOM C-STORE ACTIVE" : "NETWORK LISTENER OFFLINE"}
              </span>
            </div>
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 2 }}>
              Compatible with GE Voluson E8 / S8 / S10 / S6 / P8 / X300 OB-GYN Ultrasound Systems
            </div>
          </div>

          <button className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {/* Tab Navigation */}
        <div style={{ display: "flex", borderBottom: "1px solid var(--border-color)", background: "rgba(0,0,0,0.01)" }}>
          <button 
            onClick={() => setActiveTab("live")}
            style={{ flex: 1, padding: "12px 16px", border: "none", background: activeTab === "live" ? "var(--bg-card)" : "transparent", borderBottom: activeTab === "live" ? "2px solid #0d9488" : "none", color: activeTab === "live" ? "#0d9488" : "var(--text-muted)", fontWeight: 600, cursor: "pointer", fontSize: "0.85rem", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}
          >
            <Radio size={16} /> Live Scanner Feeds ({receivedScans.length})
          </button>
          <button 
            onClick={() => setActiveTab("import")}
            style={{ flex: 1, padding: "12px 16px", border: "none", background: activeTab === "import" ? "var(--bg-card)" : "transparent", borderBottom: activeTab === "import" ? "2px solid #0d9488" : "none", color: activeTab === "import" ? "#0d9488" : "var(--text-muted)", fontWeight: 600, cursor: "pointer", fontSize: "0.85rem", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}
          >
            <HardDrive size={16} /> Import from Voluson USB / Folder
          </button>
          <button 
            onClick={() => setActiveTab("setup")}
            style={{ flex: 1, padding: "12px 16px", border: "none", background: activeTab === "setup" ? "var(--bg-card)" : "transparent", borderBottom: activeTab === "setup" ? "2px solid #0d9488" : "none", color: activeTab === "setup" ? "#0d9488" : "var(--text-muted)", fontWeight: 600, cursor: "pointer", fontSize: "0.85rem", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}
          >
            <Cpu size={16} /> Scanner DICOM Setup Guide
          </button>
        </div>

        {/* Tab 1: Live Scanner Feeds */}
        {activeTab === "live" && (
          <div style={{ padding: 24 }}>
            {config?.relayRequired && (
              <div style={{ padding: 14, background: "rgba(59,130,246,0.08)", border: "1px solid rgba(59,130,246,0.25)", borderRadius: "var(--radius-md)", marginBottom: 16, fontSize: "0.82rem", color: "var(--text-primary)" }}>
                ℹ️ This EMR runs in the cloud, so the scanner can never push images to it directly over the hospital network — see the <b>Scanner DICOM Setup Guide</b> tab for how to set up a local relay. Until then, use <b>Import from Voluson USB / Folder</b>.
              </div>
            )}
            {config && !config.listenerActive && !config.relayRequired && (
              <div style={{ padding: 14, background: "rgba(245,158,11,0.08)", border: "1px solid rgba(245,158,11,0.25)", borderRadius: "var(--radius-md)", marginBottom: 16, fontSize: "0.82rem", color: "var(--text-primary)" }}>
                ⚠️ The network DICOM receiver isn't running on this server right now, so the scanner can't push images directly. Use the <b>Import from Voluson USB / Folder</b> tab instead, or check with IT that the DICOM listener service is deployed.
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 10 }}>
              <div style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
                {config?.listenerActive
                  ? <>Auto-polling GE Voluson DICOM C-STORE network receiver on port <b>{config?.port ?? "Not available"}</b>...</>
                  : "Network DICOM receiver offline."}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.8rem", color: unmatchedScanIds.length > 0 ? "var(--text-primary)" : "var(--text-muted)", cursor: unmatchedScanIds.length > 0 ? "pointer" : "default" }}>
                  <input
                    type="checkbox"
                    checked={allUnmatchedSelected}
                    disabled={unmatchedScanIds.length === 0}
                    onChange={toggleSelectAllUnmatched}
                    style={{ width: 15, height: 15, cursor: unmatchedScanIds.length > 0 ? "pointer" : "default" }}
                  />
                  Select all unmatched
                </label>
                <button className="btn btn-secondary btn-sm" onClick={() => refetchScans()} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <RefreshCw size={14} /> Refresh Feeds
                </button>
              </div>
            </div>

            {selectedScanIds.size > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px", marginBottom: 14, background: "rgba(13,148,136,0.08)", border: "1px solid rgba(13,148,136,0.3)", borderRadius: "var(--radius-md)" }}>
                <div style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--text-primary)" }}>
                  {selectedScanIds.size} scan{selectedScanIds.size > 1 ? "s" : ""} selected
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button className="btn btn-secondary btn-sm" onClick={() => setSelectedScanIds(new Set())}>
                    Clear
                  </button>
                  <button
                    className="btn btn-primary btn-sm"
                    style={{ display: "flex", alignItems: "center", gap: 6 }}
                    onClick={() => { setAssigningScanIds([...selectedScanIds]); setAssignInvestigationId(""); }}
                  >
                    <UserPlus size={14} /> Assign {selectedScanIds.size} to Patient
                  </button>
                </div>
              </div>
            )}

            {loadingScans ? (
              <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Connecting to Voluson DICOM listener...</div>
            ) : receivedScans.length === 0 ? (
              <div style={{ padding: 40, textAlign: "center", background: "rgba(0,0,0,0.02)", borderRadius: "var(--radius-md)", border: "1px dashed var(--border-color)" }}>
                <div style={{ fontSize: "1.8rem", marginBottom: 8 }}>📡</div>
                <div style={{ fontWeight: 600, color: "var(--text-primary)", fontSize: "0.9rem" }}>Waiting for GE Voluson Scanner Transmission...</div>
                <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 4, maxWidth: 460, margin: "4px auto 0" }}>
                  Press <b>End Exam</b> or <b>Save DICOM</b> on your GE Voluson console to transmit ultrasound scans directly over the network to the EMR.
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10, maxHeight: 360, overflowY: "auto" }}>
                {receivedScans.map((scan: any) => (
                  <div 
                    key={scan.id}
                    style={{ 
                      padding: 14, 
                      borderRadius: "var(--radius-md)", 
                      background: "var(--bg-card)", 
                      border: "1px solid var(--border-color)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                      {scan.matchedInvestigationId ? (
                        <div style={{ width: 18, flexShrink: 0 }} />
                      ) : (
                        <input
                          type="checkbox"
                          checked={selectedScanIds.has(scan.id)}
                          onChange={() => toggleSelectScan(scan.id)}
                          style={{ width: 18, height: 18, cursor: "pointer", flexShrink: 0 }}
                        />
                      )}
                      <div style={{ width: 50, height: 50, borderRadius: 8, background: "#0f172a", display: "flex", alignItems: "center", justifyContent: "center", color: "#38bdf8", fontWeight: 700, fontSize: "0.75rem", flexShrink: 0 }}>
                        US .DCM
                      </div>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: "0.88rem", color: "var(--text-primary)" }}>
                          📁 {scan.filename}
                        </div>
                        <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: 2 }}>
                          Patient ID: <b>{scan.patientHospitalNumber || "Unassigned"}</b> • Received: {format(new Date(scan.receivedAt), "PPP p")}
                        </div>
                        {scan.biometrics && Object.keys(scan.biometrics).length > 0 && (
                          <div style={{ fontSize: "0.72rem", color: "#10b981", marginTop: 4, fontWeight: 600 }}>
                            Biometrics Extracted: {Object.entries(scan.biometrics).map(([k, v]) => `${k.toUpperCase()}: ${v}`).join(" • ")}
                          </div>
                        )}
                      </div>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      {scan.matchedInvestigationId ? (
                        <>
                          <span className="badge badge-teal" style={{ fontSize: "0.7rem" }}>
                            ✓ Assigned to Patient
                          </span>
                          <button
                            className="btn btn-secondary btn-sm"
                            style={{ display: "flex", alignItems: "center", gap: 6 }}
                            onClick={() => handleUnassignScan(scan)}
                            disabled={unassigningId === scan.id}
                            title="Remove this scan from the patient's record so it can be assigned again"
                          >
                            <UserMinus size={14} /> {unassigningId === scan.id ? "Unassigning..." : "Unassign"}
                          </button>
                        </>
                      ) : (
                        <button
                          className="btn btn-secondary btn-sm"
                          style={{ display: "flex", alignItems: "center", gap: 6 }}
                          onClick={() => { setAssigningScanIds([scan.id]); setAssignInvestigationId(""); }}
                        >
                          <UserPlus size={14} /> Assign to Patient
                        </button>
                      )}
                      {onScanSelected && (
                        <button
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            onScanSelected(scan);
                            toast.success("Voluson scan attached!");
                            onClose();
                          }}
                        >
                          Attach to Report
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Manual Import from Voluson USB / Folder */}
        {activeTab === "import" && (
          <div style={{ padding: 24 }}>
            <div style={{ padding: 16, background: "rgba(2,132,199,0.06)", border: "1px solid rgba(2,132,199,0.2)", borderRadius: "var(--radius-md)", marginBottom: 20 }}>
              <div style={{ fontWeight: 600, color: "#0284c7", fontSize: "0.88rem", marginBottom: 4 }}>
                📁 Direct Import from GE Voluson USB Flash Drive or Shared Folder
              </div>
              <div style={{ fontSize: "0.8rem", color: "var(--text-primary)", lineHeight: 1.5 }}>
                Select `.dcm` DICOM files or exported JPEG/PNG image frames saved from your GE Voluson ultrasound console to import into the EMR.
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 14, marginBottom: 20 }}>
              <div>
                <label className="form-label">Patient Hospital Number (Optional)</label>
                <input 
                  type="text" 
                  className="form-control" 
                  placeholder="e.g. HSH-2026-0012..." 
                  value={hospNumInput} 
                  onChange={(e) => setHospNumInput(e.target.value)} 
                />
              </div>

              <div>
                <label className="form-label">Scan Description / Caption</label>
                <input 
                  type="text" 
                  className="form-control" 
                  placeholder="e.g. 2nd Trimester Obstetric Anomaly Scan..." 
                  value={captionInput} 
                  onChange={(e) => setCaptionInput(e.target.value)} 
                />
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "center" }}>
              <label className="btn btn-primary" style={{ padding: "12px 28px", cursor: "pointer", fontSize: "0.92rem", display: "flex", alignItems: "center", gap: 8 }}>
                <Upload size={18} /> {importing ? "Importing Voluson Files..." : "Select Voluson DICOM / Image Files"}
                <input 
                  type="file" 
                  accept=".dcm,application/dicom,image/*" 
                  multiple 
                  onChange={handleImportFile} 
                  disabled={importing} 
                  style={{ display: "none" }} 
                />
              </label>
            </div>
          </div>
        )}

        {/* Tab 3: DICOM Setup Guide for GE Voluson Console */}
        {activeTab === "setup" && (
          <div style={{ padding: 24, maxHeight: 420, overflowY: "auto" }}>
            {config?.relayRequired && (
              <div style={{ padding: 14, background: "rgba(59,130,246,0.08)", border: "1px solid rgba(59,130,246,0.25)", borderRadius: "var(--radius-md)", marginBottom: 20, fontSize: "0.83rem", color: "var(--text-primary)", lineHeight: 1.6 }}>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>☁️ This EMR runs in the cloud — the scanner can&apos;t reach it directly</div>
                A GE Voluson pushes DICOM images over your hospital&apos;s local network. Since this EMR server lives in the cloud, not on that network, there is no IP address on this server the scanner could ever reach — entering one here would fail, the way a <b>&quot;Ping: Failed&quot;</b> result on the scanner already shows.
                <br /><br />
                Install the small <b>Voluson EMR Relay</b> on any PC on the same network as the scanner instead (see <code>packages/voluson-relay/README.md</code> in the EMR repository, or ask IT to set it up). It receives the scan locally and forwards it to this server automatically. Configure the scanner with <b>that relay PC&apos;s own IP address</b> (found via <code>ipconfig</code> on that PC), not anything shown below.
              </div>
            )}

            <div style={{ fontWeight: 700, fontSize: "0.95rem", marginBottom: 12, color: "var(--text-primary)" }}>
              GE Voluson Console DICOM Configuration Parameters:
            </div>

            <div className="max-md:!grid-cols-1" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 20 }}>
              <div style={{ padding: 12, background: "var(--bg-card)", borderRadius: "var(--radius-sm)", border: "1px solid var(--border-color)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Target AE Title</div>
                  <div style={{ fontWeight: 700, fontSize: "0.95rem", color: "#38bdf8" }}>{config?.aeTitle || "Not available"}</div>
                </div>
                <button className="btn btn-secondary btn-sm" disabled={!config?.aeTitle} onClick={() => { if(config?.aeTitle) handleCopy(config.aeTitle, "AE Title"); }}>
                  <Copy size={12} />
                </button>
              </div>

              <div style={{ padding: 12, background: "var(--bg-card)", borderRadius: "var(--radius-sm)", border: "1px solid var(--border-color)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{config?.relayRequired ? "IP Address" : "EMR Server IP Address"}</div>
                  {config?.relayRequired ? (
                    <div style={{ fontWeight: 600, fontSize: "0.82rem", color: "var(--text-muted)", fontStyle: "italic" }}>Use the relay PC&apos;s own IP (see note above)</div>
                  ) : (
                    <div style={{ fontWeight: 700, fontSize: "0.95rem", color: "#10b981" }}>{config?.ipAddress || "Not available"}</div>
                  )}
                </div>
                {!config?.relayRequired && (
                  <button className="btn btn-secondary btn-sm" disabled={!config?.ipAddress} onClick={() => { if(config?.ipAddress) handleCopy(config.ipAddress, "IP Address"); }}>
                    <Copy size={12} />
                  </button>
                )}
              </div>

              <div style={{ padding: 12, background: "var(--bg-card)", borderRadius: "var(--radius-sm)", border: "1px solid var(--border-color)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>DICOM TCP Port</div>
                  <div style={{ fontWeight: 700, fontSize: "0.95rem", color: "#f59e0b" }}>{config?.port ?? "Not available"}</div>
                </div>
                <button className="btn btn-secondary btn-sm" disabled={!config?.port} onClick={() => { if(config?.port) handleCopy(String(config.port), "Port"); }}>
                  <Copy size={12} />
                </button>
              </div>

              <div style={{ padding: 12, background: "var(--bg-card)", borderRadius: "var(--radius-sm)", border: "1px solid var(--border-color)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Service Class</div>
                  <div style={{ fontWeight: 700, fontSize: "0.9rem", color: "var(--text-primary)" }}>Storage C-STORE SCP</div>
                </div>
                {config?.relayRequired ? (
                  <span style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-muted)" }}>ON RELAY PC</span>
                ) : config?.listenerActive
                  ? <CheckCircle2 size={16} color="#10b981" />
                  : <span style={{ fontSize: "0.72rem", fontWeight: 700, color: "#f59e0b" }}>OFFLINE</span>}
              </div>
            </div>

            {config && !config.listenerActive && !config.relayRequired && (
              <div style={{ padding: 12, background: "rgba(245,158,11,0.08)", border: "1px solid rgba(245,158,11,0.25)", borderRadius: "var(--radius-md)", marginBottom: 16, fontSize: "0.8rem", color: "var(--text-primary)" }}>
                ⚠️ The Echo/Verify test below will fail until the DICOM listener service is running on the server — check with IT before configuring the scanner.
              </div>
            )}

            <div style={{ fontWeight: 700, fontSize: "0.9rem", marginBottom: 8, color: "var(--text-primary)" }}>
              Step-by-Step GE Voluson Machine Setup Steps:
            </div>
            <ol style={{ fontSize: "0.83rem", color: "var(--text-primary)", paddingLeft: 20, lineHeight: 1.6, margin: 0 }}>
              <li>Press the <b>Utility</b> button on your GE Voluson keyboard console.</li>
              <li>Navigate to <b>System Setup → Connectivity → DICOM Configuration</b>.</li>
              <li>Click <b>Add New Service</b> and select <b>DICOM Store</b>.</li>
              <li>
                Enter <b>Service Name</b>: <code>{config?.aeTitle || "Not available"}</code>, <b>AE Title</b>: <code>{config?.aeTitle || "Not available"}</code>,{" "}
                <b>IP Address</b>: <code>{config?.relayRequired ? "<relay PC's IP — see note above>" : (config?.ipAddress || "Not available")}</code>, and <b>Port</b>: <code>{config?.port ?? "Not available"}</code>.
              </li>
              <li>Press <b>Verify / Echo Test</b> to confirm successful network handshake.</li>
              <li>Save settings. Now pressing <b>End Exam</b> or <b>Save DICOM</b> on the scanner will auto-transmit DICOM scans to the EMR.</li>
            </ol>
          </div>
        )}

        {/* Footer */}
        <div style={{ padding: "16px 24px", borderTop: "1px solid var(--border-color)", background: "rgba(0,0,0,0.02)", display: "flex", justifyContent: "flex-end" }}>
          <button className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>

      </div>
    </div>

    {/* Assign-to-Patient Picker — for one or several live-feed scans the
        automatic hospital-number/accession lookup couldn't match. */}
    {assigningScanIds && (
      <div className="modal-backdrop" style={{ zIndex: 2147483000 }}>
        <div className="glass modal-content animate-fade-up" style={{ maxWidth: 520, padding: 24 }}>
          <div style={{ fontWeight: 700, fontSize: "1rem", marginBottom: 6, color: "var(--text-primary)" }}>
            {assigningScanIds.length > 1 ? `Assign ${assigningScanIds.length} Scans to Patient` : "Assign Scan to Patient"}
          </div>
          <div style={{ fontSize: "0.82rem", color: "var(--text-muted)", marginBottom: 16, display: "flex", flexDirection: "column", gap: 2, maxHeight: 90, overflowY: "auto" }}>
            {assigningScans.map((s: any) => <div key={s.id}>📁 {s.filename}</div>)}
          </div>

          <label className="form-label">Pending Radiology / Ultrasound Investigation</label>
          <SearchableSelect
            className="form-control"
            value={assignInvestigationId}
            onChange={(e) => setAssignInvestigationId(e.target.value)}
            style={{ marginBottom: 20 }}
          >
            <option value="">
              {loadingInvestigations ? "Loading..." : "-- Select patient / investigation --"}
            </option>
            {pendingInvestigations.map((inv: any) => (
              <option key={inv.id} value={inv.id}>
                {inv.encounter?.patient?.firstName} {inv.encounter?.patient?.lastName} ({inv.encounter?.patient?.hospitalNumber}) — {inv.service?.name}
              </option>
            ))}
          </SearchableSelect>
          {!loadingInvestigations && pendingInvestigations.length === 0 && (
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: -12, marginBottom: 20 }}>
              No pending radiology/ultrasound investigations found — the doctor needs to order the scan for this patient first.
            </div>
          )}

          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
            <button className="btn btn-secondary" onClick={() => setAssigningScanIds(null)} disabled={assigning}>Cancel</button>
            <button className="btn btn-primary" onClick={handleAssignScan} disabled={!assignInvestigationId || assigning}>
              {assigning ? "Assigning..." : assigningScanIds.length > 1 ? `Assign ${assigningScanIds.length}` : "Assign"}
            </button>
          </div>
        </div>
      </div>
    )}
    </>
  );
}
