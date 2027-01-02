import type * as React from "react"
import { ErrorState, ForbiddenState } from "@/ux/components/patterns/states"
import { Alert, AlertDescription } from "@/ux/components/ui/alert"
import { Button } from "@/ux/components/ui/button"
import { errorMessage, isForbidden } from "@/ux/lib/api-state"

interface PanelQuery<T> {
  data: T | undefined
  error: unknown
  isPending: boolean
  refetch: () => unknown
}

/** Shown above data that a failed background refresh left in place. */
export function RefreshFailed({ title, onRetry }: { title: string; onRetry: () => void }) {
  return (
    <Alert>
      <AlertDescription className="flex items-center justify-between gap-3">
        {title} could not be refreshed. Showing the last result.
        <Button variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      </AlertDescription>
    </Alert>
  )
}

/**
 * One independently loaded region: its own loading, error and no-access
 * states (spec 119 FR-002). A failed refresh keeps the last result.
 */
export function Panel<T>({
  title,
  query,
  skeleton,
  children,
}: {
  title: string
  query: PanelQuery<T>
  skeleton: React.ReactNode
  children: (data: T) => React.ReactNode
}) {
  if (isForbidden(query.error)) return <ForbiddenState />
  if (query.data !== undefined) {
    return (
      <div className="flex flex-col gap-2">
        {query.error ? <RefreshFailed title={title} onRetry={() => void query.refetch()} /> : null}
        {children(query.data)}
      </div>
    )
  }
  if (query.isPending) return <>{skeleton}</>
  return (
    <ErrorState
      title={`${title} could not be loaded.`}
      description={errorMessage(query.error)}
      onRetry={() => void query.refetch()}
    />
  )
}
