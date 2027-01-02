import { Link } from "react-router-dom"
import type { DashboardGaps } from "@/api/types"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/ux/components/ui/card"
import { SOURCE_FRESHNESS_META } from "@/ux/lib/domain"
import { formatNumber } from "@/ux/lib/format"
import { ux } from "@/ux/lib/paths"

function CountLink({ href, label, n }: { href: string; label: string; n: number }) {
  return (
    <Link to={href} className="flex items-center justify-between underline-offset-4 hover:underline">
      <span>{label}</span>
      <span className="tabular font-medium">{formatNumber(n)}</span>
    </Link>
  )
}

/** How old imported data is: Source counts per freshness state (spec 119). */
export function FreshnessCard({ freshness }: { freshness: DashboardGaps["freshness"] }) {
  const states = Object.keys(SOURCE_FRESHNESS_META) as (keyof typeof SOURCE_FRESHNESS_META)[]
  const total = states.reduce((sum, s) => sum + freshness.sources[s], 0)
  return (
    <Card>
      <CardHeader>
        <CardTitle>Import freshness</CardTitle>
        <CardDescription>Sources by the age of their last completed import.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {total === 0 ? (
          <p className="text-muted-foreground">No sources yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {states.map((s) => (
              <li key={s}>
                <CountLink href={ux(`/sources?freshness=${s}`)} label={SOURCE_FRESHNESS_META[s].label} n={freshness.sources[s]} />
              </li>
            ))}
          </ul>
        )}
        <div className="border-t pt-3">
          <CountLink
            href={ux("/importers?freshness=NEVER_IMPORTED")}
            label="Importers never imported"
            n={freshness.neverImportedConfigs}
          />
        </div>
      </CardContent>
    </Card>
  )
}
