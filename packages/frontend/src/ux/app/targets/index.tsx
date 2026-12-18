import { Link } from "react-router-dom";
import { SearchXIcon } from "lucide-react";
import {
  HUB_TARGETS_SORT_KEYS,
  hubTargetsListParams,
  useHubTargets,
  type HubTarget,
  type HubTargetsFilterKey,
  type HubTargetsSortKey,
} from "@/api/hooks/hub-targets";
import { PageContainer, PageHeader } from "@/ux/components/patterns/page-header";
import { ListPagination } from "@/ux/components/patterns/list-pagination";
import { ListToolbar } from "@/ux/components/patterns/list-toolbar";
import { SortableTableHead } from "@/ux/components/patterns/sortable-header";
import { StatusBadge } from "@/ux/components/patterns/status-badge";
import { ErrorState, TableSkeleton } from "@/ux/components/patterns/states";
import { Button } from "@/ux/components/ui/button";
import { Card } from "@/ux/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/ux/components/ui/table";
import { TargetKindSwitch } from "@/ux/components/admin/target-kind-switch";
import { useClampPage } from "@/ux/hooks/use-clamp-page";
import { useListState, type ListFilterConfig } from "@/ux/hooks/use-list-state";
import { useListSearch } from "@/ux/hooks/use-list-search";
import { errorMessage } from "@/ux/lib/api-state";
import { ux } from "@/ux/lib/paths";

const FILTERS: { [K in HubTargetsFilterKey]: ListFilterConfig } = {
  kind: { default: "all", values: ["all", "DOCKER", "OPENSHIFT"] },
};

const KIND_LABEL = { DOCKER: "Docker", OPENSHIFT: "OpenShift" } as const;

/** Per-kind detail path and the route summary shown in the combined list. */
function targetPresentation(t: HubTarget) {
  if (t.kind === "OPENSHIFT") {
    return { kind: "OPENSHIFT" as const, href: ux(`/openshift-targets/${t.id}`), route: t.profile.endpoint };
  }
  return { kind: "DOCKER" as const, href: ux(`/docker-targets/${t.id}`), route: String(t.profile.transport ?? "—") };
}

/** Spec 104 FR-006: every Hub-managed target in one filterable, sortable list. */
export function UxTargetsPage() {
  const list = useListState<HubTargetsSortKey, HubTargetsFilterKey>({
    sortKeys: HUB_TARGETS_SORT_KEYS,
    filters: FILTERS,
    defaultSort: "name",
    defaultOrder: "asc",
  });
  const [query, setQuery] = useListSearch(list);
  const targets = useHubTargets(hubTargetsListParams(list));
  useClampPage(list, targets.data?.pagination);

  const rows = targets.data?.data ?? [];
  const pagination = targets.data?.pagination;
  const sortProps = {
    sort: list.sort,
    order: list.order,
    onSortChange: (sort: string | null, order: "asc" | "desc") =>
      list.setSort((sort as HubTargetsSortKey | null) ?? null, order),
  };
  const filtered = Boolean(query) || list.filters.kind !== "all";

  return (
    <PageContainer>
      <PageHeader
        title="Targets"
        description="Hub-managed connection targets for Docker and OpenShift imports. Targets hold no secret values — credentials stay in the credential store."
        actions={
          <>
            <Button variant="outline" asChild><Link to={ux("/docker-targets/new")}>New Docker target</Link></Button>
            <Button asChild><Link to={ux("/openshift-targets/new")}>New OpenShift target</Link></Button>
          </>
        }
      />
      <TargetKindSwitch active="all" />
      <ListToolbar
        query={query}
        onQueryChange={setQuery}
        placeholder="Search label or target ID"
        resultCount={rows.length}
        total={pagination?.total ?? 0}
        filters={[
          {
            id: "kind",
            label: "Kind",
            value: list.filters.kind,
            onChange: (v) => list.setFilter("kind", v),
            options: [
              { value: "DOCKER", label: "Docker" },
              { value: "OPENSHIFT", label: "OpenShift" },
            ],
          },
        ]}
      />
      {targets.isPending ? (
        <Card className="py-0"><TableSkeleton rows={5} columns={6} /></Card>
      ) : targets.error ? (
        <ErrorState description={errorMessage(targets.error)} onRetry={() => void targets.refetch()} />
      ) : rows.length === 0 ? (
        <Card className="py-0">
          <Table>
            <TableBody>
              <TableRow>
                <TableCell colSpan={6} className="py-10">
                  <p className="flex flex-col items-center gap-1 text-center text-sm text-muted-foreground">
                    <SearchXIcon className="size-5" aria-hidden="true" />
                    {filtered || list.page > 1
                      ? "No targets match. Try a different search or clear the filters."
                      : "No targets yet. Create a Docker or OpenShift target to import through a Hub-managed route."}
                  </p>
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </Card>
      ) : (
        <Card className="overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <SortableTableHead sortKey="name" {...sortProps} className="pl-4">Label</SortableTableHead>
                <SortableTableHead sortKey="kind" {...sortProps}>Kind</SortableTableHead>
                <SortableTableHead sortKey="targetId" {...sortProps}>Target ID</SortableTableHead>
                <TableHead>Route</TableHead>
                <SortableTableHead sortKey="enabled" {...sortProps}>Status</SortableTableHead>
                <TableHead className="pr-4" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((t) => {
                const p = targetPresentation(t);
                return (
                  <TableRow key={t.id}>
                    <TableCell className="max-w-64 pl-4 font-medium">
                      <Link to={p.href} className="block truncate hover:underline">{t.label}</Link>
                    </TableCell>
                    <TableCell><StatusBadge tone="neutral" label={KIND_LABEL[p.kind]} /></TableCell>
                    <TableCell className="font-mono text-xs">{t.targetId}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{p.route}</TableCell>
                    <TableCell><StatusBadge tone={t.enabled ? "success" : "warning"} label={t.enabled ? "Enabled" : "Disabled"} /></TableCell>
                    <TableCell className="pr-4 text-right">
                      <Button variant="ghost" size="sm" asChild><Link to={p.href}>Manage</Link></Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}
      {pagination && pagination.total > 0 && (
        <ListPagination
          page={list.page}
          pageSize={list.pageSize}
          total={pagination.total}
          pageCount={pagination.pageCount}
          onPageChange={list.setPage}
          onPageSizeChange={list.setPageSize}
        />
      )}
    </PageContainer>
  );
}
