import { useState } from "react";
import { Suspense } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { ErrorBoundary } from "@/ux/components/app/error-boundary";
import { PageFallback } from "@/ux/components/app/page-fallback";
import { AppHeader, CrumbLabelsProvider } from "@/ux/components/app/app-header";
import { AppSidebar } from "@/ux/components/app/app-sidebar";
import { CommandMenuProvider } from "@/ux/components/app/command-menu";
import { SessionProvider } from "@/ux/components/app/session-context";
import { SidebarInset, SidebarProvider } from "@/ux/components/ui/sidebar";

const SIDEBAR_KEY = "ux_sidebar_state";

// Application shell for the v1.1.0 UX baseline (spec 029): the ported
// prototype app shell mounted at / inside the app-level .ux-root token scope.
export function UxShell() {
  const { pathname } = useLocation();
  // Controlled: passing onOpenChange alone would suppress the provider's
  // internal state (stock shadcn sidebar semantics).
  const [sidebarOpen, setSidebarOpen] = useState(
    () => sessionStorage.getItem(SIDEBAR_KEY) !== "false",
  );
  return (
    <>
      <SessionProvider>
        <CommandMenuProvider>
          <SidebarProvider
            open={sidebarOpen}
            onOpenChange={(open) => {
              setSidebarOpen(open);
              sessionStorage.setItem(SIDEBAR_KEY, String(open));
            }}
          >
            <AppSidebar />
            <SidebarInset className="min-w-0">
              <CrumbLabelsProvider>
                <AppHeader />
                <main id="main" className="min-w-0 flex-1">
                  <ErrorBoundary resetKey={pathname}>
                    <Suspense fallback={<PageFallback />}>
                      <Outlet />
                    </Suspense>
                  </ErrorBoundary>
                </main>
              </CrumbLabelsProvider>
            </SidebarInset>
          </SidebarProvider>
        </CommandMenuProvider>
      </SessionProvider>
    </>
  );
}
