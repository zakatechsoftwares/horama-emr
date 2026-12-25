"use client";

import { useEffect, useState } from "react";
import { CLOUD } from "@/lib/hospital";
import { api } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import { onHospitalAccess, readHospitalAccess, type HospitalAccess } from "@/lib/hospitalAccess";

type Payment = { url: string | null; kind?: "SETUP" | "MONTHLY"; amountKobo?: string; reactivation?: boolean; reviewRequired?: boolean };
const naira = (kobo: string) => "₦" + Math.floor(Number(kobo) / 100).toLocaleString("en-NG");

// Zakatech EMR Cloud: a quiet banner instead of a pop-up — red when the hospital is read-only,
// amber when a trial, plan or grace period is about to end. Administrators get a button to pay
// what is owed; the plan switches on as soon as Monnify confirms the payment.
export function HospitalAccessBanner() {
  const [access, setAccess] = useState<HospitalAccess>({ mode: "full", notice: "" });
  const [payment, setPayment] = useState<Payment>({ url: null });
  const role = useAuthStore((s) => s.user?.role);
  const canPay = role === "ADMIN" || role === "PROPRIETOR";
  useEffect(() => {
    if (!CLOUD) return;
    setAccess(readHospitalAccess());
    return onHospitalAccess(() => setAccess(readHospitalAccess()));
  }, []);
  const shown = CLOUD && (access.mode !== "full" || !!access.notice);
  useEffect(() => {
    if (!shown || !canPay) return;
    let live = true;
    api.get<Payment>("/cloud/hospital/payment")
      .then((r) => { if (live) setPayment(r.data || { url: null }); })
      .catch(() => { if (live) setPayment({ url: null }); });
    return () => { live = false; };
  }, [shown, canPay, access.mode, access.notice]);
  if (!shown) return null;
  const readOnly = access.mode === "read-only";
  return (
    <div role="status" style={{
      padding: "10px 16px", fontSize: "0.88rem", lineHeight: 1.45,
      display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap",
      background: readOnly ? "rgba(220, 38, 38, 0.14)" : "rgba(245, 158, 11, 0.14)",
      borderBottom: `1px solid ${readOnly ? "rgba(220, 38, 38, 0.45)" : "rgba(245, 158, 11, 0.45)"}`,
      color: "var(--text-primary)",
    }}>
      <span style={{ flex: "1 1 320px" }}>
        <strong>{readOnly ? "Read-only: " : "Renewal due: "}</strong>
        {access.notice}
      </span>
      {canPay && payment.url && payment.amountKobo && (
        <a href={payment.url} className="btn btn-primary btn-sm" style={{ whiteSpace: "nowrap" }}>
          {payment.reviewRequired ? "Review payment" : payment.reactivation ? "Reactivate subscription" : payment.kind === "SETUP" ? "Pay setup fee" : "Pay now"} · {naira(payment.amountKobo)}
        </a>
      )}
    </div>
  );
}
