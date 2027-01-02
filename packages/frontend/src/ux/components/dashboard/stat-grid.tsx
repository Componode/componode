import { ArrowUpRightIcon } from "lucide-react"
import type * as React from "react"
import { Link } from "react-router-dom"
import { Card, CardDescription, CardHeader, CardTitle } from "@/ux/components/ui/card"
import { formatNumber } from "@/ux/lib/format"
import { ux } from "@/ux/lib/paths"

export interface StatGridCounts {
  products: number
  components: number
  libraries: number
  instances: number
  /** `GONE` instances, counted apart. */
  gone: number
  importers: number
}

export interface StatGridDeltas {
  products?: number | null
  components?: number | null
  instances?: number | null
}

// Each href opens a list whose total equals the count (spec 119 FR-005).
const COMPONENTS_HREF = "/components?lifecycle=ACTIVE"
const LIBRARIES_HREF = "/components?category=LIBRARY&lifecycle=ACTIVE"
const ISSUES_HREF = "/attention?kind=FAILED_RUN,STALE_SOURCE,OFFLINE_AGENT"

const SUB_LINK = "relative z-10 font-medium underline-offset-4 hover:underline"

function Delta({ value }: { value: number | null | undefined }) {
  return value == null ? (
    <span>—</span>
  ) : (
    <span>
      <span className="font-medium text-success">+{value}</span> this week
    </span>
  )
}

function Stat({
  label,
  value,
  href,
  children,
}: {
  label: string
  value: number
  /** Absent when no list shows this population. */
  href?: string
  children: React.ReactNode
}) {
  return (
    <Card className={href ? "group relative h-full transition-colors hover:border-primary/40" : "h-full"}>
      <CardHeader>
        <CardDescription className="flex items-center justify-between">
          {href ? (
            <Link to={ux(href)} aria-label={label} className="rounded-sm outline-none after:absolute after:inset-0 focus-visible:ring-2 focus-visible:ring-ring">
              {label}
            </Link>
          ) : (
            label
          )}
          {href ? <ArrowUpRightIcon className="size-4 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" /> : null}
        </CardDescription>
        <CardTitle className="tabular text-3xl font-semibold tracking-tight">{formatNumber(value)}</CardTitle>
        <div className="tabular flex flex-wrap gap-x-2 text-xs text-muted-foreground">{children}</div>
      </CardHeader>
    </Card>
  )
}

export function StatGrid({
  counts,
  deltas,
  importerIssues,
}: {
  counts: StatGridCounts
  deltas?: StatGridDeltas
  /** From the attention read; absent while it is unknown. */
  importerIssues?: number
}) {
  return (
    <section aria-label="Catalog totals" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <Stat label="Products" value={counts.products} href="/products">
        <Delta value={deltas?.products} />
      </Stat>
      <Stat label="Components" value={counts.components} href={COMPONENTS_HREF}>
        <Delta value={deltas?.components} />
        <Link to={ux(LIBRARIES_HREF)} className={SUB_LINK}>
          {formatNumber(counts.libraries)} libraries
        </Link>
      </Stat>
      <Stat label="Instances" value={counts.instances}>
        <Delta value={deltas?.instances} />
        <span>{formatNumber(counts.gone)} gone, not counted</span>
      </Stat>
      <Stat label="Active importers" value={counts.importers} href="/importers?enabled=true">
        {importerIssues == null ? (
          <span>—</span>
        ) : importerIssues > 0 ? (
          <Link to={ux(ISSUES_HREF)} className={`${SUB_LINK} text-warning`}>
            {formatNumber(importerIssues)} need attention
          </Link>
        ) : (
          <span>All healthy</span>
        )}
      </Stat>
    </section>
  )
}
