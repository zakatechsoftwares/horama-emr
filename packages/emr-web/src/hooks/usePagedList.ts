"use client";
/**
 * A server-paged list (endpoints that answer ?page=&limit= with { data, total }):
 * loads 50 at a time, "Load more" appends the next page, and the search text is
 * sent to the server (debounced) so older records can still be found.
 */
import { useEffect, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

interface Page<T> { data: T[]; total: number; page: number; limit: number; totalPages: number }

export function usePagedList<T>(opts: {
  key: unknown[];
  /** Endpoint with its own query string, e.g. "/investigations?status=COMPLETED". */
  url: string;
  search?: string;
  enabled?: boolean;
  refetchInterval?: number;
  pageSize?: number;
}) {
  const [q, setQ] = useState(opts.search?.trim() || "");
  useEffect(() => {
    const t = setTimeout(() => setQ(opts.search?.trim() || ""), 400);
    return () => clearTimeout(t);
  }, [opts.search]);
  const size = opts.pageSize ?? 50;
  const sep = opts.url.includes("?") ? "&" : "?";
  const query = useInfiniteQuery<Page<T>>({
    queryKey: [...opts.key, "paged", q],
    queryFn: ({ pageParam }) =>
      api.get(`${opts.url}${sep}page=${pageParam}&limit=${size}${q ? `&q=${encodeURIComponent(q)}` : ""}`).then((r) => r.data),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    enabled: opts.enabled ?? true,
    refetchInterval: opts.refetchInterval,
  });
  const items = (query.data?.pages ?? []).flatMap((p) => p.data);
  return {
    items,
    total: query.data?.pages?.[0]?.total ?? 0,
    hasMore: !!query.hasNextPage,
    loadMore: () => query.fetchNextPage(),
    loadingMore: query.isFetchingNextPage,
    isLoading: query.isLoading,
    refetch: query.refetch,
  };
}

/** "Load more" row under a paged list. */
export function loadMoreLabel(shown: number, total: number) {
  return `Showing ${shown} of ${total} — load more`;
}
