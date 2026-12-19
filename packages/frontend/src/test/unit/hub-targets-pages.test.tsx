import { describe, it, expect, vi, afterEach, beforeAll } from "vitest";
import { render, cleanup, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { TooltipProvider } from "@/ux/components/ui/tooltip";

// Spec 107 / ADR-139 — generic /targets pages (create with kind chooser,
// detail with usage + test) and the legacy per-kind path redirects.

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const createMutate = vi.fn();
const testMutate = vi.fn();
const KINDS = [
  { kind: "DOCKER", label: "Docker", importerName: "docker", testRequiresConfig: false, capabilities: { probe: true }, profileSchema: { anyOf: [{ type: "object" }] } },
  { kind: "OPENSHIFT", label: "OpenShift", importerName: "openshift", testRequiresConfig: true, capabilities: { probe: false }, profileSchema: { type: "object", required: ["endpoint"], properties: { endpoint: { type: "string", format: "uri", title: "Cluster API address" } } } },
  // Test-only kind: appears in the chooser with no frontend change.
  { kind: "TEST_FIXTURE", label: "Fixture hypervisor", importerName: "fixture-hypervisor", testRequiresConfig: false, capabilities: { probe: false }, profileSchema: { type: "object", required: ["host"], properties: { host: { type: "string" } } } },
];
const target = {
  id: "t1", kind: "OPENSHIFT", targetId: "prod", label: "Prod cluster", description: null,
  profile: { endpoint: "https://api.prod.example.com:6443" }, enabled: true,
  createdAt: "2026-12-18T00:00:00Z", updatedAt: "2026-12-18T00:00:00Z",
};

vi.mock("@/api/hooks/hub-targets", async (orig) => {
  const actual = await orig<typeof import("@/api/hooks/hub-targets")>();
  return {
    ...actual,
    useHubTargetKinds: () => ({ isPending: false, error: null, data: KINDS }),
    useCreateHubTarget: () => ({ mutate: createMutate, isPending: false }),
    useHubTarget: () => ({ isPending: false, error: null, data: { target, usage: { configCount: 1 } } }),
    useUpdateHubTarget: () => ({ mutate: vi.fn(), isPending: false }),
    useSetHubTargetEnabled: () => ({ mutate: vi.fn(), isPending: false }),
    useDeleteHubTarget: () => ({ mutate: vi.fn(), isPending: false }),
    useTestHubTarget: () => ({ mutate: testMutate, isPending: false }),
  };
});
vi.mock("@/api/hooks/importers", () => ({
  useAllImporterConfigs: () => ({
    data: [
      { id: "c1", importerName: "openshift", label: "Prod import", agentId: null, scope: { targetId: "prod" } },
      { id: "c2", importerName: "openshift", label: "Agent import", agentId: "a1", scope: { targetId: "prod" } },
    ],
  }),
}));
vi.mock("@/ux/components/app/app-header", () => ({ useLeafCrumb: () => undefined }));

const wrap = (ui: React.ReactNode, path = "/") => (
  <MemoryRouter initialEntries={[path]}>
    <TooltipProvider>{ui}</TooltipProvider>
  </MemoryRouter>
);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("New target page", () => {
  it("offers every registered kind, then generates the form for the chosen one", async () => {
    const { UxTargetNewPage } = await import("@/ux/app/targets/new");
    render(wrap(<UxTargetNewPage />, "/targets/new"));
    expect(screen.queryByLabelText(/Cluster API address/)).toBeNull();
    fireEvent.click(screen.getByRole("combobox", { name: /Kind/ }));
    expect(screen.getByRole("option", { name: "Fixture hypervisor" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "OpenShift" })).toBeTruthy();
  });

  it("posts kind + generated profile for a pre-selected kind and blocks invalid input", async () => {
    const { UxTargetNewPage } = await import("@/ux/app/targets/new");
    render(wrap(<UxTargetNewPage />, "/targets/new?kind=OPENSHIFT"));
    fireEvent.change(await screen.findByLabelText(/Target ID/), { target: { value: "prod" } });
    fireEvent.change(screen.getByLabelText(/^Label/), { target: { value: "Prod" } });
    fireEvent.click(screen.getByRole("button", { name: "Create target" }));
    expect(createMutate).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Cluster API address/), { target: { value: "https://api.prod.example.com:6443" } });
    fireEvent.click(screen.getByRole("button", { name: "Create target" }));
    await waitFor(() => expect(createMutate).toHaveBeenCalledTimes(1));
    expect(createMutate.mock.calls[0]![0]).toEqual({ kind: "OPENSHIFT", targetId: "prod", label: "Prod", profile: { endpoint: "https://api.prod.example.com:6443" } });
  });

  it("creates a fixture-kind target through the generated form (no kind-specific page)", async () => {
    const { UxTargetNewPage } = await import("@/ux/app/targets/new");
    render(wrap(<UxTargetNewPage />, "/targets/new?kind=TEST_FIXTURE"));
    fireEvent.change(await screen.findByLabelText(/Target ID/), { target: { value: "hv1" } });
    fireEvent.change(screen.getByLabelText(/^Label/), { target: { value: "HV" } });
    fireEvent.change(screen.getByLabelText(/^Host/), { target: { value: "pve.example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Create target" }));
    await waitFor(() => expect(createMutate).toHaveBeenCalledTimes(1));
    expect(createMutate.mock.calls[0]![0]).toMatchObject({ kind: "TEST_FIXTURE", targetId: "hv1", profile: { host: "pve.example.com" } });
  });

  it("uses the Docker override for kind DOCKER", async () => {
    const { UxTargetNewPage } = await import("@/ux/app/targets/new");
    render(wrap(<UxTargetNewPage />, "/targets/new?kind=DOCKER"));
    expect(await screen.findByLabelText(/Socket or pipe path/)).toBeTruthy();
  });
});

