/**
 * Search used by every search box in the app.
 *
 * The query is split into words, and a record matches when EVERY word appears in at
 * least one of its fields (case-insensitive). So "ada eze", "eze ada", "Ada  Eze " and
 * "ada HRM-001" all find Ada Eze — a whole multi-word phrase no longer has to appear
 * inside a single field. An empty query matches everything.
 *
 * The backend applies the same rule to server-side searches (lib/search.ts there).
 */
export function searchWords(query: string | null | undefined): string[] {
  return (query || "").toLowerCase().trim().split(/\s+/).filter(Boolean);
}

export function matchesSearch(query: string | null | undefined, ...fields: unknown[]): boolean {
  const words = searchWords(query);
  if (words.length === 0) return true;
  const values = fields
    .flat()
    .filter((v) => v !== null && v !== undefined && v !== "")
    .map((v) => String(v).toLowerCase());
  return words.every((w) => values.some((v) => v.includes(w)));
}
