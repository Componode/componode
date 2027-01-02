import { AlertTriangleIcon, CircleAlertIcon } from "lucide-react"
import { Link } from "react-router-dom"
import { RelativeTime } from "@/ux/components/patterns/primitives"
import { Badge } from "@/ux/components/ui/badge"
import { Button } from "@/ux/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/ux/components/ui/card"
import { formatNumber } from "@/ux/lib/format"
import { ux } from "@/ux/lib/paths"
import type { AttentionEntry } from "@/ux/lib/view-types"
import { cn } from "@/ux/lib/utils"

/** Rows shared by the dashboard preview and the `/attention` worklist. */
export function AttentionRows({ items }: { items: AttentionEntry[] }) {
  return (
    <ul className="flex flex-col divide-y">
      {items.map((item) => {
        const Icon = item.tone === "destructive" ? CircleAlertIcon : AlertTriangleIcon
        const affected = item.affectedProducts
        return (
          <li key={item.key} className="relative flex items-start gap-3 px-6 py-3 transition-colors hover:bg-muted/50 focus-within:bg-muted/50">
            <span
              className={cn(
                "flex size-8 shrink-0 items-center justify-center rounded-md",
                item.tone === "destructive" ? "bg-destructive/10 text-destructive" : "bg-warning/15 text-warning",
              )}
            >
              <Icon className="size-4" aria-hidden="true" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                {/* Stretched link: the whole row opens the item. */}
                <Link to={ux(item.href)} className="truncate text-sm font-medium outline-none after:absolute after:inset-0 focus-visible:underline">
                  {item.label}
                </Link>
                {item.kindLabels.map((label) => (
                  <Badge key={label} variant="secondary">
                    {label}
                  </Badge>
                ))}
              </div>
              {item.detail ? <span className="truncate text-xs text-muted-foreground">{item.detail}</span> : null}
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                {item.countLabel ? <span className="tabular">{item.countLabel}</span> : null}
                {item.owner ? <span>{item.owner}</span> : null}
                {affected ? (
                  <span className="flex flex-wrap gap-1">
                    Affects
                    {affected.items.map((p) => (
                      <Link key={p.slug} to={ux(`/products/${p.slug}`)} className="relative z-10 font-medium text-primary hover:underline">
                        {p.name}
                      </Link>
                    ))}
                    {affected.more > 0 ? <span>+{affected.more} more</span> : null}
                  </span>
                ) : null}
              </div>
            </div>
            <RelativeTime iso={item.at} className="hidden text-xs text-muted-foreground sm:block" />
          </li>
        )
      })}
    </ul>
  )
}

/** Dashboard preview of the worklist, stating the total over all matches. */
export function AttentionList({ items, total }: { items: AttentionEntry[]; total: number }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Needs attention</CardTitle>
        <CardDescription>What is broken and which Digital Products it affects.</CardDescription>
        <CardAction>
          <Badge variant="secondary" className="tabular">
            {formatNumber(total)}
          </Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="border-t px-0">
        {items.length === 0 ? (
          <p className="px-6 py-8 text-center text-sm text-muted-foreground">Nothing needs attention right now.</p>
        ) : (
          <AttentionRows items={items} />
        )}
      </CardContent>
      {total > 0 ? (
        <CardFooter>
          <Button variant="ghost" size="sm" asChild>
            <Link to={ux("/attention")}>View all {formatNumber(total)}</Link>
          </Button>
        </CardFooter>
      ) : null}
    </Card>
  )
}
