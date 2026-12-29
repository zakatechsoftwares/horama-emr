"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { CLOUD } from "@/lib/hospital";

// Whether this Cloud hospital has Paystack TEST payments switched on by Zakatech.
// The server enforces it on every payment route; this only decides what to show.
let cached: Promise<boolean> | null = null;
export function paystackTestEnabled(): Promise<boolean> {
  if (!CLOUD) return Promise.resolve(false);
  cached ??= api.get("/payments/paystack-test")
    .then(r => r.data?.enabled === true).catch(() => { cached = null; return false; });
  return cached;
}
export function usePaystackTest(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => { let live = true; paystackTestEnabled().then(v => { if (live) setEnabled(v); }); return () => { live = false; }; }, []);
  return enabled;
}
