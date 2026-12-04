import * as React from "react"
import { Link } from "react-router-dom"
import { ChevronDownIcon } from "lucide-react"
import { useObservedTopology } from "@/api/hooks/components"
import { mapObservedTopology } from "@/api/mappers/catalog"
import { ListPagination } from "@/ux/components/patterns/list-pagination"
import { MonoValue, RelativeTime } from "@/ux/components/patterns/primitives"
import { EnvironmentBadge, HealthBadge, LifecycleBadge } from "@/ux/components/patterns/status-badge"
import { ProviderMark } from "@/ux/components/patterns/provider-mark"
import { EmptyState, ErrorState, ForbiddenState, NotFoundState, TableSkeleton } from "@/ux/components/patterns/states"
import { Alert, AlertDescription } from "@/ux/components/ui/alert"
import { Badge } from "@/ux/components/ui/badge"
import { Button } from "@/ux/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/ux/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/ux/components/ui/table"
import { ToggleGroup, ToggleGroupItem } from "@/ux/components/ui/toggle-group"
import { errorMessage, isForbidden, isNotFound } from "@/ux/lib/api-state"
import { CATEGORY_LABELS } from "@/ux/lib/domain"
import { ux } from "@/ux/lib/paths"
import { cn } from "@/ux/lib/utils"
import type { ObservedTopologyProvenanceView, ObservedTopologyRow, ObservedTopologyView } from "@/ux/lib/view-types"

/** Spec 093 / ADR-136 — read-only factual observed topology. Rows are
 * provider-reported evidence, never curated dependency or impact meaning. */

const RELATION_LABEL: Record<ObservedTopologyRow["relation"], string> = {
  RUNS_ON: "runs on",
  ATTACHED_TO: "attached to",
  MOUNTS: "mounts",
}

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

function provenanceName(p: ObservedTopologyProvenanceView): string {
  return p.sourceLabel ?? p.externalIdentity
}

function ProvenanceDetails({ provenance }: { provenance: ObservedTopologyProvenanceView[] }) {
  return (
    <div className="grid gap-3">
      {provenance.map((p) => (
        <div key={`${p.sourceId}-${p.importRunId ?? "no-run"}-${p.createdAt}`} className="rounded-md border bg-background p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{provenanceName(p)}</span>
            <Badge variant="outline" className="font-mono text-[10px]">{p.importerName}</Badge>
            <span className="text-xs text-muted-foreground">{p.externalIdentity}</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
            <span>Created <RelativeTime iso={p.createdAt} /></span>
            <span>Last observed <RelativeTime iso={p.lastObservedAt} /></span>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="link" size="sm" className="h-auto px-0" asChild>
              <Link to={ux(`/sources/${p.sourceId}`)}>Source</Link>
            </Button>
            {p.configId && p.importRunId ? (
              <Button variant="link" size="sm" className="h-auto px-0" asChild>
                <Link to={ux(`/importers/${p.configId}/runs/${p.importRunId}`)}>Import run</Link>
              </Button>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  )
}

function TopologyRow({
  row,
  direction,
  expanded,
  onToggle,
}: {
  row: ObservedTopologyRow
  direction: Direction
  expanded: boolean
  onToggle: () => void
}) {
  const linkedComponent = direction === "forward" ? row.targetComponent : row.subjectComponent
  const count = row.provenance.length
  const detailsId = `topology-provenance-${row.key.replace(/[^a-zA-Z0-9_-]/g, "-")}`
  return (
    <React.Fragment>
      <TableRow>
        <TableCell className="pl-6 font-medium">{RELATION_LABEL[row.relation]}</TableCell>
        <TableCell>
          <div className="flex min-w-48 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <EnvironmentBadge value={row.subjectInstance.environment} />
              <HealthBadge value={row.subjectInstance.status} />
            </div>
            <MonoValue value={row.subjectInstance.externalId} />
            <span className="text-xs text-muted-foreground">{row.subjectInstance.slug}</span>
            {row.subjectInstance.reportedEnvironment !== row.subjectInstance.environment ? (
              <span className="text-xs text-muted-foreground">Reported: {row.subjectInstance.reportedEnvironment}</span>
            ) : null}
          </div>
        </TableCell>
        <TableCell>
          <div className="flex min-w-52 items-start gap-2">
            <ProviderMark provider={linkedComponent.provider} size="sm" />
            <div className="min-w-0">
              <Button variant="link" size="sm" className="h-auto px-0 font-medium" asChild>
                <Link to={ux(`/components/${linkedComponent.slug}`)}>{linkedComponent.name}</Link>
              </Button>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <span>{CATEGORY_LABELS[linkedComponent.category] ?? linkedComponent.category} · {linkedComponent.resourceType}</span>
                <LifecycleBadge value={linkedComponent.lifecycle} />
              </div>
            </div>
          </div>
        </TableCell>
        <TableCell className="max-w-56">
          {row.destination ? <MonoValue value={row.destination} /> : <span className="text-muted-foreground">—</span>}
        </TableCell>
        <TableCell className="text-sm text-muted-foreground">
          {row.latestObservedAt ? <RelativeTime iso={row.latestObservedAt} /> : "—"}
        </TableCell>
        <TableCell className="pr-6 text-right">
          <Button
            variant="ghost"
            size="sm"
            aria-label={`${count} provenance ${count === 1 ? "entry" : "entries"}`}
            aria-expanded={expanded}
            aria-controls={detailsId}
            onClick={onToggle}
          >
            <ChevronDownIcon className={cn("size-4 transition-transform", expanded && "rotate-180")} aria-hidden="true" />
            {count}
          </Button>
        </TableCell>
      </TableRow>
      {expanded ? (
        <TableRow className="bg-muted/20 hover:bg-muted/20">
          <TableCell colSpan={6} className="px-10 py-4">
            <div id={detailsId}>
              <ProvenanceDetails provenance={row.provenance} />
            </div>
          </TableCell>
        </TableRow>
      ) : null}
    </React.Fragment>
  )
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
  const [expanded, setExpanded] = React.useState<ReadonlySet<string>>(new Set())
  React.useEffect(() => {
    setExpanded(new Set())
  }, [direction, includeGone, page, pageSize])

  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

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
              {view.hiddenClaimCount} observed topology {view.hiddenClaimCount === 1 ? "claim is" : "claims are"} hidden because their reporting Source is retired, unbound, or its bound configuration does not currently enable observed topology. Hidden rows are not shown.
            </AlertDescription>
          </Alert>
        ) : null}
        {view.rows.length === 0 ? (
          <div className="p-4">
            <EmptyState title={empty.title} description={empty.description} />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="pl-6">Fact</TableHead>
                  <TableHead>ComponentInstance</TableHead>
                  <TableHead>{direction === "forward" ? "Target component" : "Owning component"}</TableHead>
                  <TableHead>Destination</TableHead>
                  <TableHead>Last observed</TableHead>
                  <TableHead className="pr-6 text-right">Provenance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.rows.map((row) => (
                  <TopologyRow
                    key={row.key}
                    row={row}
                    direction={direction}
                    expanded={expanded.has(row.key)}
                    onToggle={() => toggle(row.key)}
                  />
                ))}
              </TableBody>
            </Table>
          </div>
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
