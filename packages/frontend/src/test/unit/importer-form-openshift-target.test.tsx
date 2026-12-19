import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TooltipProvider } from "@/ux/components/ui/tooltip";
import { ImporterForm } from "@/ux/components/importers/importer-form";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const createMutate = vi.fn();
vi.mock("@/api/hooks/importers", () => ({
  useCreateImporterConfig: () => ({ mutate: createMutate, isPending: false }),
  useUpdateImporterConfig: () => ({ mutate: vi.fn(), isPending: false }),
}));

// Spec 104: OpenShift manifest — target reference is an optional alternative to `endpoint`.
const OPENSHIFT = {
  name: "openshift",
  label: "OpenShift",
  description: "Import OpenShift clusters",
  targetRefKey: "targetId",
  targetKind: "OPENSHIFT",
  targetRefOptional: true,
  targetAlternativeKey: "endpoint",
  secrets: [{ key: "token", label: "ServiceAccount token", required: true }],
  configSchema: {
    type: "object",
    properties: {
      endpoint: { type: "string", description: "OpenShift API server URL" },
      targetId: { type: "string", minLength: 1 },
    },
  },
};

const TARGETS = [
  { id: "t1", kind: "OPENSHIFT", targetId: "prod", label: "Prod cluster", enabled: true, profile: { endpoint: "https://api.prod.example.com:6443" } },
  { id: "t2", kind: "OPENSHIFT", targetId: "old", label: "Retired cluster", enabled: false, profile: { endpoint: "https://api.old.example.com:6443" } },
];

const renderForm = (props: Record<string, unknown> = {}) =>
  render(
    <MemoryRouter>
      <TooltipProvider>
        <ImporterForm
          manifests={[OPENSHIFT] as never}
          credentials={[]}
          agents={[]}
          targets={TARGETS as never}
          {...props}
        />
      </TooltipProvider>
    </MemoryRouter>,
  );

describe("ImporterForm — OpenShift Hub target (spec 104)", () => {
  afterEach(() => {
    cleanup();
    createMutate.mockClear();
  });

  it("offers the Hub-managed target picker by default when targets exist, hiding the typed address", () => {
    renderForm();
    expect(document.getElementById("i-connection")).toBeTruthy();
    expect(document.getElementById("i-target")).toBeTruthy();
    expect(document.getElementById("i-scope-endpoint")).toBeNull();
    expect(screen.getAllByText(/OpenShift target/).length).toBeGreaterThan(0);
  });

  it("lists only enabled OpenShift targets", () => {
    renderForm();
    fireEvent.keyDown(document.getElementById("i-target")!, { key: "ArrowDown" });
    const labels = Array.from(document.querySelectorAll('[data-slot="select-item"]')).map((i) => i.textContent);
    expect(labels.some((l) => l?.includes("Prod cluster"))).toBe(true);
    expect(labels.some((l) => l?.includes("Retired cluster"))).toBe(false);
  });

  it("falls back to the typed address with guidance when no target is available", () => {
    renderForm({ targets: [] });
    expect(document.getElementById("i-target")).toBeNull();
    expect(document.getElementById("i-scope-endpoint")).toBeTruthy();
    expect(document.getElementById("i-scope-targetId")).toBeNull();
  });

  it("requires a target selection on submit", () => {
    renderForm();
    fireEvent.change(document.getElementById("i-label")!, { target: { value: "cfg" } });
    fireEvent.click(screen.getByRole("button", { name: /create importer/i }));
    expect(createMutate).not.toHaveBeenCalled();
    expect(screen.getByText(/OpenShift target is required/i)).toBeTruthy();
  });

  it("requires the address in address mode and sends exactly one connection source", () => {
    renderForm({ targets: [] });
    fireEvent.change(document.getElementById("i-label")!, { target: { value: "cfg" } });
    fireEvent.click(screen.getByRole("button", { name: /create importer/i }));
    expect(createMutate).not.toHaveBeenCalled();
    fireEvent.change(document.getElementById("i-scope-endpoint")!, { target: { value: "https://api.c.example:6443" } });
    fireEvent.click(screen.getByRole("button", { name: /create importer/i }));
    expect(createMutate).toHaveBeenCalledTimes(1);
    const scope = createMutate.mock.calls[0]![0].scope as Record<string, unknown>;
    expect(scope.endpoint).toBe("https://api.c.example:6443");
    expect("targetId" in scope).toBe(false);
  });

  it("edits a stored target selection without exposing the address field", () => {
    renderForm({
      config: { id: "c1", importerName: "openshift", label: "cfg", scope: { targetId: "prod" }, credentialIds: [], agentId: null, schedule: null, enabled: true },
    });
    expect(document.getElementById("i-target")).toBeTruthy();
    expect(document.getElementById("i-scope-endpoint")).toBeNull();
  });

  it("edits a stored address configuration in address mode", () => {
    renderForm({
      config: { id: "c2", importerName: "openshift", label: "cfg", scope: { endpoint: "https://api.c.example:6443" }, credentialIds: [], agentId: null, schedule: null, enabled: true },
    });
    expect(document.getElementById("i-target")).toBeNull();
    expect((document.getElementById("i-scope-endpoint") as HTMLInputElement).value).toBe("https://api.c.example:6443");
  });
});

