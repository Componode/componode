import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, cleanup, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/ux/components/ui/tooltip";
import { SidebarProvider } from "@/ux/components/ui/sidebar";
import { AppSidebar } from "@/ux/components/app/app-sidebar";
import { CommandMenuProvider } from "@/ux/components/app/command-menu";
import { SessionProvider } from "@/ux/components/app/session-context";
import { UxIndexPage } from "@/ux/app/index";
import { UxImportersPage } from "@/ux/app/importers/index";
import { UxProductDetailPage } from "@/ux/app/products/$slug";

/**
 * Spec 119 FR-015/FR-017: every request a bounded surface sends, recorded at
 * the HTTP client. Each page reports `hasNext`, so a sweep shows up as a
 * second request, and rows outnumber a page.
 */

const state = { role: "ADMIN", requests: [] as string[], rows: 5 };

const pageOf = (data: unknown[], total = data.length) => ({
  data,
  pagination: { page: 1, pageSize: 25, total, pageCount: Math.ceil(total / 25), hasNext: total > data.length },
});

const config = (n: number) => ({
  id: `cfg${n}`, importerName: "github", label: `scan-${n}`, scope: {}, schedule: null,
  enabled: true, credentialIds: ["c1"], credentials: [{ id: "c1", label: "org-token" }],
  agentId: null, agent: null, agentIncompatible: false, secretRefsDeprecated: false,
  lastRun: null, runHistory: [], freshness: null,
});

const product = {
  product: {
    id: "p1", name: "Shop", slug: "shop", type: "BUSINESS_CAPABILITY", lifecycle: "ACTIVE",
    links: [], tags: [], completeness: { owner: true, dependencies: true, description: true },
    createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
  },
  composedBy: [], composes: [], consumesFrom: [], consumedBy: [], dependsOnGroups: [],
  components: {
    declared: [
      {
        id: "c1", name: "svc", slug: "svc", category: "REPOSITORY", lifecycle: "ACTIVE",
        provider: "GITHUB", resourceType: "repo", instanceCount: 7,
        componentGroups: [{ name: "Edge" }], lastSeenAt: null, sources: [{ kind: "DIRECT" }],
      },
    ],
    inherited: [],
  },
  instances: { declared: [], inherited: [] },
  counts: { composedBy: 0, composes: 0, components: 1, instances: 0 },
  health: null,
};

vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  api: vi.fn(async (path: string) => {
    state.requests.push(path);
    const route = path.split("?")[0]!;
    if (route === "/auth/session") {
      return { user: { id: "u1", username: "u", displayName: "U", role: state.role } };
    }
    if (route === "/importer-configs") {
      return pageOf(Array.from({ length: Math.min(state.rows, 25) }, (_, n) => config(n)), state.rows);
    }
    if (route === "/settings/importer-policy") return { policy: { requireOpenshiftTarget: false } };
    if (route === "/products/shop") return product;
    if (route === "/suggestions") return pageOf([], 0);
    if (route === "/agents") return pageOf([{ id: "a1", status: "OFFLINE" }], 3);
    if (route === "/dashboard/attention") return { ...pageOf([], state.rows), importerIssues: 0 };
    throw { code: "NOT_FOUND", message: path };
  }),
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

const routeOf = (r: string) => r.split("?")[0]!;
const routes = () => state.requests.map(routeOf).sort();
const settle = () => new Promise((r) => setTimeout(r, 50));

beforeEach(() => {
  state.requests = [];
  state.role = "ADMIN";
  state.rows = 5;
});
afterEach(cleanup);

describe("importer list", () => {
  it.each([5, 500])("sends the same reads for %i configs", async (rows) => {
    state.rows = rows;
    wrap(<UxImportersPage />);
    await screen.findByRole("link", { name: "scan-0" });
    await settle();
    // No dashboard, credential-list or per-row read, and one page only.
    expect(routes()).toEqual(["/auth/session", "/importer-configs", "/settings/importer-policy"]);
    // The credential line comes with the row.
    expect(screen.getAllByText("org-token").length).toBeGreaterThan(0);
  });
});

describe("product detail", () => {
  const page = (at: string) => wrap(<UxProductDetailPage />, at, "/products/:slug");

  it("reads only the product on the overview tab", async () => {
    page("/products/shop");
    await screen.findByRole("heading", { name: "Shop" });
    await settle();
    expect(routes().filter((r) => r !== "/auth/session")).toEqual(["/products/shop"]);
  });

  it("fills the component inventory from the product read", async () => {
    page("/products/shop?tab=components");
    // By text, not role: role queries are very slow on this large page.
    const row = (await screen.findByText("svc")).closest("tr")!;
    // Provider mark and instance count, neither of which the ref had before.
    expect(row.textContent).toContain("GH");
    expect(row.textContent).toContain("7");
    await settle();
    expect(routes()).not.toContain("/components");
    expect(routes()).not.toContain("/suggestions");
  });

  it("reads suggestions when the dependencies tab opens", async () => {
    page("/products/shop");
    await screen.findByRole("heading", { name: "Shop" });
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Dependencies" }), { button: 0 });
    await waitFor(() => expect(routes()).toContain("/suggestions"));
    expect(routes().some((r) => r.startsWith("/audit/"))).toBe(false);
  });

  it("reads history when the activity tab opens", async () => {
    page("/products/shop?tab=activity");
    await waitFor(() => expect(routes()).toContain("/audit/entities/digital_product/p1"));
    expect(routes()).not.toContain("/suggestions");
  });
});

describe("sidebar badges", () => {
  it("counts with one single-row read each", async () => {
    wrap(
      <SessionProvider>
        <CommandMenuProvider>
          <SidebarProvider>
            <AppSidebar />
          </SidebarProvider>
        </CommandMenuProvider>
      </SessionProvider>,
    );
    expect(await screen.findByText("3")).toBeTruthy();
    await settle();
    const agents = state.requests.filter((r) => routeOf(r) === "/agents");
    expect(agents).toEqual(["/agents?pageSize=1&status=OFFLINE%2CNEVER_CONNECTED"]);
    const suggestions = state.requests.filter((r) => routeOf(r) === "/suggestions");
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]).toContain("pageSize=1");
  });
});

describe("dashboard", () => {
  it("reads one bounded page per panel", async () => {
    state.rows = 500;
    wrap(<UxIndexPage />);
    await waitFor(() => expect(routes()).toContain("/audit/activity"));
    await settle();
    expect(routes()).toEqual([
      "/audit/activity",
      "/auth/session",
      "/dashboard/attention",
      "/dashboard/gaps",
      "/dashboard/summary",
    ]);
  });
});
