import { describe, it, expect } from "vitest";
import { openshiftConfigBase, openshiftConfigSchema } from "../src/config.js";
import { manifest } from "../src/manifest.js";

const base = { endpoint: "https://api.ocp.example.com:6443" };

describe("openshiftConfigSchema", () => {
  it("applies documented defaults", () => {
    const parsed = openshiftConfigSchema.parse(base);
    expect(parsed.projectInclude).toEqual([]);
    expect(parsed.projectExclude).toEqual([]);
    expect(parsed.includeSystemProjects).toBe(false);
    expect(parsed.environmentLabel).toBe("environment");
    expect(parsed.environmentMap).toEqual({});
    expect(parsed.autoGroup).toBeUndefined();
    expect(parsed.sourceKey).toBeUndefined();
  });

  it("requires endpoint", () => {
    expect(openshiftConfigSchema.safeParse({}).success).toBe(false);
  });

  it.each([
    ["http scheme", "http://api.ocp.example.com:6443"],
    ["userinfo", "https://user:pw@api.ocp.example.com:6443"],
    ["username only", "https://token@api.ocp.example.com:6443"],
    ["query string", "https://api.ocp.example.com:6443/?token=abc"],
    ["fragment", "https://api.ocp.example.com:6443/#frag"],
    ["not a URL", "api.ocp.example.com"],
  ])("rejects an endpoint with %s", (_label, endpoint) => {
    expect(openshiftConfigSchema.safeParse({ endpoint }).success).toBe(false);
  });

  it("trims and requires a non-empty sourceKey when present", () => {
    expect(openshiftConfigSchema.parse({ ...base, sourceKey: "  prod-ocp " }).sourceKey).toBe("prod-ocp");
    expect(openshiftConfigSchema.safeParse({ ...base, sourceKey: "   " }).success).toBe(false);
  });

  it("only accepts valid Environment values in environmentMap", () => {
    expect(
      openshiftConfigSchema.parse({ ...base, environmentMap: { prod: "PRODUCTION", qa: "TEST" } }).environmentMap,
    ).toEqual({ prod: "PRODUCTION", qa: "TEST" });
    expect(openshiftConfigSchema.safeParse({ ...base, environmentMap: { prod: "LIVE" } }).success).toBe(false);
  });

  it("rejects unknown fields (strict) — including any TLS skip option", () => {
    expect(openshiftConfigSchema.safeParse({ ...base, insecureSkipTlsVerify: true }).success).toBe(false);
    expect(openshiftConfigSchema.safeParse({ ...base, targetId: "x" }).success).toBe(false);
  });

  it("accepts include/exclude globs and bounds their number", () => {
    expect(openshiftConfigSchema.safeParse({ ...base, projectInclude: ["team-*"], projectExclude: ["team-tmp"] }).success).toBe(true);
    expect(openshiftConfigSchema.safeParse({ ...base, projectInclude: Array.from({ length: 101 }, (_, i) => `p${i}`) }).success).toBe(false);
  });

  it("supports .partial() for credential tests (on the unrefined base)", () => {
    expect(() => openshiftConfigBase.partial()).not.toThrow();
  });

  // Spec 098 — pod-image SBOM + declared-edge carrier opt-ins.
  it("defaults both SBOM opt-ins to false", () => {
    const parsed = openshiftConfigSchema.parse(base);
    expect(parsed.includePodImageSbom).toBe(false);
    expect(parsed.importDeclaredEdges).toBe(false);
  });

  it("rejects importDeclaredEdges without includePodImageSbom, on the importDeclaredEdges path", () => {
    const res = openshiftConfigSchema.safeParse({ ...base, importDeclaredEdges: true });
    expect(res.success).toBe(false);
    if (!res.success) {
      const issue = res.error.issues.find((i) => i.path.join(".") === "importDeclaredEdges");
      expect(issue?.message).toBe(
        "Declared-edge import requires the pod-image SBOM inventory, Route certificate tracking or Operators/ImageStreams/BuildConfigs import",
      );
    }
  });

  it("accepts both opt-ins together, or includePodImageSbom alone", () => {
    expect(openshiftConfigSchema.safeParse({ ...base, includePodImageSbom: true, importDeclaredEdges: true }).success).toBe(true);
    expect(openshiftConfigSchema.safeParse({ ...base, includePodImageSbom: true }).success).toBe(true);
  });

  it("describes importDeclaredEdges with the shared review-bypass copy", () => {
    expect(openshiftConfigBase.shape.importDeclaredEdges.description).toBe(
      "Import declared dependencies as catalog edges. Imported dependencies are added to the catalog without review. You can hide any edge later.",
    );
    expect(openshiftConfigBase.shape.includePodImageSbom.description).toMatch(/pods/);
    expect(openshiftConfigBase.shape.includePodImageSbom.description).toMatch(/anonymous/i);
  });

  it("has no registry-token, pull-secret, TLS-skip or target-registry config field", () => {
    for (const key of ["registryAuth", "registryToken", "pullSecret", "insecureRegistry", "registryUsername", "registryPassword", "targetId"]) {
      expect(openshiftConfigSchema.safeParse({ ...base, [key]: "x" }).success).toBe(false);
    }
  });
});

