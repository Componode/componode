import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, cleanup, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/ux/components/ui/tooltip";
import { UxIndexPage } from "@/ux/app/index";

/**
 * Spec 119 US1/US2: panel order, independent panel states, list-matching
 * links and ratios. Only the HTTP client is faked.
 */

const state = {
  role: "ADMIN",
  requests: [] as string[],
  fail: new Map<string, { code: string; message: string }>(),
  attention: [] as unknown[],
  total: 0,
  importerIssues: 0,
  coverageTotal: 10,
};

const item = {
  key: "component:c1",
  kind: "INSTANCE_ERROR",
  kinds: ["INSTANCE_ERROR", "SUNSET_OVERDUE_COMPONENT"],
  label: "payments-db",
  detail: "2 instances in ERROR",
  href: "/components/payments-db",
  at: "2027-01-01T00:00:00Z",
  failureCount: 2,
  owner: { type: "TEAM", name: "Core Team" },
  affectedProducts: {
    total: 4,
    items: [
      { name: "Alpha", slug: "alpha" },
      { name: "Bravo", slug: "bravo" },
      { name: "Charlie", slug: "charlie" },
    ],
  },
};

const summary = {
  products: { total: 12, byType: {} },
  components: { total: 40, libraries: 7 },
  instances: { total: 55, byStatus: { RUNNING: 50, STOPPED: 3, ERROR: 2 }, gone: 9 },
  deltas: { products: 1, components: 2, instances: 3 },
  activeImporters: 4,
  lastImportAt: null,
  lastRuns: [],
};

const gaps = () => ({
  coverage: {
    components: { active: 40, wired: 10, wiredPct: 25, withBom: 5 },
    products: {
      total: state.coverageTotal,
      missingOwner: state.coverageTotal ? 2 : 0,
      missingDescription: 0,
      missingDependencies: state.coverageTotal ? 5 : 0,
    },
  },
  freshness: {
    sources: { FRESH: 3, STALE: 2, UNSCHEDULED: 1, NEVER_IMPORTED: 0, UNMONITORED: 0 },
    neverImportedConfigs: 6,
  },
});

vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  api: vi.fn(async (path: string) => {
    state.requests.push(path);
    const route = path.split("?")[0]!;
    const failure = state.fail.get(route);
    if (failure) throw failure;
    if (route === "/auth/session") {
      return { user: { id: "u1", username: "u", displayName: "U", role: state.role } };
    }
    if (route === "/dashboard/attention") {
      return {
        data: state.attention,
        pagination: { page: 1, pageSize: 10, total: state.total, pageCount: 1, hasNext: false },
        importerIssues: state.importerIssues,
      };
    }
    if (route === "/dashboard/summary") return summary;
    if (route === "/dashboard/gaps") return gaps();
    if (route === "/audit/activity") {
      return { data: [], pagination: { page: 1, pageSize: 5, total: 0, pageCount: 0, hasNext: false } };
    }
    throw { code: "NOT_FOUND", message: path };
  }),
}));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <TooltipProvider>
          <UxIndexPage />
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

const href = (name: RegExp | string) => screen.getByRole("link", { name }).getAttribute("href");
const loaded = async () => {
  await screen.findByText("payments-db");
  await screen.findByText("Catalog completeness");
  await screen.findByRole("region", { name: "Catalog totals" });
};

beforeEach(() => {
  state.role = "ADMIN";
  state.requests = [];
  state.fail.clear();
  state.attention = [item];
  state.total = 35;
  state.importerIssues = 2;
  state.coverageTotal = 10;
});
afterEach(cleanup);

