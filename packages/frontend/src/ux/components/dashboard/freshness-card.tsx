import type { DashboardGaps } from "@/api/types"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/ux/components/ui/card"
import { SOURCE_FRESHNESS_META } from "@/ux/lib/domain"
import { formatNumber } from "@/ux/lib/format"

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
              <li key={s} className="flex items-center justify-between">
                <span>{SOURCE_FRESHNESS_META[s].label}</span>
                <span className="tabular font-medium">{formatNumber(freshness.sources[s])}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="flex items-center justify-between border-t pt-3">
          <span>Importers never imported</span>
          <span className="tabular font-medium">{formatNumber(freshness.neverImportedConfigs)}</span>
        </p>
      </CardContent>
    </Card>
  )
}
