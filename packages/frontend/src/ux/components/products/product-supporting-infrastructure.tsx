import * as React from "react"
import { Link } from "react-router-dom"
import { ChevronDownIcon } from "lucide-react"
import { useObservedTopology } from "@/api/hooks/components"
import { useProductSupportingInfrastructureSummary } from "@/api/hooks/products"
import { mapObservedTopology, mapProductSupportingInfrastructureSummary } from "@/api/mappers/catalog"
import { ObservedTopologyTable, observedTopologyHiddenCopy } from "@/ux/components/catalog/observed-topology-table"
import { ListPagination } from "@/ux/components/patterns/list-pagination"
import { RelativeTime } from "@/ux/components/patterns/primitives"
import { ProviderMark } from "@/ux/components/patterns/provider-mark"
import { EmptyState, ErrorState, ForbiddenState, NotFoundState, TableSkeleton } from "@/ux/components/patterns/states"
import { Alert, AlertDescription } from "@/ux/components/ui/alert"
import { Button } from "@/ux/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/ux/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/ux/components/ui/table"
import { errorMessage, isForbidden, isNotFound } from "@/ux/lib/api-state"
import { CATEGORY_LABELS } from "@/ux/lib/domain"
import { ux } from "@/ux/lib/paths"
import { cn } from "@/ux/lib/utils"
import type { ProductComponentRow } from "@/ux/lib/view-types"

/** Spec 094 / ADR-136 — Product-scoped progressive disclosure over factual
 * one-hop observed topology. This is evidence, never Product health or a
 * curated dependency edge. */


export function ProductSupportingInfrastructurePanel({
  componentId,
  includeGone,
}: {
  componentId: string
  includeGone: boolean
}) {
  const [page, setPage] = React.useState(1)
  const [pageSize, setPageSize] = React.useState(25)
  const query = useObservedTopology(componentId, {
    direction: "forward",
    includeGone,
    page,
    pageSize,
  })

  if (query.isPending) {
    return <TableSkeleton rows={3} columns={6} />
  }
  if (query.error) {
    if (isForbidden(query.error)) return <ForbiddenState />
    if (isNotFound(query.error)) {
      return <NotFoundState title="Component not found" description="The supporting-infrastructure read returned no component." backHref="/components" backLabel="Back to components" />
    }
    return (
      <ErrorState
        title="Supporting infrastructure could not be loaded"
        description={errorMessage(query.error)}
        onRetry={() => void query.refetch()}
      />
    )
  }
  if (!query.data) return null

  const view = mapObservedTopology(query.data)
  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">
        Current provider-reported placement, network attachments, and storage mounts for this Component's instances.
      </p>
      {view.hiddenClaimCount > 0 ? (
        <Alert>
          <AlertDescription>{observedTopologyHiddenCopy(view.hiddenClaimCount)}</AlertDescription>
        </Alert>
      ) : null}
      {view.rows.length === 0 ? (
        <EmptyState
          title="No visible supporting infrastructure was reported for this component's instances"
          description="This does not prove that no infrastructure exists. Importer-reported placement, network attachments, and storage mounts will appear here when visible."
        />
      ) : (
        <div className="rounded-md border">
          <ObservedTopologyTable
            rows={view.rows}
            direction="forward"
            resetKey={`${componentId}:${includeGone}:${page}:${pageSize}`}
          />
        </div>
      )}
      <ListPagination
        page={page}
        pageSize={pageSize}
        total={view.pagination.total}
        pageCount={view.pagination.pageCount}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setPageSize(size)
          setPage(1)
        }}
      />
    </div>
  )
}

function supportLabel(count: number | undefined): string {
  return count !== undefined && count > 0
    ? `Supporting infrastructure (${count})`
    : "Supporting infrastructure"
}

