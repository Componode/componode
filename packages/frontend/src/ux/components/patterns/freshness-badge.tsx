import type { SourceFreshness } from "@componode/core"
import { RelativeTime } from "@/ux/components/patterns/primitives"
import { StatusBadge } from "@/ux/components/patterns/status-badge"
import { SOURCE_FRESHNESS_META } from "@/ux/lib/domain"

/** Derived freshness with the age of the last completed import (spec 119). */
export function FreshnessBadge({ freshness }: { freshness: SourceFreshness }) {
  return (
    <span className="inline-flex items-center gap-2">
      <StatusBadge {...SOURCE_FRESHNESS_META[freshness.state]} />
      {freshness.lastCompletedRunAt && (
        <RelativeTime iso={freshness.lastCompletedRunAt} className="text-xs text-muted-foreground" />
      )}
    </span>
  )
}
