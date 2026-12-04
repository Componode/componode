import * as React from "react"
import { Link } from "react-router-dom"
import { ChevronDownIcon } from "lucide-react"
import { MonoValue, RelativeTime } from "@/ux/components/patterns/primitives"
import { EnvironmentBadge, InstanceStatusBadge, LifecycleBadge } from "@/ux/components/patterns/status-badge"
import { ProviderMark } from "@/ux/components/patterns/provider-mark"
import { Badge } from "@/ux/components/ui/badge"
import { Button } from "@/ux/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/ux/components/ui/table"
import { CATEGORY_LABELS } from "@/ux/lib/domain"
import { ux } from "@/ux/lib/paths"
import { cn } from "@/ux/lib/utils"
import type { ObservedTopologyProvenanceView, ObservedTopologyRow } from "@/ux/lib/view-types"

const OBSERVED_TOPOLOGY_RELATION_LABEL: Record<ObservedTopologyRow["relation"], string> = {
  RUNS_ON: "runs on",
  ATTACHED_TO: "attached to",
  MOUNTS: "mounts",
}


export function observedTopologyHiddenCopy(count: number): string {
  return `${count} observed topology ${count === 1 ? "claim is" : "claims are"} hidden because their reporting Source is retired, unbound, or its bound configuration does not currently enable observed topology. Hidden rows are not shown.`
}

type Direction = "forward" | "reverse"

function provenanceName(p: ObservedTopologyProvenanceView): string {
  return p.sourceLabel ?? p.externalIdentity
}

function ObservedTopologyProvenanceDetails({ provenance }: { provenance: ObservedTopologyProvenanceView[] }) {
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

function ObservedTopologyTableRow({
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
        <TableCell className="pl-6 font-medium">{OBSERVED_TOPOLOGY_RELATION_LABEL[row.relation]}</TableCell>
        <TableCell>
          <div className="flex min-w-48 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <EnvironmentBadge value={row.subjectInstance.environment} />
              <InstanceStatusBadge value={row.subjectInstance.status} />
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
              <ObservedTopologyProvenanceDetails provenance={row.provenance} />
            </div>
          </TableCell>
        </TableRow>
      ) : null}
    </React.Fragment>
  )
}

/** Shared factual topology table used by Component Topology and the compact
 * Product supporting-infrastructure panel. Expansion resets when the caller
 * changes semantic/page context through `resetKey`. */
export function ObservedTopologyTable({
  rows,
  direction,
  resetKey,
}: {
  rows: ObservedTopologyRow[]
  direction: Direction
  resetKey: string
}) {
  const [expanded, setExpanded] = React.useState<ReadonlySet<string>>(new Set())
  React.useEffect(() => {
    setExpanded(new Set())
  }, [resetKey, direction])

  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  return (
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
          {rows.map((row) => (
            <ObservedTopologyTableRow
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
  )
}
