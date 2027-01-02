import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, cleanup, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/ux/components/ui/tooltip";
import { UxImportersPage } from "@/ux/app/importers/index";
import { UxIndexPage } from "@/ux/app/index";
import { UxProductDetailPage } from "@/ux/app/products/$slug";

/**
 * Spec 117: which reads each role actually sends. Only the HTTP client is
 * faked, so the real hooks decide what is requested.
 */

const state = {
  role: "VIEWER",
  requests: [] as string[],
  fail: new Set<string>(),
};

const pageOf = (data: unknown[], page = 1, hasNext = false) => ({
  data,
  pagination: { page, pageSize: 100, total: data.length, pageCount: 1, hasNext },
});

const suggestion = (id: string) => ({ id, productId: "p1" });

vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  api: vi.fn(async (path: string) => {
    state.requests.push(path);
    const route = path.split("?")[0]!;
    if (state.fail.has(route)) throw { code: "INTERNAL_ERROR", message: "boom" };
    if (route === "/auth/session") {
      return { user: { id: "u1", username: "u", displayName: "U", role: state.role } };
    }
    if (route === "/credentials") {
      if (state.role !== "ADMIN") throw { code: "FORBIDDEN", message: "Forbidden" };
      return pageOf([{ id: "c1", label: "org-token" }]);
    }
    if (route === "/importer-configs") {
      return pageOf([
        {
          id: "cfg1",
          importerName: "github",
          label: "org-scan",
          scope: {},
          schedule: null,
          enabled: true,
          credentialIds: ["c1"],
          agent: null,
          agentIncompatible: false,
          secretRefsDeprecated: false,
        },
      ]);
    }
    if (route === "/dashboard/summary") {
      return { products: {}, components: {}, instances: {}, lastRuns: [] };
    }
    if (route === "/dashboard/attention") return { ...pageOf([]), importerIssues: 0 };
    if (route === "/dashboard/gaps") return { coverage: { components: {} }, freshness: {} };
    if (route === "/audit/activity") return pageOf([]);
    if (route === "/suggestions") {
      const page = Number(new URLSearchParams(path.split("?")[1]).get("page"));
      return page === 1
        ? pageOf([suggestion("s1")], 1, true)
        : pageOf([suggestion("s2")], 2);
    }
    if (route === "/settings/importer-policy") {
      return { policy: { requireOpenshiftTarget: false } };
    }
    if (route.endsWith("/run-aggregates")) return { days: [] };
    throw { code: "NOT_FOUND", message: path };
  }),
}));

vi.mock("@/ux/components/dashboard/attention-list", () => ({ AttentionList: () => null }));
vi.mock("@/ux/components/dashboard/coverage-card", () => ({ CoverageCard: () => null }));
vi.mock("@/ux/components/dashboard/freshness-card", () => ({ FreshnessCard: () => null }));
vi.mock("@/ux/components/dashboard/instance-health-card", () => ({ InstanceHealthCard: () => null }));
vi.mock("@/ux/components/dashboard/stat-grid", () => ({ StatGrid: () => null }));
vi.mock("@/api/mappers/dashboard", () => ({
  mapActivityItem: (x: unknown) => x,
  mapAttentionItem: (x: unknown) => x,
  mapCoverage: (x: unknown) => x,
}));

vi.mock("@/api/hooks/products", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/hooks/products")>()),
  useProduct: () => ({
    data: {
      product: { id: "p1" },
      counts: { components: 0 },
      components: { declared: [], inherited: [] },
      instances: { declared: [], inherited: [] },
      consumedBy: [],
    },
    isPending: false,
    error: null,
  }),
}));
vi.mock("@/api/hooks/components", () => ({ useAllComponents: () => ({ data: [] }) }));
vi.mock("@/ux/hooks/use-entity-history", () => ({
  usePagedEntityHistory: () => ({ data: undefined, pagination: undefined }),
}));
vi.mock("@/api/mappers/catalog", () => ({
  isDirectDep: () => false,
  mapDepComponent: (x: unknown) => x,
  mapProduct: (x: unknown) => x,
  mapProductTopology: () => ({}),
  mapRelatedProduct: (x: unknown) => x,
}));
vi.mock("@/api/mappers/suggestions", () => ({ mapSuggestion: (x: { id: string }) => x }));
vi.mock("@/ux/components/products/product-detail", () => ({
  ProductDetail: ({ suggestions }: { suggestions: { id: string }[] }) => (
    <div>suggestions: {suggestions.map((s) => s.id).join(",")}</div>
  ),
}));

function wrap(el: React.ReactElement, at = "/", path = "/") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[at]}>
        <TooltipProvider>
          <Routes>
            <Route path={path} element={el} />
          </Routes>
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const requested = (route: string) =>
  state.requests.some((r) => r.split("?")[0] === route);

beforeEach(() => {
  state.requests = [];
  state.fail.clear();
  state.role = "VIEWER";
});
afterEach(cleanup);

describe("importer list (spec 117)", () => {
  it.each(["VIEWER", "EDITOR"])("renders for %s without a credentials read", async (role) => {
    state.role = role;
    wrap(<UxImportersPage />);
    expect(await screen.findByRole("link", { name: "org-scan" })).toBeTruthy();
    await waitFor(() => expect(requested("/auth/session")).toBe(true));
    expect(requested("/credentials")).toBe(false);
    expect(screen.queryByText("None")).toBeNull();
  });

  it("shows the credential label to ADMIN", async () => {
    state.role = "ADMIN";
    wrap(<UxImportersPage />);
    expect(await screen.findByText("org-token")).toBeTruthy();
  });

  it("still surfaces a failed credentials read to ADMIN", async () => {
    state.role = "ADMIN";
    state.fail.add("/credentials");
    wrap(<UxImportersPage />);
    expect(await screen.findByText("boom")).toBeTruthy();
  });
});

describe("dashboard activity (spec 117)", () => {
  it.each(["VIEWER", "EDITOR"])("sends no activity read and shows no card for %s", async (role) => {
    state.role = role;
    wrap(<UxIndexPage />);
    await screen.findByText(/, U$/);
    await waitFor(() => expect(requested("/dashboard/summary")).toBe(true));
    expect(requested("/audit/activity")).toBe(false);
    expect(screen.queryByText("Recent activity")).toBeNull();
  });

  it("shows an empty feed to ADMIN", async () => {
    state.role = "ADMIN";
    wrap(<UxIndexPage />);
    expect(await screen.findByText("No activity yet.")).toBeTruthy();
  });

  it("shows a failed feed as an error, not as no activity", async () => {
    state.role = "ADMIN";
    state.fail.add("/audit/activity");
    wrap(<UxIndexPage />);
    expect(await screen.findByText("Activity could not be loaded.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /try again/i })).toBeTruthy();
    expect(screen.queryByText("No activity yet.")).toBeNull();
  });
});

describe("product suggestions (spec 117)", () => {
  it("asks for this product's suggestions and loads every page", async () => {
    wrap(<UxProductDetailPage />, "/products/x", "/products/:slug");
    expect(await screen.findByText("suggestions: s1,s2")).toBeTruthy();
    const asked = state.requests.filter((r) => r.startsWith("/suggestions"));
    expect(asked.length).toBe(2);
    expect(asked.every((r) => r.includes("productId=p1"))).toBe(true);
  });
});