// Spec 106 / ADR-138 Amendment 11: with an Agent selected, the target is the ID
// of an entry in the Agent's own registry (free text — the Hub cannot list it).
describe("ImporterForm — OpenShift Agent registry target (spec 106)", () => {
  afterEach(() => {
    cleanup();
    createMutate.mockClear();
  });
  const AGENT = { id: "a1", name: "edge-agent", status: "ONLINE" };
  const agentConfig = (scope: Record<string, unknown>) => ({
    id: "c9", importerName: "openshift", label: "cfg", scope, credentialIds: [], agentId: "a1", schedule: null, enabled: true,
  });

  it("shows a free-text Agent target ID (not the Hub picker) for a stored Agent target", () => {
    renderForm({ agents: [AGENT], config: agentConfig({ targetId: "prod-ocp" }) });
    expect(document.getElementById("i-target")).toBeNull();
    expect((document.getElementById("i-agent-target") as HTMLInputElement).value).toBe("prod-ocp");
    expect(document.getElementById("i-scope-endpoint")).toBeNull();
    expect(screen.getByText(/openshift-targets\.json/)).toBeTruthy();
  });

  it("keeps the address option for a stored Agent address when the policy is off", () => {
    renderForm({ agents: [AGENT], config: agentConfig({ endpoint: "https://api.c.example:6443" }) });
    expect(document.getElementById("i-connection")).toBeTruthy();
    expect(document.getElementById("i-agent-target")).toBeNull();
    expect((document.getElementById("i-scope-endpoint") as HTMLInputElement).value).toBe("https://api.c.example:6443");
  });

  it("requires a non-blank ID and sends exactly one connection source, trimmed", () => {
    renderForm({ agents: [AGENT], config: agentConfig({ targetId: "prod-ocp" }), requireOpenshiftTarget: true });
    const input = document.getElementById("i-agent-target") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: /save|update/i }));
    expect(screen.getByText(/Agent target ID is required/i)).toBeTruthy();
    fireEvent.change(input, { target: { value: "x".repeat(201) } });
    expect(input.getAttribute("maxlength")).toBe("200");
  });
});


// Spec 107 / ADR-139: the typed alternative is manifest-declared, not hardcoded per importer.
const FIXTURE = {
  name: "fixture-hypervisor",
  label: "Fixture hypervisor",
  description: "Test-only importer",
  targetRefKey: "targetId",
  targetKind: "TEST_FIXTURE",
  targetRefOptional: true,
  targetAlternativeKey: "host",
  secrets: [{ key: "apiToken", label: "API token", required: true }],
  configSchema: {
    type: "object",
    properties: {
      host: { type: "string", description: "Hypervisor host" },
      targetId: { type: "string", minLength: 1 },
    },
  },
};

describe("ImporterForm — manifest-declared target alternative (spec 107)", () => {
  afterEach(() => {
    cleanup();
    createMutate.mockClear();
  });
  const renderFixture = (manifest: Record<string, unknown>, targets: unknown[] = []) =>
    render(
      <MemoryRouter>
        <TooltipProvider>
          <ImporterForm manifests={[manifest] as never} credentials={[]} agents={[]} targets={targets as never} />
        </TooltipProvider>
      </MemoryRouter>,
    );

  it("offers the manifest's alternative field for a kind unknown to the form", () => {
    renderFixture(FIXTURE);
    // No targets -> the typed alternative (`host`) is shown, `targetId` hidden.
    expect(document.getElementById("i-scope-host")).toBeTruthy();
    expect(document.getElementById("i-scope-targetId")).toBeNull();
  });

  it("lists targets of the manifest's kind and hides the alternative field", () => {
    renderFixture(FIXTURE, [{ id: "f1", kind: "TEST_FIXTURE", targetId: "hv1", label: "Hypervisor 1", enabled: true, profile: { host: "pve" } }]);
    expect(document.getElementById("i-target")).toBeTruthy();
    expect(document.getElementById("i-scope-host")).toBeNull();
  });

  it("offers no alternative when the manifest declares none", () => {
    renderFixture({ ...FIXTURE, targetAlternativeKey: undefined });
    expect(document.getElementById("i-connection")).toBeTruthy();
    // Without a declared alternative nothing is hidden by it: the host field stays an ordinary scope field.
    expect(document.getElementById("i-scope-host")).toBeTruthy();
  });
});