describe("manifest", () => {
  it("declares the ADR-138 surface", () => {
    expect(manifest.name).toBe("openshift");
    expect(manifest.version).toBe("1.7.0");
    expect(manifest.implPath).toBe("@componode/importer-openshift/importer");
    expect(manifest.reportsSourceIdentity).toBe(true);
    expect(manifest.autoGroups).toBe("source");
    expect(manifest.autoAppGroups).toBe(true);
    expect(manifest.secrets).toEqual([
      { key: "token", label: "ServiceAccount token", required: true },
      { key: "caCert", label: "CA certificate (private CA, PEM)", required: false },
      { key: "registryUsername", label: "Registry username (private-registry SBOMs)", required: false },
      { key: "registryPassword", label: "Registry password or token (private-registry SBOMs)", required: false },
    ]);
  });

  it("carries an optional Hub target but no agent-only flag (ADR-138 A1, A9)", () => {
    const m = manifest as Record<string, unknown>;
    expect(m.targetRefKey).toBe("targetId");
    expect(m.targetRefOptional).toBe(true);
    expect(m.requiresAgent).toBeUndefined();
  });

  it("declares the declared-edge gate key (spec 098 / ADR-133)", () => {
    expect((manifest as Record<string, unknown>).declaredEdgesConfigKey).toBe("importDeclaredEdges");
  });
});

describe("importObservedTopology (spec 099)", () => {
  it("defaults to false and is independent of the SBOM switches", () => {
    expect(openshiftConfigSchema.parse(base).importObservedTopology).toBe(false);
    expect(openshiftConfigSchema.parse({ ...base, importObservedTopology: true }).importObservedTopology).toBe(true);
    expect(
      openshiftConfigSchema.safeParse({ ...base, importObservedTopology: true, includePodImageSbom: false }).success,
    ).toBe(true);
  });

  it("rejects non-boolean values and still rejects unknown keys", () => {
    for (const bad of ["yes", 1, null, {}]) {
      expect(openshiftConfigSchema.safeParse({ ...base, importObservedTopology: bad }).success).toBe(false);
    }
    expect(openshiftConfigSchema.safeParse({ ...base, importObservedTopologyx: true }).success).toBe(false);
  });

  it("keeps an existing spec 098 config valid and the partial form parseable", () => {
    expect(
      openshiftConfigSchema.safeParse({ ...base, includePodImageSbom: true, importDeclaredEdges: true }).success,
    ).toBe(true);
    expect(openshiftConfigBase.partial().safeParse({ importObservedTopology: true }).success).toBe(true);
  });

  it("adds no secret, TLS-skip or target field (the only registry key is the spec 103 host list)", () => {
    const keys = Object.keys(openshiftConfigBase.shape).filter((k) => k !== "registryCredentialHosts" && k !== "targetId");
    for (const k of keys) expect(k).not.toMatch(/insecure|skipVerify|registry|target|password|secret/i);
  });

  it("is exposed by the manifest schema as a boolean defaulting to false", () => {
    const shape = (manifest.configSchema as typeof openshiftConfigSchema).parse(base);
    expect(shape.importObservedTopology).toBe(false);
  });
});

