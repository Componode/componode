import { PageContainer } from "@/ux/components/patterns/page-header"
import { Skeleton } from "@/ux/components/ui/skeleton"

/** Shown inside the shell while a page's code loads. */
export function PageFallback() {
  return (
    <PageContainer>
      <div role="status" aria-label="Loading page" className="flex flex-col gap-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-40 w-full" />
      </div>
    </PageContainer>
  )
}
