import {
  QueryClient,
  QueryClientProvider,
  QueryCache,
  MutationCache,
} from "@tanstack/react-query";
import { RouterProvider, createBrowserRouter } from "react-router-dom";
import { toast } from "sonner";
import { routes } from "./routes";
import { ThemeProvider } from "@/ux/components/app/theme-provider";
import { Toaster } from "@/ux/components/ui/sonner";
import { TooltipProvider } from "@/ux/components/ui/tooltip";
import { ErrorBoundary } from "@/ux/components/app/error-boundary";
import { UxPrefsSync } from "@/ux/lib/prefs";
import { isForbidden } from "@/ux/lib/api-state";
import type { ApiError } from "@/api/client";

// Global default error UX per ADR-072: 401 → login redirect, 403 → permission
// toast, 429 → rate-limit toast, 500 → generic toast. Mutations that need
// inline field errors (422) handle their own onError.
export function handleGlobalError(error: unknown) {
  const err = error as ApiError & { status?: number };
  if (err?.code === "AUTH_NO_SESSION") {
    if (window.location.pathname !== "/login") {
      window.location.assign("/login");
    }
    return;
  }
  if (isForbidden(err)) {
    toast.error("You don't have permission to do that.");
    return;
  }
  if (err?.code === "RATE_LIMITED") {
    toast.warning("Rate limited — retrying shortly.");
    return;
  }
  // 422 field errors are handled locally by form mutations.
  if (err?.code === "VALIDATION_FAILED") return;
  toast.error("Something went wrong. Please try again.");
}

export function createQueryClient() {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: handleGlobalError }),
    mutationCache: new MutationCache({
      onError: handleGlobalError,
      // Dashboard figures derive from almost every entity (spec 119), so any
      // write may move them. Not awaited: the mutation is already done.
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: ["dashboard"] });
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  });
  return client;
}

const queryClient = createQueryClient();

const router = createBrowserRouter(routes);

export function App() {
  return (
    <ErrorBoundary className="min-h-screen bg-background">
      <UxPrefsSync />
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
        <QueryClientProvider client={queryClient}>
          <TooltipProvider><RouterProvider router={router} /></TooltipProvider>
          <Toaster richColors={false} position="bottom-right" />
        </QueryClientProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