export function ProductComponentsTab({
  productSlug,
  components,
}: {
  productSlug: string
  components: ProductComponentRow[]
}) {
  const [includeGone, setIncludeGone] = React.useState(false)
  const [expanded, setExpanded] = React.useState<ReadonlySet<string>>(new Set())
  const summaryQuery = useProductSupportingInfrastructureSummary(productSlug, { includeGone })
  const summary = summaryQuery.data ? mapProductSupportingInfrastructureSummary(summaryQuery.data) : null

  const toggleIncludeGone = () => {
    setIncludeGone((current) => !current)
    setExpanded(new Set())
  }
  const toggleRow = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div className="space-y-1.5">
              <CardTitle>Supporting infrastructure</CardTitle>
              <CardDescription>
                Read-only provider-reported infrastructure beneath the Components in this Product scope. These facts are not Product health, curated dependencies, or composition.
              </CardDescription>
            </div>
            <Button
              variant={includeGone ? "secondary" : "outline"}
              size="sm"
              aria-pressed={includeGone}
              onClick={toggleIncludeGone}
            >
              Include gone
            </Button>
          </div>
        </CardHeader>
        <CardContent className="pt-0">
          {summaryQuery.isPending ? (
            <p className="text-sm text-muted-foreground">Loading supporting-infrastructure summary…</p>
          ) : summaryQuery.error ? (
            isForbidden(summaryQuery.error) ? (
              <ForbiddenState />
            ) : isNotFound(summaryQuery.error) ? (
              <NotFoundState title="Product not found" description="The supporting-infrastructure summary returned no Product." backHref="/products" backLabel="Back to products" />
            ) : (
              <ErrorState
                title="Supporting-infrastructure summary could not be loaded"
                description={errorMessage(summaryQuery.error)}
                onRetry={() => void summaryQuery.refetch()}
              />
            )
          ) : summary ? (
            <div className="grid gap-1 text-sm text-muted-foreground">
              {summary.reachableComponentCount === 0 ? (
                <p>This Product has no reachable Components.</p>
              ) : (
                <p>
                  {summary.componentsWithVisibleSupport} of {summary.reachableComponentCount} reachable {summary.reachableComponentCount === 1 ? "Component has" : "Components have"} visible reported support; {summary.componentsWithoutVisibleSupport} {summary.componentsWithoutVisibleSupport === 1 ? "has" : "have"} no visible reported support.
                </p>
              )}
              {summary.hiddenClaimCount > 0 ? <p>{observedTopologyHiddenCopy(summary.hiddenClaimCount)}</p> : null}
            </div>
          ) : null}
          <p className="mt-1 text-sm text-muted-foreground">Gone subject instances are {includeGone ? "included" : "excluded"}.</p>
        </CardContent>
      </Card>

      <Card className="overflow-hidden py-0">
        {components.length === 0 ? (
          <div className="p-4">
            <EmptyState
              title="No reachable Components"
              description="This Product has no direct Components, depended ComponentGroup members, or inherited composed-child Components."
            />
          </div>
        ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">Component</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Supporting infrastructure</TableHead>
                <TableHead className="text-right">Instances</TableHead>
                <TableHead className="pr-4 text-right">Last seen</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {components.map((c) => {
                const support = summary?.byComponentId.get(c.id)
                const isExpanded = expanded.has(c.id)
                const panelId = `supporting-infrastructure-${c.id}`
                const label = supportLabel(support?.visibleTargetCount)
                return (
                  <React.Fragment key={c.id}>
                    <TableRow>
                      <TableCell className="pl-4">
                        <Link to={ux(`/components/${c.slug}`)} className="flex items-center gap-2.5 font-mono text-sm underline-offset-4 hover:underline">
                          {c.provider ? <ProviderMark provider={c.provider} size="sm" /> : null}
                          {c.name}
                        </Link>
                      </TableCell>
                      <TableCell>{CATEGORY_LABELS[c.category] ?? c.category}</TableCell>
                      <TableCell className="text-muted-foreground">{c.sources.join(", ") || "—"}</TableCell>
                      <TableCell>
                        <div className="flex flex-col items-start gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`${label} for ${c.name}`}
                            aria-expanded={isExpanded}
                            aria-controls={panelId}
                            onClick={() => toggleRow(c.id)}
                          >
                            <ChevronDownIcon className={cn("size-4 transition-transform", isExpanded && "rotate-180")} aria-hidden="true" />
                            {label}
                          </Button>
                          {support && support.hiddenClaimCount > 0 ? (
                            <span className="pl-2 text-xs text-muted-foreground">
                              {support.hiddenClaimCount} hidden {support.hiddenClaimCount === 1 ? "claim" : "claims"}
                            </span>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="tabular text-right">{c.instanceCount ?? "—"}</TableCell>
                      <TableCell className="pr-4 text-right text-muted-foreground">
                        <RelativeTime iso={c.lastSeenAt} />
                      </TableCell>
                    </TableRow>
                    {isExpanded ? (
                      <TableRow className="bg-muted/20 hover:bg-muted/20">
                        <TableCell colSpan={6} className="px-8 py-4">
                          <div id={panelId}>
                            <ProductSupportingInfrastructurePanel componentId={c.id} includeGone={includeGone} />
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </React.Fragment>
                )
              })}
            </TableBody>
          </Table>
        </div>
        )}
      </Card>
    </div>
  )
}
