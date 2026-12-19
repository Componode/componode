import { Link } from "react-router-dom";
import { SearchXIcon } from "lucide-react";
import {
  HUB_TARGETS_SORT_KEYS,
  hubTargetsListParams,
  useHubTargetKinds,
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
import { useClampPage } from "@/ux/hooks/use-clamp-page";
import { useListState, type ListFilterConfig } from "@/ux/hooks/use-list-state";
import { useListSearch } from "@/ux/hooks/use-list-search";
import { errorMessage } from "@/ux/lib/api-state";
import { ux } from "@/ux/lib/paths";

// Spec 107: the kind filter accepts any value; the options come from the kind registry.
const FILTERS: { [K in HubTargetsFilterKey]: ListFilterConfig } = {
  kind: { default: "all" },
};

/** One-line, non-secret route summary (Docker transport, OpenShift endpoint, …). */
function routeSummary(t: HubTarget): string {
  const p = t.profile;
  const route = p.transport ?? p.endpoint ?? p.host ?? p.url;
  return route === undefined ? "—" : String(route);
}

/** Spec 104 FR-006 / spec 107: every Hub-managed target of every kind in one filterable, sortable list. */
export function UxTargetsPage() {
  const list = useListState<HubTargetsSortKey, HubTargetsFilterKey>({
    sortKeys: HUB_TARGETS_SORT_KEYS,
    filters: FILTERS,
    defaultSort: "name",
    defaultOrder: "asc",
  });
  const [query, setQuery] = useListSearch(list);
  const targets = useHubTargets(hubTargetsListParams(list));
  const kinds = useHubTargetKinds();
  const kindLabel = (k: string) => kinds.data?.find((x) => x.kind === k)?.label ?? k;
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
        description="Hub-managed connection targets for importers. Targets hold no secret values — credentials stay in the credential store."
        actions={<Button asChild><Link to={ux("/targets/new")}>New target</Link></Button>}
      />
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
            options: (kinds.data ?? []).map((k) => ({ value: k.kind, label: k.label })),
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
                      : "No targets yet. Create a target to import through a Hub-managed route."}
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
                const href = ux(`/targets/${t.id}`);
                return (
                  <TableRow key={t.id}>
                    <TableCell className="max-w-64 pl-4 font-medium">
                      <Link to={href} className="block truncate hover:underline">{t.label}</Link>
                    </TableCell>
                    <TableCell><StatusBadge tone="neutral" label={kindLabel(t.kind)} /></TableCell>
                    <TableCell className="font-mono text-xs">{t.targetId}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{routeSummary(t)}</TableCell>
                    <TableCell><StatusBadge tone={t.enabled ? "success" : "warning"} label={t.enabled ? "Enabled" : "Disabled"} /></TableCell>
                    <TableCell className="pr-4 text-right">
                      <Button variant="ghost" size="sm" asChild><Link to={href}>Manage</Link></Button>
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
