import { describe, expect, it, vi } from "vitest";
import { NOOP_LOGGER, validateDiscoveredAsset, type DiscoveredAsset, type ImporterContext } from "@componode/core";
import { ClusterRequestError } from "../src/client.js";
import type { ApiReader } from "../src/discovery.js";
import { openshiftConfigSchema } from "../src/config.js";
import { OpenshiftImporter } from "../src/importer.js";
import { manifest } from "../src/manifest.js";
import { json, pem, startCluster } from "./helpers.js";

const ENDPOINT = "https://api.ocp.example.com:6443";
const TARGET_ENDPOINT = "https://api.target.example.com:6443";
const SECRETS = { token: "sha256~tok" };

describe("config: one connection source (spec 104)", () => {
  it("accepts endpoint alone", () => {
    expect(openshiftConfigSchema.safeParse({ endpoint: ENDPOINT }).success).toBe(true);
  });
  it("accepts targetId alone and trims it", () => {
    const r = openshiftConfigSchema.parse({ targetId: "  prod " });
    expect(r.targetId).toBe("prod");
    expect(r.endpoint).toBeUndefined();
  });
  it("rejects both on targetId", () => {
    const r = openshiftConfigSchema.safeParse({ endpoint: ENDPOINT, targetId: "prod" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(["targetId"]);
  });
  it("rejects neither", () => {
    expect(openshiftConfigSchema.safeParse({}).success).toBe(false);
  });
  it("rejects blank or overlong targetId and unknown keys", () => {
    expect(openshiftConfigSchema.safeParse({ targetId: " " }).success).toBe(false);
    expect(openshiftConfigSchema.safeParse({ targetId: "x".repeat(201) }).success).toBe(false);
    expect(openshiftConfigSchema.safeParse({ targetId: "a", other: 1 }).success).toBe(false);
  });
});

describe("manifest declares an optional OpenShift target (spec 104)", () => {
  it("is wired to the registry", () => {
    expect(manifest.targetRefKey).toBe("targetId");
    expect(manifest.targetKind).toBe("OPENSHIFT");
    expect(manifest.targetRefOptional).toBe(true);
    expect(manifest.targetProfileSchema).toBeDefined();
    expect(manifest.version).toBe("1.8.0");
  });
});

function reader(): ApiReader & { close(): void } {
  const find = (path: string, kind: string) => {
    const clean = path.split("?")[0] as string;
    if (clean.endsWith("clusterversions/version")) return { spec: { clusterID: "cid-1" }, status: { desired: { version: "4.18.3" } } };
    if (clean.endsWith("infrastructures/cluster")) return { status: { platform: "AWS", infrastructureName: "prod-abc" } };
    if (clean.endsWith("/api/v1/namespaces") || clean.endsWith("/projects")) return [];
    throw new ClusterRequestError(404, kind);
  };
  return { close() {}, get: async (p, k) => find(p, k), list: async (p, k) => find(p, k) as unknown[] };
}

function context(resolveTarget: ImporterContext["resolveTarget"]) {
  const ctx: ImporterContext = {
    runId: "run-1",
    logger: NOOP_LOGGER,
    signal: new AbortController().signal,
    reportPhase: vi.fn(),
    reportSourceIdentity: vi.fn(async () => {}),
    resolveTarget,
  };
  return ctx;
}

async function collect(importer: OpenshiftImporter, config: Record<string, unknown>, ctx: ImporterContext) {
  const assets: DiscoveredAsset[] = [];
  for await (const a of importer.run(config, SECRETS, ctx)) assets.push(a);
  return assets;
}

describe("run through a Hub target (spec 104)", () => {
  it("connects only to the resolved target endpoint", async () => {
    const seen: string[] = [];
    const importer = new OpenshiftImporter((cfg) => {
      seen.push(cfg.endpoint);
      return reader();
    });
    const resolveTarget = vi.fn(() => ({ endpoint: TARGET_ENDPOINT }));
    const ctx = context(resolveTarget);
    const assets = await collect(importer, { targetId: "prod" }, ctx);
    expect(resolveTarget).toHaveBeenCalledTimes(1);
    expect(resolveTarget).toHaveBeenCalledWith("prod");
    expect(seen).toEqual([TARGET_ENDPOINT]);
    for (const a of assets) expect(validateDiscoveredAsset(a)).toBe(true);
    expect(ctx.reportSourceIdentity).toHaveBeenCalledWith({ externalIdentity: "cid-1", label: "prod-abc" });
  });

  it("does not resolve a target when the config carries its address", async () => {
    const seen: string[] = [];
    const importer = new OpenshiftImporter((cfg) => {
      seen.push(cfg.endpoint);
      return reader();
    });
    const resolveTarget = vi.fn();
    await collect(importer, { endpoint: ENDPOINT }, context(resolveTarget));
    expect(resolveTarget).not.toHaveBeenCalled();
    expect(seen).toEqual([ENDPOINT]);
  });

  it("falls back to the canonical resolved endpoint for identity", async () => {
    const noCluster = (): ApiReader & { close(): void } => ({
      close() {},
      get: async (_p, k) => {
        throw new ClusterRequestError(404, k);
      },
      list: async () => [],
    });
    const importer = new OpenshiftImporter(() => noCluster());
    const ctx = context(() => ({ endpoint: TARGET_ENDPOINT }));
    await collect(importer, { targetId: "prod" }, ctx);
    const call = (ctx.reportSourceIdentity as ReturnType<typeof vi.fn>).mock.calls[0]![0] as { externalIdentity: string };
    expect(call.externalIdentity).toContain("api.target.example.com");
  });

  it("fails closed on a malformed resolved profile", async () => {
    const importer = new OpenshiftImporter(() => reader());
    await expect(
      collect(importer, { targetId: "prod" }, context(() => ({ endpoint: "http://insecure.example" }))),
    ).rejects.toThrow();
  });
});

describe("testSecrets with a resolved profile (spec 104)", () => {
  it("uses the profile endpoint when the config carries none", async () => {
    const cluster = await startCluster((_req, res) => json(res, 200, { major: "1" }));
    try {
      const result = await new OpenshiftImporter().testSecrets!(
        { token: "t", caCert: pem("ca.crt") },
        { targetId: "prod" },
        { endpoint: cluster.endpoint },
      );
      expect(result).toEqual({ ok: true });
      expect(cluster.requests[0]).toMatchObject({ url: "/version" });
    } finally {
      await cluster.close();
    }
  });
  it("still requires an endpoint from one of the two sources", async () => {
    const result = await new OpenshiftImporter().testSecrets!({ token: "t" }, { targetId: "prod" });
    expect(result.ok).toBe(false);
  });
});

describe("manifest target declarations (spec 107, ADR-139)", () => {
  it("declares the typed alternative to selecting a target", async () => {
    const { manifest } = await import("../src/manifest.js");
    expect(manifest.targetRefKey).toBe("targetId");
    expect(manifest.targetRefOptional).toBe(true);
    expect(manifest.targetAlternativeKey).toBe("endpoint");
    // The alternative is a real config field.
    expect(Object.keys((manifest.configSchema as { shape: Record<string, unknown> }).shape)).toContain(manifest.targetAlternativeKey);
  });
});
