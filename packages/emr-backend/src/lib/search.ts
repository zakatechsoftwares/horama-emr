/**
 * Multi-word search for Prisma queries, the same rule the web app uses
 * (emr-web/src/lib/search.ts): the search text is split into words and EVERY word must
 * match at least one of the searched fields. So "Ada Eze", "Eze Ada" and "Ada HRM-001"
 * all find the patient — before, the whole phrase had to appear inside one field
 * (e.g. firstName), so any search containing a space found nothing.
 *
 * Usage:
 *   const s = searchWhere(q, (w) => [
 *     { firstName: { contains: w, mode: "insensitive" } },
 *     { lastName: { contains: w, mode: "insensitive" } },
 *   ]);
 *   where: { ...otherFilters, ...s }
 * Returns {} for an empty search, so it can always be spread.
 */
export function searchWords(q: unknown): string[] {
  if (typeof q !== "string") return [];
  // Capped so a pasted paragraph can't build an enormous query.
  return q.trim().split(/\s+/).filter(Boolean).slice(0, 8);
}

export function searchWhere<T>(q: unknown, fieldsFor: (word: string) => T[]): { AND?: { OR: T[] }[] } {
  const words = searchWords(q);
  if (words.length === 0) return {};
  return { AND: words.map((w) => ({ OR: fieldsFor(w) })) };
}
