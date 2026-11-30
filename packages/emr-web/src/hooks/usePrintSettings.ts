"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

/**
 * Loads the hospital/laboratory settings (name, address, licence number...) that
 * printed reports show in their header, as soon as a page that can print opens —
 * the report itself is only rendered at print time, too late to fetch them first.
 * Shares the ["app-settings"] cache with ReportHeader. `ready` tells a print flow
 * the header will have the real values.
 */
export function usePrintSettings() {
  const { data, isFetched } = useQuery({
    queryKey: ["app-settings"],
    queryFn: () => api.get("/settings").then((res) => res.data),
  });
  return { settings: data, ready: isFetched };
}
