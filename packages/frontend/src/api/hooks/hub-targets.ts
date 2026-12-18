import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/client";
import { buildApiQueryString, facetParam, type ListQueryState } from "@/api/list-query";
import type { DockerTarget, OpenshiftTarget, Paginated } from "@/api/types";

// Spec 104 FR-006 — read-only combined list over `GET /hub-targets`.

export type HubTarget = DockerTarget | OpenshiftTarget;

export const HUB_TARGETS_SORT_KEYS = ["name", "targetId", "enabled", "createdAt", "kind"] as const;
export type HubTargetsSortKey = (typeof HUB_TARGETS_SORT_KEYS)[number];
export const HUB_TARGETS_FILTER_KEYS = ["kind"] as const;
export type HubTargetsFilterKey = (typeof HUB_TARGETS_FILTER_KEYS)[number];

export interface HubTargetsListFilters {
  page?: number;
  pageSize?: number;
  sort?: HubTargetsSortKey;
  order?: "asc" | "desc";
  search?: string;
  kind?: "DOCKER" | "OPENSHIFT";
}

export function hubTargetsListParams(state: ListQueryState): HubTargetsListFilters {
  return {
    page: state.page,
    pageSize: state.pageSize,
    sort: (state.sort as HubTargetsSortKey | null) ?? "name",
    order: state.order,
    search: state.search !== "" ? state.search : undefined,
    kind: facetParam(state, "kind") as HubTargetsListFilters["kind"],
  };
}

export function useHubTargets(filters: HubTargetsListFilters = {}) {
  return useQuery({
    queryKey: ["hub-targets", "list", filters],
    queryFn: () => api<Paginated<HubTarget>>(`/hub-targets${buildApiQueryString(filters)}`),
    placeholderData: (prev) => prev,
  });
}
