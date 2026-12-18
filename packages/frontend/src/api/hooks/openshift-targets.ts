import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import { buildApiQueryString, fetchAllPages, type ListQueryState } from "@/api/list-query";
import type { OpenshiftTarget, Paginated } from "@/api/types";

// Spec 104 / ADR-122 Amendment 2 — mirrors hooks/docker-targets.ts.

export const OPENSHIFT_TARGETS_SORT_KEYS = ["name", "targetId", "enabled", "createdAt"] as const;
export type OpenshiftTargetsSortKey = (typeof OPENSHIFT_TARGETS_SORT_KEYS)[number];

export interface OpenshiftTargetsListFilters {
  page?: number;
  pageSize?: number;
  sort?: OpenshiftTargetsSortKey;
  order?: "asc" | "desc";
  search?: string;
}

export function openshiftTargetsListParams(state: ListQueryState): OpenshiftTargetsListFilters {
  return {
    page: state.page,
    pageSize: state.pageSize,
    sort: (state.sort as OpenshiftTargetsSortKey | null) ?? "name",
    order: state.order,
    search: state.search !== "" ? state.search : undefined,
  };
}

export function useOpenshiftTargets(filters: OpenshiftTargetsListFilters = {}) {
  return useQuery({
    queryKey: ["openshift-targets", "list", filters],
    queryFn: () => api<Paginated<OpenshiftTarget>>(`/openshift-targets${buildApiQueryString(filters)}`),
    placeholderData: (prev) => prev,
  });
}

/** Every target, for pickers that need the full set (importer config form). */
export function useAllOpenshiftTargets(filters: OpenshiftTargetsListFilters = {}, enabled = true) {
  return useQuery({
    queryKey: ["openshift-targets", "all", filters],
    enabled,
    queryFn: () =>
      fetchAllPages((page) =>
        api<Paginated<OpenshiftTarget>>(`/openshift-targets${buildApiQueryString({ ...filters, page, pageSize: 100 })}`),
      ),
  });
}

export function useOpenshiftTarget(id: string | undefined) {
  return useQuery({
    queryKey: ["openshift-targets", id],
    queryFn: () => api<{ target: OpenshiftTarget; usage: { configCount: number } }>(`/openshift-targets/${id}`),
    enabled: Boolean(id),
  });
}

const invalidate = (qc: ReturnType<typeof useQueryClient>) => qc.invalidateQueries({ queryKey: ["openshift-targets"] });

export function useCreateOpenshiftTarget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { targetId: string; label: string; description?: string; profile: { endpoint: string } }) =>
      api<{ target: OpenshiftTarget }>("/openshift-targets", { method: "POST", body: JSON.stringify(v) }),
    onSuccess: () => invalidate(qc),
  });
}

export function useUpdateOpenshiftTarget(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { label?: string; description?: string | null }) =>
      api<{ target: OpenshiftTarget }>(`/openshift-targets/${id}`, { method: "PATCH", body: JSON.stringify(v) }),
    onSuccess: () => invalidate(qc),
  });
}

export function useSetOpenshiftTargetEnabled(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (enabled: boolean) =>
      api<{ target: OpenshiftTarget }>(`/openshift-targets/${id}/${enabled ? "enable" : "disable"}`, { method: "POST" }),
    onSuccess: () => invalidate(qc),
  });
}

export function useDeleteOpenshiftTarget(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<undefined>(`/openshift-targets/${id}`, { method: "DELETE" }),
    onSuccess: () => invalidate(qc),
  });
}

export function useTestOpenshiftTarget(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (configId: string) =>
      api<{ ok: boolean; error?: string; message?: string }>(`/openshift-targets/${id}/test`, { method: "POST", body: JSON.stringify({ configId }) }),
    onSuccess: () => invalidate(qc),
  });
}
