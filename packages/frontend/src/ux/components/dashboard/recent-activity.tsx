import { Link } from "react-router-dom"
import { ActivityFeed } from "@/ux/components/patterns/activity-feed"
import { ErrorState } from "@/ux/components/patterns/states"
import { Button } from "@/ux/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/ux/components/ui/card"
import { errorMessage } from "@/ux/lib/api-state"
import { ux } from "@/ux/lib/paths"
import type { AuditEvent } from "@/ux/lib/view-types"

export function RecentActivity({
  events,
  error,
  onRetry,
}: {
  events: AuditEvent[]
  /** Set when the feed could not be read — a failure is not an empty feed. */
  error?: unknown
  onRetry: () => void
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent activity</CardTitle>
        <CardDescription>Changes by people and importers.</CardDescription>
        <CardAction>
          <Button variant="ghost" size="sm" asChild>
            <Link to={ux("/activity")}>View all</Link>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        {error ? (
          <ErrorState title="Activity could not be loaded." description={errorMessage(error)} onRetry={onRetry} />
        ) : events.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No activity yet.</p>
        ) : (
          <ActivityFeed events={events.slice(0, 5)} />
        )}
      </CardContent>
    </Card>
  )
}
