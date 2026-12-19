import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { buildApiQueryString, facetParam, fetchAllPages, type ListQueryState } from "@/api/list-query";
import type { HubTarget, HubTargetKindInfo, Paginated } from "@/api/types";
import type { ProbeHubTargetInput } from "@componode/core";

// Spec 107 / ADR-139 — kind-generic hooks over the canonical `/hub-targets`
// API. They replace the per-kind docker-targets / openshift-targets hooks.

export type { HubTarget, HubTargetKindInfo, ProbeHubTargetInput };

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
  kind?: string;
}

export function hubTargetsListParams(state: ListQueryState): HubTargetsListFilters {
  return {
    page: state.page,
    pageSize: state.pageSize,
    sort: (state.sort as HubTargetsSortKey | null) ?? "name",
    order: state.order,
    search: state.search !== "" ? state.search : undefined,
    kind: facetParam(state, "kind") ?? undefined,
  };
}

export function useHubTargets(filters: HubTargetsListFilters = {}) {
  return useQuery({
    queryKey: ["hub-targets", "list", filters],
    queryFn: () => api<Paginated<HubTarget>>(`/hub-targets${buildApiQueryString(filters)}`),
    placeholderData: (prev) => prev,
  });
}

/** Every target (optionally of one kind), for pickers that need the full set (importer config form). */
export function useAllHubTargets(filters: HubTargetsListFilters = {}, enabled = true) {
  return useQuery({
    queryKey: ["hub-targets", "all", filters],
    enabled,
    queryFn: () =>
      fetchAllPages((page) =>
        api<Paginated<HubTarget>>(`/hub-targets${buildApiQueryString({ ...filters, page, pageSize: 100 })}`),
      ),
  });
}

/** Registered kinds with labels, capabilities and profile JSON Schema. */
export function useHubTargetKinds() {
  return useQuery({
    queryKey: ["hub-targets", "kinds"],
    queryFn: async () => (await api<{ kinds: HubTargetKindInfo[] }>("/hub-targets/kinds")).kinds,
    staleTime: 5 * 60_000,
  });
}

export function useHubTarget(id: string | undefined) {
  return useQuery({
    queryKey: ["hub-targets", id],
    queryFn: () => api<{ target: HubTarget; usage: { configCount: number } }>(`/hub-targets/${id}`),
    enabled: Boolean(id),
  });
}

const invalidate = (qc: ReturnType<typeof useQueryClient>) => qc.invalidateQueries({ queryKey: ["hub-targets"] });

export function useCreateHubTarget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { kind: string; targetId: string; label: string; description?: string; profile: Record<string, unknown> }) =>
      api<{ target: HubTarget }>("/hub-targets", { method: "POST", body: JSON.stringify(v) }),
    onSuccess: () => invalidate(qc),
  });
}

export function useUpdateHubTarget(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { label?: string; description?: string | null }) =>
      api<{ target: HubTarget }>(`/hub-targets/${id}`, { method: "PATCH", body: JSON.stringify(v) }),
    onSuccess: () => invalidate(qc),
  });
}

export function useSetHubTargetEnabled(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (enabled: boolean) =>
      api<{ target: HubTarget }>(`/hub-targets/${id}/${enabled ? "enable" : "disable"}`, { method: "POST" }),
    onSuccess: () => invalidate(qc),
  });
}

export function useDeleteHubTarget(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<undefined>(`/hub-targets/${id}`, { method: "DELETE" }),
    onSuccess: () => invalidate(qc),
  });
}

export function useTestHubTarget(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (configId?: string) =>
      api<{ ok: boolean; error?: string; message?: string }>(`/hub-targets/${id}/test`, {
        method: "POST",
        body: JSON.stringify(configId ? { configId } : {}),
      }),
    onSuccess: () => invalidate(qc),
  });
}

/** Stateless pre-save probe for kinds with the `probe` capability. */
export function useProbeHubTarget() {
  return useMutation({
    mutationFn: (v: ProbeHubTargetInput) =>
      api<{ ok: boolean; error?: string }>("/hub-targets/probe", { method: "POST", body: JSON.stringify(v) }),
  });
}
