import { ATTENTION_KINDS } from "@componode/core";
import { CircleCheckIcon, SearchXIcon } from "lucide-react";
import { useSession } from "@/api/hooks/auth";
import {
  ATTENTION_SORT_KEYS,
  attentionListParams,
  useAttention,
  type AttentionFilterKey,
  type AttentionSortKey,
} from "@/api/hooks/dashboard";
import { mapAttentionItem } from "@/api/mappers/dashboard";
import { AttentionRows } from "@/ux/components/dashboard/attention-list";
import { Panel } from "@/ux/components/dashboard/panel";
import { ListPagination } from "@/ux/components/patterns/list-pagination";
import { ListSortSelect, type ListSortOption } from "@/ux/components/patterns/list-sort-select";
import { ListToolbar } from "@/ux/components/patterns/list-toolbar";
import { PageContainer, PageHeader } from "@/ux/components/patterns/page-header";
import { EmptyState, TableSkeleton } from "@/ux/components/patterns/states";
import { Card } from "@/ux/components/ui/card";
import { useClampPage } from "@/ux/hooks/use-clamp-page";
import { useListSearch } from "@/ux/hooks/use-list-search";
import { useListState, type ListFilterConfig } from "@/ux/hooks/use-list-state";
import { ATTENTION_KIND_META } from "@/ux/lib/domain";

/** The kinds the dashboard's importer-issue figure links to. */
const IMPORTER_ISSUES = "FAILED_RUN,STALE_SOURCE,OFFLINE_AGENT";

const isKindCsv = (value: string) =>
  value === "all" || value.split(",").every((k) => (ATTENTION_KINDS as readonly string[]).includes(k));

const ATTENTION_FILTERS: { [K in AttentionFilterKey]: ListFilterConfig } = {
  kind: { default: "all", isValid: isKindCsv },
};

/** Kinds the server only ever returns to ADMIN (FR-001, FR-013). */
const ADMIN_ONLY_KINDS: readonly string[] = ["OFFLINE_AGENT", "CREDENTIAL_EXPIRING"];

const KIND_OPTIONS = [
  { value: IMPORTER_ISSUES, label: "Importer issues" },
  ...ATTENTION_KINDS.map((k) => ({
    value: k as string,
    // Both sunset kinds share a label; say which record each one is about.
    label:
      k === "SUNSET_OVERDUE_PRODUCT"
        ? "Sunset overdue (product)"
        : k === "SUNSET_OVERDUE_COMPONENT"
          ? "Sunset overdue (component)"
          : ATTENTION_KIND_META[k].label,
  })),
];

const SORT_OPTIONS: ListSortOption<AttentionSortKey>[] = [
  { sort: "severity", order: "asc", label: "Severity" },
  { sort: "severity", order: "desc", label: "Severity (least first)" },
  { sort: "latest", order: "desc", label: "Newest first" },
  { sort: "latest", order: "asc", label: "Oldest first" },
  { sort: "name", order: "asc", label: "Name" },
  { sort: "name", order: "desc", label: "Name (Z–A)" },
];

export function UxAttentionPage() {
  const list = useListState<AttentionSortKey, AttentionFilterKey>({
    sortKeys: ATTENTION_SORT_KEYS,
    filters: ATTENTION_FILTERS,
  });
  const [query, setQuery] = useListSearch(list);
  const attention = useAttention(attentionListParams(list));
  useClampPage(list, attention.data?.pagination);
  const isAdmin = useSession().data?.role === "ADMIN";

  const pagination = attention.data?.pagination;
  const kind = list.filters.kind;
  // A hand-written kind list still needs a labelled option.
  const offered = isAdmin
    ? KIND_OPTIONS
    : KIND_OPTIONS.filter((o) => !ADMIN_ONLY_KINDS.includes(o.value));
  const options =
    kind === "all" || offered.some((o) => o.value === kind)
      ? offered
      : [{ value: kind, label: "Selected kinds" }, ...offered];
  const filtered = list.search !== "" || kind !== "all";

  return (
    <PageContainer>
      <PageHeader title="Attention" description="Everything that is broken or overdue, one row per affected item." />
      <ListToolbar
        query={query}
        onQueryChange={setQuery}
        placeholder="Search attention items"
        resultCount={attention.data?.data.length ?? 0}
        total={pagination?.total ?? 0}
        filters={[
          {
            id: "kind",
            label: "Kind",
            value: kind,
            onChange: (v) => list.setFilter("kind", v),
            options,
          },
        ]}
        end={
          <ListSortSelect
            sort={list.sort}
            order={list.order}
            onSortChange={(sort, order) => list.setSort(sort, order)}
            options={SORT_OPTIONS}
          />
        }
      />
      <Panel
        title="Attention"
        query={attention}
        skeleton={
          <Card className="py-0">
            <TableSkeleton rows={8} columns={3} />
          </Card>
        }
      >
        {(data) =>
          // Past the end, the clamp is about to move: an empty page is not
          // an empty worklist.
          data.data.length === 0 && data.pagination.total > 0 ? (
            <Card className="py-0">
              <TableSkeleton rows={8} columns={3} />
            </Card>
          ) : (
          <div className="flex flex-col gap-4">
            <Card className="py-0">
              {data.data.length > 0 ? (
                <AttentionRows items={data.data.map(mapAttentionItem)} />
              ) : filtered ? (
                <EmptyState icon={SearchXIcon} title="No items match" description="Try a different search or clear the filters." />
              ) : (
                <EmptyState icon={CircleCheckIcon} title="Nothing needs attention" description="No failures or overdue items right now." />
              )}
            </Card>
            {data.pagination.total > 0 && (
              <ListPagination
                page={list.page}
                pageSize={list.pageSize}
                total={data.pagination.total}
                pageCount={data.pagination.pageCount}
                onPageChange={list.setPage}
                onPageSizeChange={list.setPageSize}
              />
            )}
          </div>
          )
        }
      </Panel>
    </PageContainer>
  );
}
