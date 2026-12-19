import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TooltipProvider } from "@/ux/components/ui/tooltip";
import { ImporterForm } from "@/ux/components/importers/importer-form";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const createMutate = vi.fn();
const updateMutate = vi.fn();
vi.mock("@/api/hooks/importers", () => ({
  useCreateImporterConfig: () => ({ mutate: createMutate, isPending: false }),
  useUpdateImporterConfig: () => ({ mutate: updateMutate, isPending: false }),
}));

const GITHUB = {
  name: "github",
  label: "GitHub",
  description: "Import repositories",
  configSchema: {
    type: "object",
    required: ["org"],
    properties: {
      org: { type: "string", minLength: 1 },
      baseUrl: { type: "string", format: "uri" },
      repos: { type: "array", items: { type: "string", minLength: 1 } },
      includeForks: { type: "boolean", default: false },
      includeOrganization: { type: "boolean", default: true },
      billingPeriod: { type: "string", enum: ["current", "previous"], default: "current" },
      environmentMapping: {
        type: "object",
        additionalProperties: { type: "string", enum: ["PRODUCTION", "STAGING"] },
      },
    },
  },
  secrets: [{ key: "token", label: "Token", required: true }],
};

const KUBERNETES = {
  name: "kubernetes",
  label: "Kubernetes",
  description: "Import clusters",
  configSchema: {
    type: "object",
    properties: {
      namespace: { type: "string", default: "default" },
      resourceTypes: {
        type: "array",
        items: { type: "string", minLength: 1 },
        default: ["apps/v1:Deployment"],
      },
      endpoint: { type: "string", format: "uri" },
    },
  },
  secrets: [{ key: "kubeconfig", label: "Kubeconfig", required: true }],
};

// Not a collection importer � web-url/api-url render the profile builder.
const SIMPLE_URL = {
  name: "simple-url",
  label: "Simple URL",
  description: "Import a web page",
  configSchema: {
    type: "object",
    required: ["url"],
    properties: { url: { type: "string", format: "uri" } },
  },
};

const manifests = [GITHUB, KUBERNETES, SIMPLE_URL];

const renderForm = (props: Record<string, unknown> = {}, ms: unknown[] = manifests) =>
  render(
    <MemoryRouter>
      <TooltipProvider>
        <ImporterForm manifests={ms as never} credentials={[]} agents={[]} {...props} />
      </TooltipProvider>
    </MemoryRouter>,
  );

const fillLabel = () =>
  fireEvent.change(document.getElementById("i-label")!, {
    target: { value: "Test config" },
  });

const submit = () =>
  fireEvent.click(screen.getByRole("button", { name: /create importer|save changes/i }));

const pickImporter = (label: string) => {
  const trigger = screen.getAllByRole("combobox")[0]!;
  fireEvent.keyDown(trigger, { key: "ArrowDown" });
  const item = Array.from(document.querySelectorAll('[data-slot="select-item"]')).find(
    (el) => el.textContent === label,
  )!;
  fireEvent.click(item);
};

