"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export interface PatientDebt {
  amount: number;
  invoiceCount: number;
  since: string;
}

// Every staff screen that shows a patient shares this one cached lookup, so a debtor
// is flagged consistently everywhere without each page fetching its own copy.
export function useDebtors() {
  const { data } = useQuery<Record<string, PatientDebt>>({
    queryKey: ["patient-debtors"],
    queryFn: () => api.get("/patients/debtors").then((r) => r.data),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const debtors = data ?? {};
  return { debtors, getDebt: (patientId?: string | null): PatientDebt | undefined => (patientId ? debtors[patientId] : undefined) };
}
