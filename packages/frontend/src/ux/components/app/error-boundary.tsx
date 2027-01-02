import { Component, type ErrorInfo, type ReactNode } from "react"
import { ErrorState } from "@/ux/components/patterns/states"
import { cn } from "@/ux/lib/utils"

interface Props {
  children: ReactNode
  className?: string
  /** A change clears the error, e.g. the pathname when navigating away. */
  resetKey?: string
}

/** Catches render errors, including a page chunk that failed to load. */
export class ErrorBoundary extends Component<Props, { hasError: boolean }> {
  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Uncaught render error:", error, info)
  }

  componentDidUpdate(previous: Props): void {
    if (this.state.hasError && previous.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false })
    }
  }

  // A reload, not a re-render: a rejected lazy import stays rejected.
  handleRetry = (): void => {
    this.setState({ hasError: false })
    window.location.reload()
  }

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children
    return (
      <div className={cn("flex items-center justify-center p-6", this.props.className)} role="alert">
        <ErrorState
          title="Something went wrong"
          description="An unexpected error occurred. Try again — if it persists, check the hub logs."
          onRetry={this.handleRetry}
        />
      </div>
    )
  }
}