describe("ImporterForm — schema-driven scope fields (G13)", () => {
  afterEach(() => {
    cleanup();
    createMutate.mockClear();
    updateMutate.mockClear();
  });

  it("renders a typed control per schema property, not a JSON textarea", () => {
    renderForm();
    expect(document.getElementById("i-scope-org")).toBeTruthy();
    expect(document.getElementById("i-scope-baseUrl")).toBeTruthy();
    expect(document.getElementById("i-scope-environmentMapping")).toBeTruthy();
    // no raw JSON textarea in typed mode
    expect(document.getElementById("i-scope")).toBeNull();
  });

  it("marks required fields and pre-fills schema defaults", () => {
    renderForm();
    const org = document.getElementById("i-scope-org") as HTMLInputElement;
    expect(org.getAttribute("aria-required")).toBe("true");
    expect(org.value).toBe("");
    expect(
      (screen.getByRole("switch", { name: /include forks/i }) as HTMLElement).getAttribute(
        "data-state",
      ),
    ).toBe("unchecked");
    expect(
      (screen.getByRole("switch", { name: /include organization/i }) as HTMLElement).getAttribute(
        "data-state",
      ),
    ).toBe("checked");
    // enum default renders its humanized label on the trigger
    expect(screen.getByRole("combobox", { name: /billing period/i }).textContent).toMatch(
      /current/i,
    );
    // url kind renders a url input
    expect((document.getElementById("i-scope-baseUrl") as HTMLInputElement).type).toBe("url");
  });

  it("blocks submit with an inline error when a required field is empty", () => {
    renderForm();
    fillLabel();
    submit();
    expect(createMutate).not.toHaveBeenCalled();
    expect(screen.getByText(/org is required/i)).toBeTruthy();
  });

  it("submits entered values plus materialized schema defaults", () => {
    renderForm();
    fillLabel();
    fireEvent.change(document.getElementById("i-scope-org")!, { target: { value: "acme" } });
    submit();
    expect(createMutate).toHaveBeenCalledOnce();
    const payload = createMutate.mock.calls[0]![0] as { scope: Record<string, unknown> };
    expect(payload.scope.org).toBe("acme");
    expect(payload.scope.includeForks).toBe(false);
    expect(payload.scope.includeOrganization).toBe(true);
    expect(payload.scope.billingPeriod).toBe("current");
    // untouched optional fields are absent — never submitted as ""
    expect("baseUrl" in payload.scope).toBe(false);
    expect("environmentMapping" in payload.scope).toBe(false);
  });

  it("renders a minimal field set for simple importers", () => {
    renderForm();
    pickImporter("Simple URL");
    expect(document.getElementById("i-scope-url")).toBeTruthy();
    expect(document.getElementById("i-scope-org")).toBeNull();
  });

  it("edit mode pre-populates from stored scope, defaults for absent keys", () => {
    const config = {
      id: "c1",
      importerName: "github",
      label: "GH",
      scope: { org: "acme", includeForks: true },
      secretRefs: [],
      credentialIds: [],
      schedule: null,
      enabled: true,
      agentId: null,
      secretRefsDeprecated: false,
      agentIncompatible: false,
    };
    renderForm({ config });
    expect((document.getElementById("i-scope-org") as HTMLInputElement).value).toBe("acme");
    expect(
      (screen.getByRole("switch", { name: /include forks/i }) as HTMLElement).getAttribute(
        "data-state",
      ),
    ).toBe("checked");
    // absent stored key falls back to schema default
    expect(
      (screen.getByRole("switch", { name: /include organization/i }) as HTMLElement).getAttribute(
        "data-state",
      ),
    ).toBe("checked");
  });

  it("per-field JSON editor submits a parsed value", () => {
    renderForm();
    fillLabel();
    fireEvent.change(document.getElementById("i-scope-org")!, { target: { value: "acme" } });
    fireEvent.change(document.getElementById("i-scope-environmentMapping")!, {
      target: { value: '{"web": "PRODUCTION"}' },
    });
    submit();
    const payload = createMutate.mock.calls[0]![0] as { scope: Record<string, unknown> };
    expect(payload.scope.environmentMapping).toEqual({ web: "PRODUCTION" });
  });

  it("blocks submit on invalid per-field JSON, naming the field", () => {
    renderForm();
    fillLabel();
    fireEvent.change(document.getElementById("i-scope-org")!, { target: { value: "acme" } });
    fireEvent.change(document.getElementById("i-scope-environmentMapping")!, {
      target: { value: "{bad json" },
    });
    submit();
    expect(createMutate).not.toHaveBeenCalled();
    expect(screen.getByText(/environment mapping.*valid json/i)).toBeTruthy();
    // non-object JSON is accepted — the editor owns syntax only; the
    // server validates the value's type (contract: per-field JSON fallback)
    fireEvent.change(document.getElementById("i-scope-environmentMapping")!, {
      target: { value: '["a","b"]' },
    });
    expect(screen.queryByText(/environment mapping.*valid json/i)).toBeNull();
    submit();
    const payload = createMutate.mock.calls[0]![0] as { scope: Record<string, unknown> };
    expect(payload.scope.environmentMapping).toEqual(["a", "b"]);
  });

  it("Edit as JSON round-trips values both directions", () => {
    renderForm();
    fillLabel();
    fireEvent.change(document.getElementById("i-scope-org")!, { target: { value: "acme" } });
    fireEvent.click(screen.getByRole("button", { name: /edit as json/i }));
    const raw = document.getElementById("i-scope-json") as HTMLTextAreaElement;
    expect(JSON.parse(raw.value).org).toBe("acme");
    fireEvent.change(raw, { target: { value: '{"org": "changed", "legacyKey": 1}' } });
    fireEvent.click(screen.getByRole("button", { name: /edit fields/i }));
    expect((document.getElementById("i-scope-org") as HTMLInputElement).value).toBe("changed");
    // the unknown key moved to the unrecognized-fields block
    const unknown = document.getElementById("i-scope-unknown") as HTMLTextAreaElement;
    expect(JSON.parse(unknown.value)).toEqual({ legacyKey: 1 });
  });

  it("blocks submit on invalid raw JSON", () => {
    renderForm();
    fillLabel();
    fireEvent.click(screen.getByRole("button", { name: /edit as json/i }));
    fireEvent.change(document.getElementById("i-scope-json")!, {
      target: { value: "{nope" },
    });
    submit();
    expect(createMutate).not.toHaveBeenCalled();
    expect(screen.getByText(/valid json/i)).toBeTruthy();
  });

  it("edit mode shows stored keys outside the schema in the unrecognized fields block and preserves them on save", () => {
    const config = {
      id: "c1",
      importerName: "github",
      label: "GH",
      scope: { org: "acme", legacyKey: "keep-me" },
      secretRefs: [],
      credentialIds: [],
      schedule: null,
      enabled: true,
      agentId: null,
      secretRefsDeprecated: false,
      agentIncompatible: false,
    };
    renderForm({ config });
    const unknown = document.getElementById("i-scope-unknown") as HTMLTextAreaElement;
    expect(unknown).toBeTruthy();
    expect(JSON.parse(unknown.value)).toEqual({ legacyKey: "keep-me" });
    submit();
    const payload = updateMutate.mock.calls[0]![0] as { scope: Record<string, unknown> };
    expect(payload.scope.legacyKey).toBe("keep-me");
    expect(payload.scope.org).toBe("acme");
  });

  it("switching importers resets scope to the new schema's defaults — no key leakage", () => {
    renderForm();
    fireEvent.change(document.getElementById("i-scope-org")!, { target: { value: "acme" } });
    pickImporter("Kubernetes");
    expect(document.getElementById("i-scope-org")).toBeNull();
    expect((document.getElementById("i-scope-namespace") as HTMLInputElement).value).toBe(
      "default",
    );
    fillLabel();
    submit();
    const payload = createMutate.mock.calls[0]![0] as {
      importerName: string;
      scope: Record<string, unknown>;
    };
    expect(payload.importerName).toBe("kubernetes");
    expect("org" in payload.scope).toBe(false);
    expect(payload.scope.namespace).toBe("default");
    expect(payload.scope.resourceTypes).toEqual(["apps/v1:Deployment"]);
  });

  it("maps server VALIDATION_FAILED scope paths to their fields (FR-009)", () => {
    const config = {
      id: "c1",
      importerName: "github",
      label: "GH",
      scope: { org: "acme" },
      secretRefs: [],
      credentialIds: [],
      schedule: null,
      enabled: true,
      agentId: null,
      secretRefsDeprecated: false,
      agentIncompatible: false,
    };
    updateMutate.mockImplementation((_args, opts) => {
      opts.onError({
        code: "VALIDATION_FAILED",
        message: "Scope validation failed",
        details: [
          { code: "invalid_type", path: ["org"], message: "expected non-empty string" },
          { code: "invalid_type", path: ["scope", "repos"], message: "expected array" },
        ],
      });
    });
    renderForm({ config });
    submit();
    expect(screen.getByText("expected non-empty string")).toBeTruthy();
    expect(screen.getByText("expected array")).toBeTruthy();
  });

  it("maps server unrecognized_keys errors to the Unrecognized-fields block (FR-005a)", () => {
    const config = {
      id: "c1",
      importerName: "github",
      label: "GH",
      scope: { org: "acme", legacyKey: "v" },
      secretRefs: [],
      credentialIds: [],
      schedule: null,
      enabled: true,
      agentId: null,
      secretRefsDeprecated: false,
      agentIncompatible: false,
    };
    updateMutate.mockImplementation((_args, opts) => {
      opts.onError({
        code: "VALIDATION_FAILED",
        message: "Scope validation failed",
        details: [
          {
            code: "unrecognized_keys",
            path: [],
            keys: ["legacyKey"],
            message: "Unrecognized key: legacyKey",
          },
        ],
      });
    });
    renderForm({ config });
    submit();
    expect(screen.getByText(/server rejected scope keys: legacyKey/i)).toBeTruthy();
  });

  it("missing configSchema on edit falls back to raw mode showing the stored scope — saving never wipes it", () => {
    const config = {
      id: "c1",
      importerName: "ghost",
      label: "Ghost",
      scope: { token: "abc", nested: { a: 1 } },
      secretRefs: [],
      credentialIds: [],
      schedule: null,
      enabled: true,
      agentId: null,
      secretRefsDeprecated: false,
      agentIncompatible: false,
    };
    renderForm({ config });
    const raw = document.getElementById("i-scope-json") as HTMLTextAreaElement;
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw.value)).toEqual({ token: "abc", nested: { a: 1 } });
    submit();
    const payload = updateMutate.mock.calls[0]![0] as { scope: Record<string, unknown> };
    expect(payload.scope).toEqual({ token: "abc", nested: { a: 1 } });
  });

  it("object schema without properties renders the 'no scope options' state with the JSON toggle", () => {
    const rec = {
      name: "rec",
      label: "Rec",
      description: "Record-typed",
      configSchema: { type: "object" },
    };
    renderForm({}, [rec]);
    expect(screen.getByText(/no configurable scope options/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /edit as json/i })).toBeTruthy();
  });

  it("raw→typed does not resurrect deleted defaults", () => {
    renderForm();
    fireEvent.click(screen.getByRole("button", { name: /edit as json/i }));
    const raw = document.getElementById("i-scope-json") as HTMLTextAreaElement;
    // user deletes includeForks entirely
    fireEvent.change(raw, { target: { value: '{"org": "acme"}' } });
    fireEvent.click(screen.getByRole("button", { name: /edit fields/i }));
    fillLabel();
    submit();
    const payload = createMutate.mock.calls[0]![0] as { scope: Record<string, unknown> };
    expect(payload.scope.org).toBe("acme");
    expect("includeForks" in payload.scope).toBe(false);
  });

  it("blocks the JSON toggle while an unrecognized-fields buffer is invalid", () => {
    const config = {
      id: "c1",
      importerName: "github",
      label: "GH",
      scope: { org: "acme", legacyKey: "v" },
      secretRefs: [],
      credentialIds: [],
      schedule: null,
      enabled: true,
      agentId: null,
      secretRefsDeprecated: false,
      agentIncompatible: false,
    };
    renderForm({ config });
    fireEvent.change(document.getElementById("i-scope-unknown")!, {
      target: { value: "{broken" },
    });
    fireEvent.click(screen.getByRole("button", { name: /edit as json/i }));
    expect(screen.getByText(/fix the invalid json fields/i)).toBeTruthy();
    // still in typed mode — the invalid buffer is not silently dropped
    expect(document.getElementById("i-scope-unknown")).toBeTruthy();
  });

  it("missing-schema edit does not wipe raw edits on manifest refetch", () => {
    const config = {
      id: "c1",
      importerName: "ghost",
      label: "Ghost",
      scope: { token: "abc" },
      secretRefs: [],
      credentialIds: [],
      schedule: null,
      enabled: true,
      agentId: null,
      secretRefsDeprecated: false,
      agentIncompatible: false,
    };
    const { rerender } = renderForm({ config });
    const raw = () => document.getElementById("i-scope-json") as HTMLTextAreaElement;
    fireEvent.change(raw(), { target: { value: '{"token": "edited"}' } });
    rerender(
      <MemoryRouter>
        <TooltipProvider>
          <ImporterForm
            manifests={[...manifests] as never}
            credentials={[]}
            agents={[]}
            config={config as never}
          />
        </TooltipProvider>
      </MemoryRouter>,
    );
    expect(JSON.parse(raw().value)).toEqual({ token: "edited" });
  });

  it("a manifest refetch mid-edit does not wipe entered values", () => {
    const { rerender } = renderForm();
    fireEvent.change(document.getElementById("i-scope-org")!, { target: { value: "acme" } });
    rerender(
      <MemoryRouter>
        <TooltipProvider>
          <ImporterForm
            manifests={[...manifests] as never}
            credentials={[]}
            agents={[]}
          />
        </TooltipProvider>
      </MemoryRouter>,
    );
    expect((document.getElementById("i-scope-org") as HTMLInputElement).value).toBe("acme");
  });
});