describe("dashboard (spec 119)", () => {
  it("leads with attention, then catalog gaps, then inventory", async () => {
    renderPage();
    await loaded();
    const order = ["Needs attention", "Catalog completeness", "Products"].map((t) =>
      screen.getByText(t),
    );
    for (let i = 1; i < order.length; i++) {
      expect(
        order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
    expect(screen.queryByText(/since your last visit/i)).toBeNull();
  });

  it("shows count, owner, affected products, the true total and View all", async () => {
    renderPage();
    await loaded();
    expect(screen.getByText("2 instances in error")).toBeTruthy();
    expect(screen.getByText("Team Core Team")).toBeTruthy();
    expect(href("Alpha")).toBe("/products/alpha");
    expect(screen.getByText("+1 more")).toBeTruthy();
    expect(screen.getByText("35")).toBeTruthy();
    expect(href(/view all 35/i)).toBe("/attention");
    expect(href("payments-db")).toBe("/components/payments-db");
    expect(state.requests).toContain("/dashboard/attention?pageSize=10");
  });

  it("links each count to a list with the same population", async () => {
    renderPage();
    await loaded();
    expect(href("Products")).toBe("/products");
    expect(href("Components")).toBe("/components?lifecycle=ACTIVE");
    expect(href(/7 libraries/)).toBe("/components?category=LIBRARY&lifecycle=ACTIVE");
    expect(href("Active importers")).toBe("/importers?enabled=true");
    expect(href(/2 need attention/)).toBe(
      "/attention?kind=FAILED_RUN,STALE_SOURCE,OFFLINE_AGENT",
    );
    expect(screen.queryByRole("link", { name: "Instances" })).toBeNull();
    expect(screen.getByText("9 gone, not counted")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /gone/i })).toBeNull();
  });

  it("reads no importer config list", async () => {
    renderPage();
    await loaded();
    expect(state.requests.some((r) => r.startsWith("/importer-configs"))).toBe(false);
  });

  it("shows ratios as n of d, and no eligible records for an empty denominator", async () => {
    renderPage();
    await loaded();
    expect(screen.getByText("8 of 10")).toBeTruthy();
    expect(screen.getByText("5 of 10")).toBeTruthy();
    cleanup();
    state.coverageTotal = 0;
    renderPage();
    await loaded();
    expect(screen.getAllByText("no eligible records")).toHaveLength(3);
    expect(screen.queryByText("0%")).toBeNull();
    expect(screen.queryByText("100%")).toBeNull();
  });

  it("shows freshness counts", async () => {
    renderPage();
    await loaded();
    expect(screen.getByText("Import freshness")).toBeTruthy();
    expect(screen.getByText("Stale").parentElement!.textContent).toContain("2");
    expect(screen.getByText("Importers never imported").parentElement!.textContent).toContain("6");
  });

  it("keeps the other panels when attention fails, and claims nothing healthy", async () => {
    state.fail.set("/dashboard/attention", { code: "INTERNAL_ERROR", message: "boom" });
    state.importerIssues = 0;
    renderPage();
    expect(await screen.findByText("Needs attention could not be loaded.")).toBeTruthy();
    expect(await screen.findByText("Catalog completeness")).toBeTruthy();
    expect(await screen.findByRole("region", { name: "Catalog totals" })).toBeTruthy();
    expect(screen.queryByText("All healthy")).toBeNull();
    expect(screen.queryByText(/nothing needs attention/i)).toBeNull();
    expect(screen.getByRole("button", { name: /try again/i })).toBeTruthy();
  });

  it.each([
    "/dashboard/attention",
    "/dashboard/gaps",
    "/dashboard/summary",
  ])("shows a no-access state for a forbidden %s", async (route) => {
    state.fail.set(route, { code: "AUTH_FORBIDDEN", message: "Forbidden" });
    renderPage();
    expect(await screen.findByText(/don't have access/i)).toBeTruthy();
    expect(screen.queryByText("All healthy")).toBeNull();
  });

  it.each([
    ["/dashboard/gaps", "Catalog gaps could not be loaded."],
    ["/dashboard/summary", "Inventory could not be loaded."],
  ])("isolates a failed %s", async (route, message) => {
    state.fail.set(route, { code: "INTERNAL_ERROR", message: "boom" });
    renderPage();
    expect(await screen.findByText(message)).toBeTruthy();
    expect(await screen.findByText("payments-db")).toBeTruthy();
  });

  it("says nothing needs attention only after a successful empty read", async () => {
    state.attention = [];
    state.total = 0;
    state.importerIssues = 0;
    renderPage();
    expect(await screen.findByText("Nothing needs attention right now.")).toBeTruthy();
    expect(await screen.findByText("All healthy")).toBeTruthy();
  });

  it("keeps the last result and offers retry when a refresh fails", async () => {
    const client = renderPage();
    await loaded();
    state.fail.set("/dashboard/attention", { code: "INTERNAL_ERROR", message: "boom" });
    await client.refetchQueries({ queryKey: ["dashboard", "attention"] });
    expect(await screen.findByText(/could not be refreshed/i)).toBeTruthy();
    expect(screen.getByText("payments-db")).toBeTruthy();
    expect(screen.queryByText("All healthy")).toBeNull();
    expect(screen.queryByText(/need attention$/)).toBeNull();
    state.fail.clear();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    await waitFor(() => expect(screen.queryByText(/could not be refreshed/i)).toBeNull());
  });

  it("offers write actions to editors only", async () => {
    state.role = "VIEWER";
    renderPage();
    await loaded();
    expect(screen.queryByRole("link", { name: /new product/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /run import/i })).toBeNull();
  });
});
