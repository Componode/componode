import { Link } from "react-router-dom";
import { PlusIcon, SearchXIcon } from "lucide-react";
import {
  OPENSHIFT_TARGETS_SORT_KEYS,
  openshiftTargetsListParams,
  useOpenshiftTargets,
  type OpenshiftTargetsSortKey,
} from "@/api/hooks/openshift-targets";
import type { SummaryField } from "@/ux/components/patterns/title-with-summary";
import { PageContainer, PageHeader } from "@/ux/components/patterns/page-header";
import { ListPagination } from "@/ux/components/patterns/list-pagination";
import { ListToolbar } from "@/ux/components/patterns/list-toolbar";
import { RelativeTime } from "@/ux/components/patterns/primitives";
import { SortableTableHead } from "@/ux/components/patterns/sortable-header";
import { StatusBadge } from "@/ux/components/patterns/status-badge";
import { TitleWithSummary } from "@/ux/components/patterns/title-with-summary";
import { ErrorState, TableSkeleton } from "@/ux/components/patterns/states";
import { Button } from "@/ux/components/ui/button";
import { Card } from "@/ux/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/ux/components/ui/table";
import { useClampPage } from "@/ux/hooks/use-clamp-page";
import { useListState } from "@/ux/hooks/use-list-state";
import { useListSearch } from "@/ux/hooks/use-list-search";
import { errorMessage } from "@/ux/lib/api-state";
import { ux } from "@/ux/lib/paths";
import { TargetKindSwitch } from "@/ux/components/admin/target-kind-switch";
import type { OpenshiftTarget } from "@/api/types";

/** Curated hover-summary fields for an OpenShift target (spec 068 US4). */
function openshiftTargetSummary(t: OpenshiftTarget): SummaryField[] {
  return [
    {
      label: "Target ID",
      value: <code className="font-mono text-xs break-all">{t.targetId}</code>,
      wide: true,
    },
    { label: "API address", value: <code className="font-mono text-xs break-all">{t.profile.endpoint}</code>, wide: true },
    {
      label: "Status",
      value: <StatusBadge tone={t.enabled ? "success" : "warning"} label={t.enabled ? "Enabled" : "Disabled"} />,
    },
    { label: "Created", value: <RelativeTime iso={t.createdAt} /> },
  ];
}

export function UxOpenshiftTargetsPage() {
  // Server-paginated list state lives in the URL (spec 068 / ADR-130).
  const list = useListState<OpenshiftTargetsSortKey>({
    sortKeys: OPENSHIFT_TARGETS_SORT_KEYS,
    defaultSort: "name",
    defaultOrder: "asc",
  });
  const [query, setQuery] = useListSearch(list);
  const targets = useOpenshiftTargets(openshiftTargetsListParams(list));
  useClampPage(list, targets.data?.pagination);

  const rows = targets.data?.data ?? [];
  const pagination = targets.data?.pagination;

  const sortProps = {
    sort: list.sort,
    order: list.order,
    onSortChange: (sort: string | null, order: "asc" | "desc") =>
      list.setSort((sort as OpenshiftTargetsSortKey | null) ?? null, order),
  };

  return (
    <PageContainer>
      <PageHeader
        title="OpenShift targets"
        description="Hub-managed OpenShift cluster API addresses. Targets hold no secret values — the token and CA certificate are stored credentials on the importer configuration."
        actions={
          <Button asChild>
            <Link to={ux("/openshift-targets/new")}>
              <PlusIcon data-icon="inline-start" />
              New target
            </Link>
          </Button>
        }
      />
      <TargetKindSwitch active="openshift" />
      <ListToolbar
        query={query}
        onQueryChange={setQuery}
        placeholder="Search label or target ID"
        resultCount={rows.length}
        total={pagination?.total ?? 0}
      />
      {targets.isPending ? (
        <Card className="py-0"><TableSkeleton rows={5} columns={5} /></Card>
      ) : targets.error ? (
        <ErrorState description={errorMessage(targets.error)} onRetry={() => void targets.refetch()} />
      ) : rows.length === 0 ? (
        <Card className="py-0">
          <Table>
            <TableBody>
              <TableRow>
                <TableCell colSpan={5} className="py-10">
                  <p className="flex flex-col items-center gap-1 text-center text-sm text-muted-foreground">
                    <SearchXIcon className="size-5" aria-hidden="true" />
                    {query || list.sort !== "name" || list.order !== "asc" || list.page > 1
                      ? "No OpenShift targets match. Try a different search or clear the filters."
                      : "No OpenShift targets yet. Create one to import a cluster through a Hub-managed address."}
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
                <SortableTableHead sortKey="targetId" {...sortProps}>Target ID</SortableTableHead>
                <TableHead>API address</TableHead>
                <SortableTableHead sortKey="enabled" {...sortProps}>Status</SortableTableHead>
                <TableHead className="pr-4" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="max-w-64 pl-4 font-medium">
                    <TitleWithSummary
                      className="min-w-0"
                      title={
                        <Link to={ux(`/openshift-targets/${t.id}`)} className="block truncate hover:underline">
                          {t.label}
                        </Link>
                      }
                      titleText={t.label}
                      summary={openshiftTargetSummary(t)}
                    />
                  </TableCell>
                  <TableCell className="font-mono text-xs">{t.targetId}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{t.profile.endpoint}</TableCell>
                  <TableCell><StatusBadge tone={t.enabled ? "success" : "warning"} label={t.enabled ? "Enabled" : "Disabled"} /></TableCell>
                  <TableCell className="pr-4 text-right">
                    <Button variant="ghost" size="sm" asChild>
                      <Link to={ux(`/openshift-targets/${t.id}`)}>Manage</Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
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
