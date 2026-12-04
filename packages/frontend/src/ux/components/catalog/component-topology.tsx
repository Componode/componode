import * as React from "react"
import { useObservedTopology } from "@/api/hooks/components"
import { mapObservedTopology } from "@/api/mappers/catalog"
import { ListPagination } from "@/ux/components/patterns/list-pagination"
import { EmptyState, ErrorState, ForbiddenState, NotFoundState, TableSkeleton } from "@/ux/components/patterns/states"
import { Alert, AlertDescription } from "@/ux/components/ui/alert"
import { Button } from "@/ux/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/ux/components/ui/card"
import { ToggleGroup, ToggleGroupItem } from "@/ux/components/ui/toggle-group"
import { errorMessage, isForbidden, isNotFound } from "@/ux/lib/api-state"
import type { ObservedTopologyView } from "@/ux/lib/view-types"

/** Spec 093 / ADR-136 — read-only factual observed topology. Rows are
 * provider-reported evidence, never curated dependency or impact meaning. */

import { ObservedTopologyTable, observedTopologyHiddenCopy } from "@/ux/components/catalog/observed-topology-table"

type Direction = "forward" | "reverse"

function directionDescription(direction: Direction): string {
  return direction === "forward"
    ? "Current provider-reported placement, network attachments, and volume mounts for this Component's instances."
    : "Current provider-reported workload instances observed running on, attached to, or mounting this Component. These facts do not prove causal dependency or impact."
}

function emptyCopy(direction: Direction): { title: string; description: string } {
  return direction === "forward"
    ? {
        title: "No visible observed topology was reported for this component's instances",
        description: "Importer-reported placement, network attachments, and volume mounts will appear here when visible. To inspect workload instances targeting shared infrastructure, choose Observed workloads.",
      }
    : {
        title: "No visible observed topology was reported targeting this component",
        description: "Workload instances observed running on, attached to, or mounting this Component will appear here when visible. These observations do not prove causal dependency or impact.",
      }
}

export function ComponentTopology({
  view,
  direction,
  includeGone,
  page,
  pageSize,
  onDirectionChange,
  onIncludeGoneChange,
  onPageChange,
  onPageSizeChange,
}: {
  view: ObservedTopologyView
  direction: Direction
  includeGone: boolean
  page: number
  pageSize: number
  onDirectionChange: (direction: Direction) => void
  onIncludeGoneChange: (includeGone: boolean) => void
  onPageChange: (page: number) => void
  onPageSizeChange: (pageSize: number) => void
}) {
  const empty = emptyCopy(direction)
  return (
    <Card className="overflow-hidden py-0">
      <CardHeader className="border-b py-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-1.5">
            <CardTitle>Observed topology</CardTitle>
            <CardDescription>{directionDescription(direction)}</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ToggleGroup
              type="single"
              value={direction}
              onValueChange={(value) => {
                if (value === "forward" || value === "reverse") onDirectionChange(value)
              }}
              aria-label="Observed topology direction"
            >
              <ToggleGroupItem value="forward" aria-label="Instance topology">Instance topology</ToggleGroupItem>
              <ToggleGroupItem value="reverse" aria-label="Observed workloads">Observed workloads</ToggleGroupItem>
            </ToggleGroup>
            <Button
              variant={includeGone ? "secondary" : "outline"}
              size="sm"
              aria-pressed={includeGone}
              onClick={() => onIncludeGoneChange(!includeGone)}
            >
              Include gone
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="px-0 py-0">
        {view.hiddenClaimCount > 0 ? (
          <Alert className="m-4 mb-0">
            <AlertDescription>
              {observedTopologyHiddenCopy(view.hiddenClaimCount)}
            </AlertDescription>
          </Alert>
        ) : null}
        {view.rows.length === 0 ? (
          <div className="p-4">
            <EmptyState title={empty.title} description={empty.description} />
          </div>
        ) : (
          <ObservedTopologyTable
            rows={view.rows}
            direction={direction}
            resetKey={`${direction}:${includeGone}:${page}:${pageSize}`}
          />
        )}
        <div className="border-t px-4 py-3">
          <ListPagination
            page={page}
            pageSize={pageSize}
            total={view.pagination.total}
            pageCount={view.pagination.pageCount}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
          />
        </div>
      </CardContent>
    </Card>
  )
}

/** Query-owning wrapper: mounts inside the Topology tab so the bounded read
 * fires only when the user opens that surface. */
export function ComponentTopologyPanel({ componentId }: { componentId: string }) {
  const [direction, setDirectionState] = React.useState<Direction>("forward")
  const [includeGone, setIncludeGoneState] = React.useState(false)
  const [page, setPage] = React.useState(1)
  const [pageSize, setPageSize] = React.useState(25)
  const query = useObservedTopology(componentId, { direction, includeGone, page, pageSize })

  const resetPage = React.useCallback(() => setPage(1), [])
  const setDirection = React.useCallback((next: Direction) => {
    setDirectionState(next)
    resetPage()
  }, [resetPage])
  const setIncludeGone = React.useCallback((next: boolean) => {
    setIncludeGoneState(next)
    resetPage()
  }, [resetPage])

  if (query.isPending) {
    return (
      <Card className="py-0">
        <TableSkeleton rows={5} columns={6} />
      </Card>
    )
  }

  if (query.error) {
    if (isForbidden(query.error)) return <ForbiddenState />
    if (isNotFound(query.error)) {
      return (
        <NotFoundState
          title="Component not found"
          description="The observed-topology read returned no component."
          backHref="/components"
          backLabel="Back to components"
        />
      )
    }
    return <ErrorState description={errorMessage(query.error)} onRetry={() => void query.refetch()} />
  }

  if (!query.data) return null
  return (
    <ComponentTopology
      view={mapObservedTopology(query.data)}
      direction={direction}
      includeGone={includeGone}
      page={page}
      pageSize={pageSize}
      onDirectionChange={setDirection}
      onIncludeGoneChange={setIncludeGone}
      onPageChange={setPage}
      onPageSizeChange={(size) => {
        setPageSize(size)
        setPage(1)
      }}
    />
  )
}
