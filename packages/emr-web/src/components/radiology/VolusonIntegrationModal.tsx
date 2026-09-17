"use client";

import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { X, Wifi, Radio, Cpu, RefreshCw, Upload, CheckCircle2, Copy, FileCode, HardDrive } from "lucide-react";
import toast from "react-hot-toast";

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
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <div style={{ fontSize: "0.85rem", color: "var(--text-muted)" }}>
                {config?.listenerActive
                  ? <>Auto-polling GE Voluson DICOM C-STORE network receiver on port <b>11112</b>...</>
                  : "Network DICOM receiver offline."}
              </div>
              <button className="btn btn-secondary btn-sm" onClick={() => refetchScans()} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <RefreshCw size={14} /> Refresh Feeds
              </button>
            </div>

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
                      <div style={{ width: 50, height: 50, borderRadius: 8, background: "#0f172a", display: "flex", alignItems: "center", justifyContent: "center", color: "#38bdf8", fontWeight: 700, fontSize: "0.75rem" }}>
                        US .DCM
                      </div>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: "0.88rem", color: "var(--text-primary)" }}>
                          📁 {scan.filename}
                        </div>
                        <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: 2 }}>
                          Patient ID: <b>{scan.patientHospitalNumber || "Unassigned"}</b> • Received: {new Date(scan.receivedAt).toLocaleTimeString()}
                        </div>
                        {scan.biometrics && Object.keys(scan.biometrics).length > 0 && (
                          <div style={{ fontSize: "0.72rem", color: "#10b981", marginTop: 4, fontWeight: 600 }}>
                            Biometrics Extracted: {Object.entries(scan.biometrics).map(([k, v]) => `${k.toUpperCase()}: ${v}`).join(" • ")}
                          </div>
                        )}
                      </div>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      {scan.matchedInvestigationId && (
                        <span className="badge badge-teal" style={{ fontSize: "0.7rem" }}>
                          ✓ Auto-Matched to Patient
                        </span>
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
                  <div style={{ fontWeight: 700, fontSize: "0.95rem", color: "#38bdf8" }}>{config?.aeTitle || "HORAMA_EMR"}</div>
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => handleCopy(config?.aeTitle || "HORAMA_EMR", "AE Title")}>
                  <Copy size={12} />
                </button>
              </div>

              <div style={{ padding: 12, background: "var(--bg-card)", borderRadius: "var(--radius-sm)", border: "1px solid var(--border-color)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{config?.relayRequired ? "IP Address" : "EMR Server IP Address"}</div>
                  {config?.relayRequired ? (
                    <div style={{ fontWeight: 600, fontSize: "0.82rem", color: "var(--text-muted)", fontStyle: "italic" }}>Use the relay PC&apos;s own IP (see note above)</div>
                  ) : (
                    <div style={{ fontWeight: 700, fontSize: "0.95rem", color: "#10b981" }}>{config?.ipAddress || "192.168.1.100"}</div>
                  )}
                </div>
                {!config?.relayRequired && (
                  <button className="btn btn-secondary btn-sm" onClick={() => handleCopy(config?.ipAddress || "192.168.1.100", "IP Address")}>
                    <Copy size={12} />
                  </button>
                )}
              </div>

              <div style={{ padding: 12, background: "var(--bg-card)", borderRadius: "var(--radius-sm)", border: "1px solid var(--border-color)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>DICOM TCP Port</div>
                  <div style={{ fontWeight: 700, fontSize: "0.95rem", color: "#f59e0b" }}>{config?.port || 11112}</div>
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => handleCopy(String(config?.port || 11112), "Port")}>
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
                Enter <b>Service Name</b>: <code>HORAMA_EMR</code>, <b>AE Title</b>: <code>HORAMA_EMR</code>,{" "}
                <b>IP Address</b>: <code>{config?.relayRequired ? "<relay PC's IP — see note above>" : (config?.ipAddress || "192.168.1.100")}</code>, and <b>Port</b>: <code>11112</code>.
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
  );
}
