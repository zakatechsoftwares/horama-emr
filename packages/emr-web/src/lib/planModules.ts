// Zakatech EMR Cloud: menu items for modules outside the hospital's plan are hidden (the API also refuses
// changes to them; see packages/emr-backend/src/lib/planModules.ts). Enterprise shows everything.
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { CLOUD } from "@/lib/hospital";

export type PlanInfo = { code: string | null; name: string; tier: 1 | 2 | 3 };
const STANDARD = /^\/(?:nurse\/(?:labour|ward|admissions|blood-transfusion|scbu|discharge-summaries)|doctor\/(?:labour|inpatients|blood-transfusion|scbu|discharge-summaries)|labour(?:\/|$)|laboratory\/blood-bank|(?:cashier|accountant)\/inpatients|reception\/(?:hmo|corporate|discharge-summaries)|admin\/(?:hmo|corporate|wards|handovers)|(?:accountant|proprietor)\/expenses|staff\/handovers|(?:nurse|doctor)\/ent)(?:\/|$)/;
const PREMIUM = /^\/(?:(?:accountant|proprietor)\/payroll|(?:nurse|doctor)\/theater|admin\/theater-rooms|theater|staff\/roster|(?:nurse|doctor)\/fertility)(?:\/|$)/;

/** The lowest plan tier whose menu shows this link (1 = every plan). */
export function menuTier(href: string): 1 | 2 | 3 {
  return PREMIUM.test(href) ? 3 : STANDARD.test(href) ? 2 : 1;
}

/** The signed-in hospital's plan. While loading (and on Enterprise) every module shows. */
export function usePlan(): PlanInfo {
  const { data } = useQuery<PlanInfo>({
    queryKey: ["cloud-modules"],
    queryFn: async () => (await api.get("/cloud/modules")).data,
    enabled: CLOUD,
    staleTime: 60_000,
  });
  return CLOUD && data ? data : { code: null, name: "Premium", tier: 3 };
}