const DOCKER = {
  name: "docker",
  label: "Docker",
  description: "Import Docker workloads",
  targetRefKey: "targetId",
  configSchema: {
    type: "object",
    required: ["targetId"],
    properties: {
      targetId: { type: "string", minLength: 1 },
      environmentLabel: { type: "string" },
      environmentMap: { type: "object", additionalProperties: { type: "string" } },
      includeImages: { type: "boolean", default: false },
      importObservedTopology: {
        type: "boolean",
        default: false,
        description: "Import provider-reported engine placement, network attachments, and volume mounts as observed topology",
      },
      componentIdLabel: { type: "string", default: "componode.component-id" },
      sourceKey: { type: "string" },
    },
  },
};

const DOCKER_TARGET = { id: "t1", kind: "DOCKER", targetId: "prod", label: "Prod engine", enabled: true, profile: { transport: "socket" } };

describe("ImporterForm — advanced scope disclosure (spec 063)", () => {
  afterEach(() => {
    cleanup();
    createMutate.mockClear();
    updateMutate.mockClear();
  });

  it("hides docker advanced keys until expanded; primary fields stay visible", () => {
    renderForm({ targets: [DOCKER_TARGET] }, [DOCKER]);
    pickImporter("Docker");
    expect(document.getElementById("i-scope-componentIdLabel")).toBeNull();
    expect(document.getElementById("i-scope-sourceKey")).toBeNull();
    expect(document.getElementById("i-scope-environmentLabel")).toBeTruthy();
    expect(document.getElementById("i-scope-includeImages")).toBeTruthy();
    const topology = screen.getByRole("switch", { name: /import observed topology/i });
    expect(topology.getAttribute("data-state")).toBe("unchecked");
    expect(screen.getByText(/provider-reported engine placement/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /advanced options \(3\)/i }));
    expect(document.getElementById("i-scope-componentIdLabel")).toBeTruthy();
    expect(document.getElementById("i-scope-sourceKey")).toBeTruthy();
    expect(document.getElementById("i-scope-environmentMap")).toBeTruthy();
  });

  it("preserves stored advanced values when editing", () => {
    renderForm(
      {
        targets: [DOCKER_TARGET],
        config: {
          id: "c1",
          importerName: "docker",
          label: "cfg",
          scope: { targetId: "prod", componentIdLabel: "custom.component" },
          credentialIds: [],
          agentId: null,
          schedule: null,
          enabled: true,
        },
      },
      [DOCKER],
    );
    fireEvent.click(screen.getByRole("button", { name: /advanced options/i }));
    expect((document.getElementById("i-scope-componentIdLabel") as HTMLInputElement).value).toBe("custom.component");
  });

  it("leaves non-docker importers without an advanced section", () => {
    renderForm();
    pickImporter("GitHub");
    expect(screen.queryByRole("button", { name: /advanced options/i })).toBeNull();
    expect(document.getElementById("i-scope-environmentMapping")).toBeTruthy();
  });
});

