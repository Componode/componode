import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TooltipProvider } from "@/ux/components/ui/tooltip";

// Spec 104 FR-006 — combined list of every Hub target kind.
const useHubTargets = vi.fn();
vi.mock("@/api/hooks/hub-targets", async (orig) => {
  const actual = await orig<typeof import("@/api/hooks/hub-targets")>();
  return {
    ...actual,
    useHubTargets: (...a: unknown[]) => useHubTargets(...a),
    useHubTargetKinds: () => ({
      data: [
        { kind: "DOCKER", label: "Docker", importerName: "docker", testRequiresConfig: false, capabilities: { probe: true }, profileSchema: null },
        { kind: "OPENSHIFT", label: "OpenShift", importerName: "openshift", testRequiresConfig: true, capabilities: { probe: false }, profileSchema: null },
      ],
    }),
  };
});

const base = { description: null, enabled: true, createdAt: "2026-12-18T00:00:00Z", updatedAt: "2026-12-18T00:00:00Z" };
const rows = [
  { ...base, id: "d1", kind: "DOCKER", targetId: "dk-1", label: "Local docker", profile: { transport: "socket", path: "/var/run/docker.sock" } },
  { ...base, id: "o1", kind: "OPENSHIFT", targetId: "os-1", label: "Prod cluster", enabled: false, profile: { endpoint: "https://api.prod.example.com:6443" } },
];

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("combined targets list", () => {
  it("shows both kinds with their route and links to the generic detail page", async () => {
    useHubTargets.mockReturnValue({
      isPending: false,
      error: null,
      data: { data: rows, pagination: { page: 1, pageSize: 25, total: 2, pageCount: 1, hasNext: false } },
    });
    const { UxTargetsPage } = await import("@/ux/app/targets");
    render(
      <MemoryRouter initialEntries={["/targets"]}>
        <TooltipProvider><UxTargetsPage /></TooltipProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText("Local docker").closest("a")?.getAttribute("href")).toContain("/targets/d1");
    expect(screen.getByText("Prod cluster").closest("a")?.getAttribute("href")).toContain("/targets/o1");
    expect(screen.getByText("https://api.prod.example.com:6443")).toBeTruthy();
    expect(screen.getByText("socket")).toBeTruthy();
    expect(screen.getByText("Disabled")).toBeTruthy();
  });

  it("passes the kind filter from the URL to the API", async () => {
    useHubTargets.mockReturnValue({
      isPending: false,
      error: null,
      data: { data: [rows[1]], pagination: { page: 1, pageSize: 25, total: 1, pageCount: 1, hasNext: false } },
    });
    const { UxTargetsPage } = await import("@/ux/app/targets");
    render(
      <MemoryRouter initialEntries={["/targets?kind=OPENSHIFT"]}>
        <TooltipProvider><UxTargetsPage /></TooltipProvider>
      </MemoryRouter>,
    );
    expect(useHubTargets).toHaveBeenCalledWith(expect.objectContaining({ kind: "OPENSHIFT" }));
  });
});