describe("Target detail page", () => {
  it("shows kind, usage, tests with a Hub config of the kind's importer, hides agent configs", async () => {
    const { UxTargetDetailPage } = await import("@/ux/app/targets/$id");
    render(wrap(<Routes><Route path="/targets/:id" element={<UxTargetDetailPage />} /></Routes>, "/targets/t1"));
    expect(screen.getByText("OpenShift")).toBeTruthy();
    expect(screen.getByText("1 importer configuration")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Prod import" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Agent import" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Test connection/ }));
    expect(testMutate).toHaveBeenCalledTimes(1);
    expect(testMutate.mock.calls[0]![0]).toBe("c1");
    expect(screen.queryByLabelText(/Cluster API address/)).toBeNull();
  });
});

describe("legacy per-kind paths", () => {
  let routes: unknown[];
  // The route table pulls in every page; load it once, outside the per-test timeout.
  beforeAll(async () => {
    routes = (await import("@/routes")).routes as unknown[];
  }, 60_000);

  function Probe() {
    const l = useLocation();
    return <div data-testid="loc">{l.pathname + l.search}</div>;
  }
  it.each([
    ["/docker-targets", "/targets?kind=DOCKER"],
    ["/docker-targets/new", "/targets/new?kind=DOCKER"],
    ["/docker-targets/abc", "/targets/abc"],
    ["/openshift-targets", "/targets?kind=OPENSHIFT"],
    ["/openshift-targets/new", "/targets/new?kind=OPENSHIFT"],
    ["/openshift-targets/xyz", "/targets/xyz"],
  ])("%s redirects to %s", async (from, to) => {
    // Find the redirecting child routes without mounting the whole app shell.
    const flat: Array<{ path?: string; element?: React.ReactNode }> = [];
    const walk = (rs: Array<{ path?: string; element?: React.ReactNode; children?: unknown[] }>) => {
      for (const r of rs) {
        flat.push(r);
        if (r.children) walk(r.children as never);
      }
    };
    walk(routes as never);
    const matches = flat.filter((r) => r.path && from.slice(1).replace(/\/[^/]+$/, (m) => (/^\/(new)$/.test(m) ? m : "/:id")) === r.path);
    const route = matches[0];
    expect(route, `route for ${from}`).toBeTruthy();
    render(
      <MemoryRouter initialEntries={[from]}>
        <Routes>
          <Route path={`/${route!.path}`} element={route!.element} />
          <Route path="*" element={<Probe />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByTestId("loc").textContent).toBe(to);
  });
});
