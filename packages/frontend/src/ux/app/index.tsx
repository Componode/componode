import { PlusIcon, UploadCloudIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { useSession } from "@/api/hooks/auth";
import { useAttention, useDashboardGaps, useDashboardSummary } from "@/api/hooks/dashboard";
import { useActivityFeed } from "@/api/hooks/audit";
import { mapActivityItem, mapAttentionItem, mapCoverage } from "@/api/mappers/dashboard";
import { AttentionList } from "@/ux/components/dashboard/attention-list";
import { CoverageCard } from "@/ux/components/dashboard/coverage-card";
import { FreshnessCard } from "@/ux/components/dashboard/freshness-card";
import { InstanceHealthCard } from "@/ux/components/dashboard/instance-health-card";
import { Panel } from "@/ux/components/dashboard/panel";
import { RecentActivity } from "@/ux/components/dashboard/recent-activity";
import { StatGrid } from "@/ux/components/dashboard/stat-grid";
import { flags } from "@/ux/lib/flags";
import { PageContainer, PageHeader } from "@/ux/components/patterns/page-header";
import { ForbiddenState } from "@/ux/components/patterns/states";
import { Button } from "@/ux/components/ui/button";
import { Skeleton } from "@/ux/components/ui/skeleton";
import { isForbidden } from "@/ux/lib/api-state";
import { canAccess } from "@/ux/lib/nav";
import { ux } from "@/ux/lib/paths";

/** Rows in the dashboard preview of the attention worklist. */
const PREVIEW_SIZE = 10;

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

/** Same layout for every role: attention, catalog gaps, inventory (spec 119). */
export function UxIndexPage() {
  const session = useSession();
  const attention = useAttention({ pageSize: PREVIEW_SIZE });
  const gaps = useDashboardGaps();
  const summary = useDashboardSummary();
  // The audit feed is ADMIN-only (`audit:feed`) — others never ask (spec 117).
  const isAdmin = session.data?.role === "ADMIN";
  const activity = useActivityFeed({ pageSize: 5 }, { enabled: isAdmin });
  const canWrite = canAccess(session.data?.role ?? "VIEWER", "EDITOR");

  const firstName = session.data?.displayName?.split(" ")[0] ?? session.data?.username ?? null;

  return (
    <PageContainer>
      <PageHeader
        title={firstName ? `${greeting()}, ${firstName}` : greeting()}
        description="What needs a decision, what the catalog is missing, and what it holds."
        actions={
          canWrite ? (
            <>
              <Button variant="outline" asChild>
                <Link to={ux("/importers")}>
                  <UploadCloudIcon data-icon="inline-start" />
                  Run import
                </Link>
              </Button>
              <Button asChild>
                <Link to={ux("/products/new")}>
                  <PlusIcon data-icon="inline-start" />
                  New product
                </Link>
              </Button>
            </>
          ) : undefined
        }
      />

      <Panel title="Needs attention" query={attention} skeleton={<Skeleton className="h-64 rounded-xl" />}>
        {(data) => <AttentionList items={data.data.map(mapAttentionItem)} total={data.pagination.total} />}
      </Panel>

      <Panel title="Catalog gaps" query={gaps} skeleton={<Skeleton className="h-64 rounded-xl" />}>
        {({ coverage, freshness }) => (
          <div className="grid gap-6 lg:grid-cols-2">
            <CoverageCard
              coverage={mapCoverage(coverage)}
              componentsWithBom={
                flags.componentBom
                  ? { withBom: coverage.components.withBom, active: coverage.components.active }
                  : undefined
              }
            />
            <FreshnessCard freshness={freshness} />
          </div>
        )}
      </Panel>

      <Panel title="Inventory" query={summary} skeleton={<Skeleton className="h-28 rounded-xl" />}>
        {(data) => (
          <div className="flex flex-col gap-4">
            <StatGrid
              counts={{
                products: data.products.total,
                components: data.components.total,
                libraries: data.components.libraries,
                instances: data.instances.total,
                gone: data.instances.gone,
                importers: data.activeImporters,
              }}
              deltas={data.deltas}
              // A failed attention read must not read as healthy.
              importerIssues={attention.error ? undefined : attention.data?.importerIssues}
            />
            <InstanceHealthCard byStatus={data.instances.byStatus} />
          </div>
        )}
      </Panel>

      {!isAdmin ? null : isForbidden(activity.error) ? (
        <ForbiddenState />
      ) : activity.isPending ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : (
        <RecentActivity
          events={(activity.data?.items ?? []).map(mapActivityItem)}
          // A failed refetch keeps the events already loaded.
          error={activity.data ? undefined : activity.error}
          onRetry={() => void activity.refetch()}
        />
      )}
    </PageContainer>
  );
}
