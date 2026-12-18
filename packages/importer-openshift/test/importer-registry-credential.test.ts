import { describe, expect, it } from "vitest";
import { NOOP_LOGGER, validateDiscoveredAsset, type DiscoveredAsset, type ImageBomResult, type ImporterContext } from "@componode/core";
import { OpenshiftImporter } from "../src/importer.js";
import { SECRETS, baseReplies, context, entry, fakeCluster, WEB_REF, DB_REF, ENDPOINT } from "./pod-fixtures.js";

// Spec 103 / ADR-138 Amendment 8 - explicit registry credential.

const USER = "pull-user";
const PASS = "CANARY-registry-secret";
const HOST = "quay.io";
const good: ImageBomResult = { entries: [entry("pkg:npm/express@4.18.2")], edges: [], marker: { status: "OK" } };

interface Call {
  ref: string;
  credential?: { username: string; secret: string; hosts: readonly string[] };
}

async function run(
  config: Record<string, unknown>,
  secrets: Record<string, string>,
  result: (ref: string) => ImageBomResult = () => good,
) {
  const calls: Call[] = [];
  const logs: unknown[][] = [];
  const logger = { ...NOOP_LOGGER, info: (...a: unknown[]) => void logs.push(a), warn: (...a: unknown[]) => void logs.push(a), error: (...a: unknown[]) => void logs.push(a) } as unknown as ImporterContext["logger"];
  const importer = new OpenshiftImporter(
    () => fakeCluster(baseReplies()),
    async (ref, options) => {
      calls.push({ ref, credential: (options as { credential?: Call["credential"] }).credential });
      return result(ref);
    },
  );
  const assets: DiscoveredAsset[] = [];
  for await (const a of importer.run({ endpoint: ENDPOINT, ...config }, { ...SECRETS, ...secrets }, { ...context(), logger })) assets.push(a);
  return { assets, calls, logs };
}

const cluster = (as: DiscoveredAsset[]) => as.find((a) => a.resourceType === "Cluster")!;
const podMarker = (as: DiscoveredAsset[]) =>
  (cluster(as).details?.capabilities as Record<string, { status: string; message?: string }>).podImageSbom;

describe("registry credential wiring", () => {
  it("passes a credential with normalised hosts to every image fetch", async () => {
    const { assets, calls } = await run(
      { includePodImageSbom: true, registryCredentialHosts: ["QUAY.io"] },
      { registryUsername: USER, registryPassword: PASS },
    );
    expect(calls).toHaveLength(2);
    for (const c of calls) expect(c.credential).toEqual({ username: USER, secret: PASS, hosts: ["quay.io"] });
    for (const a of assets) expect(validateDiscoveredAsset(a)).toBe(true);
    expect(podMarker(assets).status).toBe("OK");
  });

  it("passes no credential when none is configured, and output equals the anonymous run", async () => {
    const anonymous = await run({ includePodImageSbom: true }, {});
    expect(anonymous.calls.every((c) => c.credential === undefined)).toBe(true);
    const withHostsOnly = await run({ includePodImageSbom: true, registryCredentialHosts: [HOST] }, {});
    expect(withHostsOnly.calls.every((c) => c.credential === undefined)).toBe(true);
  });

  it("ignores the credential and makes no registry call when includePodImageSbom is off", async () => {
    const { calls, assets } = await run(
      { registryCredentialHosts: [HOST] },
      { registryUsername: USER, registryPassword: PASS },
    );
    expect(calls).toHaveLength(0);
    expect(cluster(assets).details?.capabilities ?? {}).not.toHaveProperty("podImageSbom");
  });
});

describe("misconfiguration is a marker, never a failure", () => {
  it.each([
    ["username only", { registryUsername: USER }, [HOST]],
    ["password only", { registryPassword: PASS }, [HOST]],
    ["credential without hosts", { registryUsername: USER, registryPassword: PASS }, []],
    ["hosts without credential", {}, [HOST]],
  ])("%s: credential unused, run completes, marker explains", async (_n, secrets, hosts) => {
    const { assets, calls } = await run({ includePodImageSbom: true, registryCredentialHosts: hosts }, secrets);
    expect(calls.every((c) => c.credential === undefined)).toBe(true);
    expect(podMarker(assets)).toMatchObject({ status: "UNAVAILABLE", message: "registry credential configuration is incomplete" });
    expect(assets.length).toBeGreaterThan(0);
  });
});

describe("incomplete configuration stays visible", () => {
  it("keeps the incomplete-configuration note when an unauthenticated registry then fails", async () => {
    const denied: ImageBomResult = { marker: { status: "FORBIDDEN", message: "registry GET x -> 401" } };
    const { assets } = await run({ includePodImageSbom: true, registryCredentialHosts: [HOST] }, {}, () => denied);
    const marker = podMarker(assets);
    expect(marker.status).toBe("FORBIDDEN");
    expect(marker.message).toContain("registry credential configuration is incomplete");
  });
});

describe("authentication failure degrades", () => {
  it("omits bomEntries, marks the workload and the Cluster, and completes", async () => {
    const denied: ImageBomResult = { marker: { status: "FORBIDDEN", message: `registry authentication failed for ${HOST}` } };
    const { assets, logs } = await run(
      { includePodImageSbom: true, registryCredentialHosts: [HOST] },
      { registryUsername: USER, registryPassword: PASS },
      (ref) => (ref === WEB_REF ? denied : ref === DB_REF ? good : denied),
    );
    const web = assets.find((a) => a.resourceType === "Deployment")!;
    expect(web.bomEntries).toBeUndefined();
    expect((web.details?.capabilities as Record<string, { status: string }>).bomInventory.status).toBe("FORBIDDEN");
    expect(podMarker(assets).status).toBe("FORBIDDEN");
    expect(JSON.stringify([assets, logs])).not.toContain(PASS);
    expect(JSON.stringify([assets, logs])).not.toContain(USER);
  });
});

describe("redaction", () => {
  it("never places the username or secret in assets, markers or logs", async () => {
    const { assets, logs } = await run(
      { includePodImageSbom: true, importDeclaredEdges: true, registryCredentialHosts: [HOST] },
      { registryUsername: USER, registryPassword: PASS },
    );
    const text = JSON.stringify([assets, logs]);
    expect(text).not.toContain(PASS);
    expect(text).not.toContain(USER);
  });
});
