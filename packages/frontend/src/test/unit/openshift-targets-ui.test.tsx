import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { TooltipProvider } from "@/ux/components/ui/tooltip";
import {
  isSafeOpenshiftEndpoint,
  openshiftFormErrors,
} from "@/ux/components/admin/openshift-target-form";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const createMutate = vi.fn();
const testMutate = vi.fn();
const disableMutate = vi.fn();
const target = {
  id: "t1",
  kind: "OPENSHIFT" as const,
  targetId: "prod",
  label: "Prod cluster",
  description: null,
  profile: { endpoint: "https://api.prod.example.com:6443" },
  enabled: true,
  createdAt: "2026-12-18T00:00:00Z",
  updatedAt: "2026-12-18T00:00:00Z",
};

vi.mock("@/api/hooks/openshift-targets", async (orig) => {
  const actual = await orig<typeof import("@/api/hooks/openshift-targets")>();
  return {
    ...actual,
    useCreateOpenshiftTarget: () => ({ mutate: createMutate, isPending: false }),
    useOpenshiftTargets: () => ({
      isPending: false,
      error: null,
      data: {
        data: [target],
        pagination: { page: 1, pageSize: 25, total: 1, pageCount: 1, hasNext: false },
      },
    }),
    useOpenshiftTarget: () => ({
      isPending: false,
      error: null,
      data: { target, usage: { configCount: 1 } },
    }),
    useUpdateOpenshiftTarget: () => ({ mutate: vi.fn(), isPending: false }),
    useSetOpenshiftTargetEnabled: () => ({ mutate: disableMutate, isPending: false }),
    useDeleteOpenshiftTarget: () => ({ mutate: vi.fn(), isPending: false }),
    useTestOpenshiftTarget: () => ({ mutate: testMutate, isPending: false }),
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

describe("openshift target form validation", () => {
  it.each([
    ["https://api.c.example:6443", true],
    ["http://api.c.example", false],
    ["https://u:p@api.c.example", false],
    ["https://api.c.example?x=1", false],
    ["nope", false],
  ])("endpoint %s -> %s", (endpoint, ok) => {
    expect(isSafeOpenshiftEndpoint(endpoint)).toBe(ok);
  });
  it("requires id, label and a safe endpoint", () => {
    const errs = openshiftFormErrors({ targetId: " ", label: "", description: "", endpoint: "http://x" });
    expect(Object.keys(errs).sort()).toEqual(["label", "profile.endpoint", "targetId"]);
    expect(openshiftFormErrors({ targetId: "p", label: "P", description: "", endpoint: "https://a.example" })).toEqual({});
  });
});

describe("OpenShift targets list", () => {
  it("shows the kind switch and the cluster address", async () => {
    const { UxOpenshiftTargetsPage } = await import("@/ux/app/openshift-targets");
    render(wrap(<UxOpenshiftTargetsPage />));
    expect(screen.getByRole("link", { name: "Docker" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "OpenShift" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getAllByText("Prod cluster").length).toBeGreaterThan(0);
    expect(screen.getByText("https://api.prod.example.com:6443")).toBeTruthy();
  });
});

describe("New OpenShift target", () => {
  it("blocks an unsafe endpoint and posts the profile when valid", async () => {
    const { UxOpenshiftTargetNewPage } = await import("@/ux/app/openshift-targets/new");
    render(wrap(<UxOpenshiftTargetNewPage />));
    fireEvent.change(screen.getByLabelText(/Target ID/), { target: { value: "prod" } });
    fireEvent.change(screen.getByLabelText(/^Label/), { target: { value: "Prod" } });
    fireEvent.change(screen.getByLabelText(/Cluster API address/), { target: { value: "http://api.example" } });
    fireEvent.click(screen.getByRole("button", { name: "Create target" }));
    expect(createMutate).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Cluster API address/), { target: { value: "https://api.prod.example.com:6443" } });
    fireEvent.click(screen.getByRole("button", { name: "Create target" }));
    await waitFor(() => expect(createMutate).toHaveBeenCalledTimes(1));
    expect(createMutate.mock.calls[0]![0]).toEqual({
      targetId: "prod",
      label: "Prod",
      profile: { endpoint: "https://api.prod.example.com:6443" },
    });
  });
});

describe("OpenShift target detail", () => {
  it("shows usage, tests with a Hub config's credentials and lists only Hub configs", async () => {
    const { UxOpenshiftTargetDetailPage } = await import("@/ux/app/openshift-targets/$id");
    render(
      wrap(
        <Routes><Route path="/openshift-targets/:id" element={<UxOpenshiftTargetDetailPage />} /></Routes>,
        "/openshift-targets/t1",
      ),
    );
    expect(screen.getByText("1 importer configuration")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Prod import" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Agent import" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Test connection/ }));
    expect(testMutate).toHaveBeenCalledTimes(1);
    expect(testMutate.mock.calls[0]![0]).toBe("c1");
    // Route fields are read-only; only label/description are editable.
    expect(screen.queryByLabelText(/Cluster API address/)).toBeNull();
  });
});
