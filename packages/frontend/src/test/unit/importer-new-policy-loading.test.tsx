import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// Spec 105 FR-014: the form must not render in "policy off" mode while the
// policy is still loading, and a failed policy read must never block it.
const ok = (data: unknown) => ({ isPending: false, isLoading: false, error: null, data });
let policyState: { isPending: boolean; isLoading: boolean; error: unknown; data: unknown } = ok(undefined);

let role = "ADMIN";
const policyHook = vi.fn((enabled?: boolean) => (enabled === undefined ? policyState : policyState));
vi.mock("@/api/hooks/auth", () => ({ useSession: () => ({ data: { role } }) }));
vi.mock("@/api/hooks/agents", () => ({ useAllAgents: () => ok([]) }));
vi.mock("@/api/hooks/credentials", () => ({ useCredentials: () => ok({ credentials: [] }) }));
vi.mock("@/api/hooks/importers", () => ({ useImporters: () => ok({ importers: [] }) }));
vi.mock("@/api/hooks/docker-targets", () => ({ useAllDockerTargets: () => ok([]) }));
vi.mock("@/api/hooks/openshift-targets", () => ({ useAllOpenshiftTargets: () => ok([]) }));
vi.mock("@/api/hooks/settings", () => ({ useImporterPolicy: (enabled?: boolean) => policyHook(enabled) }));
vi.mock("@/ux/components/importers/importer-form", () => ({
  ImporterForm: (p: { requireOpenshiftTarget?: boolean }) => <div data-testid="form">{String(p.requireOpenshiftTarget)}</div>,
}));

afterEach(() => {
  cleanup();
  role = "ADMIN";
  policyHook.mockClear();
});

describe("UxImporterNewPage — policy loading (spec 105)", () => {
  it("shows a skeleton, not the form, while the policy loads", async () => {
    policyState = { isPending: true, isLoading: true, error: null, data: undefined };
    const { UxImporterNewPage } = await import("@/ux/app/importers/new");
    render(<MemoryRouter><UxImporterNewPage /></MemoryRouter>);
    expect(screen.queryByTestId("form")).toBeNull();
  });

  it("passes the policy value once loaded", async () => {
    policyState = ok({ policy: { requireOpenshiftTarget: true, nonCompliantConfigCount: 0 } });
    const { UxImporterNewPage } = await import("@/ux/app/importers/new");
    render(<MemoryRouter><UxImporterNewPage /></MemoryRouter>);
    expect(screen.getByTestId("form").textContent).toBe("true");
  });

  it("falls back to the unrestricted form when the policy read fails", async () => {
    policyState = { isPending: false, isLoading: false, error: new Error("403"), data: undefined };
    const { UxImporterNewPage } = await import("@/ux/app/importers/new");
    render(<MemoryRouter><UxImporterNewPage /></MemoryRouter>);
    expect(screen.getByTestId("form").textContent).toBe("false");
  });

  it("does not request the admin-only policy for non-admin roles", async () => {
    role = "EDITOR";
    policyState = { isPending: true, isLoading: false, error: null, data: undefined };
    const { UxImporterNewPage } = await import("@/ux/app/importers/new");
    render(<MemoryRouter><UxImporterNewPage /></MemoryRouter>);
    expect(policyHook).toHaveBeenCalledWith(false);
    expect(screen.getByTestId("form").textContent).toBe("false");
  });
});
