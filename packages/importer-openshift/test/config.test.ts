import { describe, it, expect } from "vitest";
import { openshiftConfigSchema } from "../src/config.js";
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

  it("supports .partial() for credential tests", () => {
    expect(() => openshiftConfigSchema.partial()).not.toThrow();
  });
});

describe("manifest", () => {
  it("declares the ADR-138 surface", () => {
    expect(manifest.name).toBe("openshift");
    expect(manifest.version).toBe("1.0.0");
    expect(manifest.implPath).toBe("@componode/importer-openshift/importer");
    expect(manifest.reportsSourceIdentity).toBe(true);
    expect(manifest.autoGroups).toBe("source");
    expect(manifest.autoAppGroups).toBe(true);
    expect(manifest.secrets).toEqual([
      { key: "token", label: "ServiceAccount token", required: true },
      { key: "caCert", label: "CA certificate (private CA, PEM)", required: false },
    ]);
  });

  it("carries no target registry, edge gate or agent-only flag (ADR-138 A1)", () => {
    const m = manifest as Record<string, unknown>;
    expect(m.targetRefKey).toBeUndefined();
    expect(m.targetProfileSchema).toBeUndefined();
    expect(m.declaredEdgesConfigKey).toBeUndefined();
    expect(m.requiresAgent).toBeUndefined();
  });
});
