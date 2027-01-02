"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { CLOUD } from "@/lib/hospital";

// What Zakatech has switched on for this hospital. Asked afresh each time a screen that needs it opens
// (review C9), so an owner switch shows without reloading. The server checks every route again.
//   checkout:       the cashier can take Paystack TEST payments (both server switches on, review C3)
//   reconciliation: the hospital is in Paystack TEST; Settings and reconciliation stay available
export type PaystackTestAccess = { checkout: boolean; reconciliation: boolean };
const off: PaystackTestAccess = { checkout: false, reconciliation: false };
export async function paystackTestAccess(): Promise<PaystackTestAccess> {
  if (!CLOUD) return off;
  return api.get("/payments/paystack-test")
    .then(r => ({ checkout: r.data?.enabled === true, reconciliation: r.data?.reconciliation === true || r.data?.enabled === true }))
    .catch(() => off);
}
export function usePaystackTestAccess(): PaystackTestAccess {
  const [access, setAccess] = useState(off);
  useEffect(() => { let live = true; paystackTestAccess().then(v => { if (live) setAccess(v); }); return () => { live = false; }; }, []);
  return access;
}
/** Checkout only (cashier). */
export function usePaystackTest(): boolean { return usePaystackTestAccess().checkout; }