describe("trackRouteCertificates (spec 100)", () => {
  it("defaults to false and accepts a boolean", () => {
    expect(openshiftConfigSchema.parse(base).trackRouteCertificates).toBe(false);
    expect(openshiftConfigSchema.parse({ ...base, trackRouteCertificates: true }).trackRouteCertificates).toBe(true);
  });

  it("rejects a non-boolean value", () => {
    for (const bad of ["yes", 1, null]) {
      expect(openshiftConfigSchema.safeParse({ ...base, trackRouteCertificates: bad }).success).toBe(false);
    }
  });

  it("still rejects unknown keys", () => {
    expect(openshiftConfigSchema.safeParse({ ...base, trackRouteCertificate: true }).success).toBe(false);
  });

  it("allows importDeclaredEdges with trackRouteCertificates alone, and still rejects it with neither source", () => {
    expect(
      openshiftConfigSchema.safeParse({ ...base, trackRouteCertificates: true, importDeclaredEdges: true }).success,
    ).toBe(true);
    const res = openshiftConfigSchema.safeParse({ ...base, importDeclaredEdges: true });
    expect(res.success).toBe(false);
    if (!res.success) {
      const issue = res.error.issues.find((i) => i.path.join(".") === "importDeclaredEdges");
      expect(issue?.message).toBe(
        "Declared-edge import requires the pod-image SBOM inventory, Route certificate tracking or Operators/ImageStreams/BuildConfigs import",
      );
    }
  });
});

describe("importPlatformObjects (spec 102)", () => {
  it("defaults to false and accepts a boolean", () => {
    expect(openshiftConfigSchema.parse(base).importPlatformObjects).toBe(false);
    expect(openshiftConfigSchema.safeParse({ ...base, importPlatformObjects: true }).success).toBe(true);
    expect(openshiftConfigSchema.safeParse({ ...base, importPlatformObjects: "yes" }).success).toBe(false);
  });

  it("accepts importDeclaredEdges with importPlatformObjects as the only edge source", () => {
    expect(
      openshiftConfigSchema.safeParse({ ...base, importPlatformObjects: true, importDeclaredEdges: true }).success,
    ).toBe(true);
    expect(openshiftConfigSchema.safeParse({ ...base, importDeclaredEdges: true }).success).toBe(false);
  });
});

describe("registryCredentialHosts (spec 103)", () => {
  it("defaults to an empty list", () => {
    expect(openshiftConfigSchema.parse(base).registryCredentialHosts).toEqual([]);
  });

  it("accepts hosts with an optional port and trims them", () => {
    const parsed = openshiftConfigSchema.parse({
      ...base,
      registryCredentialHosts: [" registry.example.com ", "image-registry.openshift-image-registry.svc:5000"],
    });
    expect(parsed.registryCredentialHosts).toEqual(["registry.example.com", "image-registry.openshift-image-registry.svc:5000"]);
  });

  it.each(["https://registry.example.com", "registry.example.com/path", "user@registry.example.com", "*.example.com", "", "bad host", "a".repeat(254)])(
    "rejects %j",
    (host) => {
      expect(openshiftConfigSchema.safeParse({ ...base, registryCredentialHosts: [host] }).success).toBe(false);
    },
  );

  it("accepts bracketed IPv6 literals and rejects ports above 65535", () => {
    expect(openshiftConfigSchema.safeParse({ ...base, registryCredentialHosts: ["[::1]:5000", "10.0.0.5:5000"] }).success).toBe(true);
    for (const bad of ["registry.example.com:65536", "registry.example.com:99999"]) {
      expect(openshiftConfigSchema.safeParse({ ...base, registryCredentialHosts: [bad] }).success).toBe(false);
    }
  });

  it("rejects more than 20 hosts", () => {
    const hosts = Array.from({ length: 21 }, (_, i) => `r${i}.example.com`);
    expect(openshiftConfigSchema.safeParse({ ...base, registryCredentialHosts: hosts }).success).toBe(false);
  });
});
