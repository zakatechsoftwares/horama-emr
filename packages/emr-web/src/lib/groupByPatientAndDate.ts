/**
 * Groups lab investigations by patient and the calendar day they were ordered
 * (createdAt, in the browser's local time), newest order date first — the layout
 * every laboratory table uses (Test Queue, Results Archive, dashboard).
 *
 * Within a group, tests are newest-ordered first too. A patient with orders on two
 * different days gets two groups, one per day.
 */
export interface PatientDateGroup<T> {
  key: string;
  patientId: string;
  /** yyyy-mm-dd of the order date, local time */
  orderDay: string;
  /** Latest order time in the group — what groups are sorted by. */
  latestOrderedAt: string;
  items: T[];
}

export const localDayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function groupByPatientAndDate<T extends { createdAt: string }>(
  items: T[],
  getPatientId: (item: T) => string
): PatientDateGroup<T>[] {
  const groups = new Map<string, PatientDateGroup<T>>();
  for (const item of items) {
    const patientId = getPatientId(item);
    const orderDay = localDayKey(item.createdAt);
    const key = `${patientId}|${orderDay}`;
    let g = groups.get(key);
    if (!g) {
      g = { key, patientId, orderDay, latestOrderedAt: item.createdAt, items: [] };
      groups.set(key, g);
    }
    if (new Date(item.createdAt) > new Date(g.latestOrderedAt)) g.latestOrderedAt = item.createdAt;
    g.items.push(item);
  }
  const byNewest = (a: string, b: string) => new Date(b).getTime() - new Date(a).getTime();
  const result = Array.from(groups.values());
  result.forEach((g) => g.items.sort((a, b) => byNewest(a.createdAt, b.createdAt)));
  return result.sort((a, b) => byNewest(a.latestOrderedAt, b.latestOrderedAt));
}
