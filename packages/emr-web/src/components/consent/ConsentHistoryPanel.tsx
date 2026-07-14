"use client";
import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { consentApi, ProcedureConsent } from "@/lib/api/consents";
import ConsentFormModal from "./ConsentFormModal";
import { useRouter } from "next/navigation";

interface Props {
  patientId: string;
  patientName: string;
  admissionId?: string;
  encounterId?: string;
  canCreate?: boolean;
}

const captureBadge: Record<string, { label: string; color: string }> = {
  DIGITAL_SIGNATURE: { label: "✍️ Digital Signature", color: "#2563eb" },
  BIOMETRIC_THUMB: { label: "👍 Biometric Thumb", color: "#7c3aed" },
  UNSIGNED: { label: "📄 Physical", color: "#78716c" },
};

export default function ConsentHistoryPanel({
  patientId,
  patientName,
  admissionId,
  encounterId,
  canCreate = true,
}: Props) {
  const router = useRouter();
  const [showModal, setShowModal] = useState(false);

  const queryKey = admissionId
    ? ["consents-admission", admissionId]
    : ["consents", patientId];

  const { data: consents = [], isLoading } = useQuery<ProcedureConsent[]>({
    queryKey,
    queryFn: () =>
      admissionId
        ? consentApi.getForAdmission(admissionId)
        : consentApi.getForPatient(patientId),
  });

  return (
    <div>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
        <h3 style={{ margin: 0, fontSize: "1rem", fontWeight: 700, color: "var(--text-primary)" }}>
          📋 Procedure Consents
        </h3>
        {canCreate && (
          <button
            className="btn btn-primary"
            style={{ fontSize: "0.82rem", padding: "6px 14px" }}
            onClick={() => setShowModal(true)}
          >
            + New Consent
          </button>
        )}
      </div>

      {/* List */}
      {isLoading ? (
        <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>Loading...</div>
      ) : consents.length === 0 ? (
        <div
          style={{
            padding: "20px",
            border: "1px dashed var(--border-color)",
            borderRadius: 8,
            textAlign: "center",
            color: "var(--text-muted)",
            fontSize: "0.85rem",
          }}
        >
          No consents recorded yet.{" "}
          {canCreate && (
            <button
              onClick={() => setShowModal(true)}
              style={{ background: "none", border: "none", color: "var(--teal-400)", cursor: "pointer", fontWeight: 600 }}
            >
              Add first consent →
            </button>
          )}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {consents.map((c) => {
            const badge = captureBadge[c.captureMethod] || captureBadge.UNSIGNED;
            return (
              <div
                key={c.id}
                onClick={() => router.push(`/consent/print/${c.id}`)}
                style={{
                  padding: "12px 16px",
                  borderRadius: 8,
                  border: "1px solid var(--border-color)",
                  background: "var(--bg-card)",
                  cursor: "pointer",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  transition: "background 0.15s",
                }}
                onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(255,255,255,0.04)")}
                onMouseLeave={(e) => (e.currentTarget.style.background = "var(--bg-card)")}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>{c.procedureName}</div>
                  <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: 2 }}>
                    {new Date(c.createdAt).toLocaleDateString("en-GB", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}{" "}
                    &mdash; {c.patientName}
                    {c.relationship && c.relationship !== "Self" ? ` (${c.relationship})` : ""}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <span
                    style={{
                      fontSize: "0.72rem",
                      padding: "3px 8px",
                      borderRadius: 20,
                      border: `1px solid ${badge.color}`,
                      color: badge.color,
                      whiteSpace: "nowrap",
                    }}
                  >
                    {badge.label}
                  </span>
                  <span
                    style={{
                      fontSize: "0.72rem",
                      padding: "3px 10px",
                      borderRadius: 20,
                      background: c.consentGiven ? "#dcfce7" : "#fef3c7",
                      color: c.consentGiven ? "#16a34a" : "#92400e",
                      fontWeight: 600,
                    }}
                  >
                    {c.consentGiven ? "✅ Given" : "⚠️ Pending"}
                  </span>
                  <span style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>🖨️</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal */}
      {showModal && (
        <ConsentFormModal
          patientId={patientId}
          patientName={patientName}
          admissionId={admissionId}
          encounterId={encounterId}
          onClose={() => setShowModal(false)}
        />
      )}
    </div>
  );
}
