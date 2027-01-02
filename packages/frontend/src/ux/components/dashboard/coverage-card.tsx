import { Link } from "react-router-dom"
import type { Ratio } from "@/api/mappers/dashboard"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/ux/components/ui/card"
import { Progress } from "@/ux/components/ui/progress"
import { formatNumber } from "@/ux/lib/format"
import { ux } from "@/ux/lib/paths"

const FACETS = [
  { key: "owner", label: "Has an owner" },
  { key: "description", label: "Has a description" },
  { key: "dependencies", label: "Dependencies mapped" },
] as const

export interface CoverageFacets {
  owner: Ratio
  description: Ratio
  dependencies: Ratio
}

const ratioText = ({ n, d }: Ratio) => (d === 0 ? "no eligible records" : `${formatNumber(n)} of ${formatNumber(d)}`)

/** Spec 023: show each facet separately. Never merge into a single "quality score". */
export function CoverageCard({
  coverage,
  componentsWithBom,
}: {
  coverage: CoverageFacets
  /** Spec 073 FR-026: BOM coverage line — passed only under `componentBom`. */
  componentsWithBom?: { withBom: number; active: number }
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Catalog completeness</CardTitle>
        <CardDescription>Active products meeting each facet.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {FACETS.map((f) => {
          const ratio = coverage[f.key]
          return (
            <div key={f.key} className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-sm">
                <span>{f.label}</span>
                <span className="tabular font-medium">{ratioText(ratio)}</span>
              </div>
              {ratio.d > 0 ? <Progress value={(ratio.n / ratio.d) * 100} aria-label={f.label} /> : null}
            </div>
          )
        })}
        {componentsWithBom ? (
          <p className="border-t pt-3 text-sm text-muted-foreground">
            {componentsWithBom.active === 0 ? (
              "Components with a bill of materials: no eligible records"
            ) : (
              <>
                <Link to={ux("/components?bom=has&lifecycle=ACTIVE")} className="font-medium text-primary hover:underline">
                  {componentsWithBom.withBom}
                </Link>{" "}
                of {componentsWithBom.active} components have a bill of materials
              </>
            )}
          </p>
        ) : null}
      </CardContent>
      <CardFooter>
        <Link to={ux("/products?missing=incomplete")} className="text-sm font-medium text-primary underline-offset-4 hover:underline">
          Review incomplete products
        </Link>
      </CardFooter>
    </Card>
  )
}
