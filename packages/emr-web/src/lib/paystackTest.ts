"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { CLOUD } from "@/lib/hospital";

// Whether Zakatech has switched Paystack TEST on for this hospital. Asked afresh each time a screen that
// needs it opens (review C9), so an owner switch shows without reloading. The server checks every route.
export async function paystackTestEnabled(): Promise<boolean> {
  if (!CLOUD) return false;
  return api.get("/payments/paystack-test").then(r => r.data?.enabled === true).catch(() => false);
}
export function usePaystackTest(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => { let live = true; paystackTestEnabled().then(v => { if (live) setEnabled(v); }); return () => { live = false; }; }, []);
  return enabled;
}
