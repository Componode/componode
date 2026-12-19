import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TooltipProvider } from "@/ux/components/ui/tooltip";
import { ImporterForm } from "@/ux/components/importers/importer-form";
import { isNonCompliantOpenshift } from "@/ux/lib/importer-policy";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/api/hooks/importers", () => ({
  useCreateImporterConfig: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateImporterConfig: () => ({ mutate: vi.fn(), isPending: false }),
}));

// Spec 105 — workspace policy requiring Hub-managed OpenShift targets.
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
const TARGETS = [{ id: "t1", kind: "OPENSHIFT", targetId: "prod", label: "Prod cluster", enabled: true, profile: { endpoint: "https://api.prod.example.com:6443" } }];

const renderForm = (props: Record<string, unknown> = {}) =>
  render(
    <MemoryRouter>
      <TooltipProvider>
        <ImporterForm manifests={[OPENSHIFT] as never} credentials={[]} agents={[]} targets={TARGETS as never} {...props} />
      </TooltipProvider>
    </MemoryRouter>,
  );

afterEach(cleanup);

describe("ImporterForm — mandatory OpenShift target (spec 105)", () => {
  it("offers only the target picker and explains the policy for a new config", () => {
    renderForm({ requireOpenshiftTarget: true });
    expect(document.getElementById("i-connection")).toBeNull();
    expect(document.getElementById("i-target")).toBeTruthy();
    expect(document.getElementById("i-scope-endpoint")).toBeNull();
    expect(screen.getByTestId("target-policy-note").textContent).toMatch(/requires a registered Hub-managed target/);
  });

  it("tells the user to ask an administrator when no enabled target exists, without a typed-address fallback", () => {
    renderForm({ requireOpenshiftTarget: true, targets: [] });
    expect(document.getElementById("i-scope-endpoint")).toBeNull();
    expect(screen.getByTestId("target-policy-note").textContent).toMatch(/none is available yet/);
  });

  it("behaves as before when the policy is off", () => {
    renderForm({ requireOpenshiftTarget: false });
    expect(document.getElementById("i-connection")).toBeTruthy();
    expect(screen.queryByTestId("target-policy-note")).toBeNull();
  });

  it("keeps a typed-address config editable with a conversion warning", () => {
    renderForm({
      requireOpenshiftTarget: true,
      config: { id: "c1", importerName: "openshift", label: "cfg", scope: { endpoint: "https://api.old.example.com:6443" }, credentialIds: [], agentId: null, schedule: null, enabled: true },
    });
    expect(screen.getByTestId("target-policy-note").textContent).toMatch(/still uses a typed address/);
    expect(document.getElementById("i-connection")).toBeTruthy();
    expect((document.getElementById("i-scope-endpoint") as HTMLInputElement).value).toBe("https://api.old.example.com:6443");
  });
});

describe("ImporterForm — mandatory OpenShift target on an Agent (spec 106)", () => {
  const AGENT = { id: "a1", name: "edge-agent", status: "ONLINE" };
  const agentCfg = (scope: Record<string, unknown>) => ({
    id: "c3", importerName: "openshift", label: "cfg", scope, credentialIds: [], agentId: "a1", schedule: null, enabled: true,
  });

  it("offers only the Agent target ID entry and explains the policy", () => {
    renderForm({ requireOpenshiftTarget: true, agents: [AGENT], config: agentCfg({ targetId: "prod-ocp" }) });
    expect(document.getElementById("i-connection")).toBeNull();
    expect(document.getElementById("i-agent-target")).toBeTruthy();
    expect(document.getElementById("i-scope-endpoint")).toBeNull();
    expect(screen.getByTestId("target-policy-note").textContent).toMatch(/Agent's OpenShift registry/);
  });

  it("keeps a typed-address Agent config editable with a conversion warning", () => {
    renderForm({ requireOpenshiftTarget: true, agents: [AGENT], config: agentCfg({ endpoint: "https://api.old.example.com:6443" }) });
    expect(screen.getByTestId("target-policy-note").textContent).toMatch(/Enter an Agent registry target ID to convert it/);
    expect(document.getElementById("i-connection")).toBeTruthy();
    expect((document.getElementById("i-scope-endpoint") as HTMLInputElement).value).toBe("https://api.old.example.com:6443");
  });
});

describe("isNonCompliantOpenshift", () => {
  const base = { importerName: "OPENSHIFT" as const, scope: { endpoint: "https://a.example:6443" }, agent: null };
  it("flags a Hub-run OpenShift config with a typed endpoint only while the policy is on", () => {
    expect(isNonCompliantOpenshift(base, true)).toBe(true);
    expect(isNonCompliantOpenshift(base, false)).toBe(false);
  });
  it("flags an Agent-run OpenShift config with a typed endpoint too (spec 106)", () => {
    expect(isNonCompliantOpenshift({ ...base, agent: { id: "a", name: "agent" } }, true)).toBe(true);
    expect(isNonCompliantOpenshift({ ...base, agent: { id: "a", name: "agent" } }, false)).toBe(false);
  });
  it("does not flag targets or other importers", () => {
    expect(isNonCompliantOpenshift({ ...base, scope: { targetId: "prod" } }, true)).toBe(false);
    expect(isNonCompliantOpenshift({ ...base, agent: { id: "a", name: "agent" }, scope: { targetId: "prod-ocp" } }, true)).toBe(false);
    expect(isNonCompliantOpenshift({ ...base, importerName: "GITHUB" as never }, true)).toBe(false);
  });
});
