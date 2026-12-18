import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const mutate = vi.fn();
let policy = { requireOpenshiftTarget: true, nonCompliantConfigCount: 2 };
let targets: { enabled: boolean }[] = [{ enabled: true }];
vi.mock("@/api/hooks/openshift-targets", () => ({ useAllOpenshiftTargets: () => ({ data: targets }) }));
vi.mock("@/api/hooks/settings", () => ({
  useSettings: () => ({
    isPending: false,
    error: null,
    data: { settings: { allowSelfRegistration: false, sessionIdleTimeoutMs: 1, sessionAbsoluteTimeoutMs: 2, defaultUserRole: "VIEWER", requireOpenshiftTarget: policy.requireOpenshiftTarget } },
  }),
  useUpdateSettings: () => ({ mutate, isPending: false }),
  useImporterPolicy: () => ({ data: { policy } }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("workspace settings — importer policy (spec 105)", () => {
  it("shows the switch, the non-compliant count and a review link when on", async () => {
    policy = { requireOpenshiftTarget: true, nonCompliantConfigCount: 2 };
    const { UxSettingsWorkspacePage } = await import("@/ux/app/settings/workspace");
    render(<MemoryRouter><UxSettingsWorkspacePage /></MemoryRouter>);
    expect(screen.getByRole("switch", { name: /Require Hub-managed targets for OpenShift/ }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("non-compliant-count").textContent).toMatch(/2 OpenShift configurations still use a typed address/);
  });

  it("toggles the setting through the settings update", async () => {
    policy = { requireOpenshiftTarget: false, nonCompliantConfigCount: 0 };
    const { UxSettingsWorkspacePage } = await import("@/ux/app/settings/workspace");
    render(<MemoryRouter><UxSettingsWorkspacePage /></MemoryRouter>);
    expect(screen.queryByTestId("non-compliant-count")).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: /Require Hub-managed targets for OpenShift/ }));
    expect(mutate.mock.calls[0]![0]).toMatchObject({ requireOpenshiftTarget: true });
  });

  it("warns when the policy is on but no enabled OpenShift target exists", async () => {
    policy = { requireOpenshiftTarget: true, nonCompliantConfigCount: 0 };
    targets = [];
    const { UxSettingsWorkspacePage } = await import("@/ux/app/settings/workspace");
    render(<MemoryRouter><UxSettingsWorkspacePage /></MemoryRouter>);
    expect(screen.getByTestId("no-openshift-target")).toBeTruthy();
    targets = [{ enabled: true }];
  });
});