const OPENSHIFT = {
  name: "openshift",
  label: "OpenShift",
  description: "Import OpenShift projects and workloads",
  configSchema: {
    type: "object",
    required: ["endpoint"],
    properties: {
      endpoint: { type: "string", minLength: 1 },
      projectInclude: { type: "array", items: { type: "string" } },
      projectExclude: { type: "array", items: { type: "string" } },
      includeSystemProjects: { type: "boolean", default: false },
      environmentLabel: { type: "string", default: "environment" },
      environmentMap: { type: "object", additionalProperties: { type: "string" } },
      sourceKey: { type: "string" },
    },
  },
};

describe("ImporterForm — openshift advanced scope (spec 097)", () => {
  afterEach(() => {
    cleanup();
  });

  it("keeps endpoint and project scoping primary; folds environment mapping and sourceKey into Advanced", () => {
    renderForm({}, [OPENSHIFT]);
    pickImporter("OpenShift");
    expect(document.getElementById("i-scope-endpoint")).toBeTruthy();
    expect(document.getElementById("i-scope-includeSystemProjects")).toBeTruthy();
    expect(document.getElementById("i-scope-environmentLabel")).toBeNull();
    expect(document.getElementById("i-scope-sourceKey")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /advanced options \(3\)/i }));
    expect(document.getElementById("i-scope-environmentLabel")).toBeTruthy();
    expect(document.getElementById("i-scope-sourceKey")).toBeTruthy();
    expect(document.getElementById("i-scope-environmentMap")).toBeTruthy();
  });
});
