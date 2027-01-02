import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { buildApiQueryString, facetParam, type ListQueryState } from "@/api/list-query";
import type { AttentionList, DashboardGaps, DashboardSummary } from "@/api/types";

export function useDashboardSummary() {
  return useQuery({
    queryKey: ["dashboard", "summary"],
    queryFn: () => api<DashboardSummary>("/dashboard/summary"),
    staleTime: 30_000,
  });
}

export function useDashboardGaps() {
  return useQuery({
    queryKey: ["dashboard", "gaps"],
    queryFn: () => api<DashboardGaps>("/dashboard/gaps"),
    staleTime: 30_000,
  });
}

/** Sort whitelist of `GET /dashboard/attention` (spec 119). */
export const ATTENTION_SORT_KEYS = ["severity", "latest", "name"] as const;
export type AttentionSortKey = (typeof ATTENTION_SORT_KEYS)[number];
export type AttentionFilterKey = "kind";

export interface AttentionListFilters {
  page?: number;
  pageSize?: number;
  sort?: AttentionSortKey;
  order?: "asc" | "desc";
  search?: string;
  /** CSV of attention kinds. */
  kind?: string;
}

/** Adapts `/attention` URL state to API params; API defaults are left out. */
export function attentionListParams(state: ListQueryState): AttentionListFilters {
  return {
    page: state.page > 1 ? state.page : undefined,
    pageSize: state.pageSize !== 25 ? state.pageSize : undefined,
    sort: state.sort && state.sort !== "severity" ? (state.sort as AttentionSortKey) : undefined,
    order: state.order !== "asc" ? state.order : undefined,
    search: state.search !== "" ? state.search : undefined,
    kind: facetParam(state, "kind"),
  };
}

export function useAttention(filters: AttentionListFilters = {}) {
  return useQuery({
    queryKey: ["dashboard", "attention", filters],
    queryFn: () => api<AttentionList>(`/dashboard/attention${buildApiQueryString(filters)}`),
    // Keep the current page visible while the next one loads.
    placeholderData: (prev) => prev,
    staleTime: 30_000,
  });
}
