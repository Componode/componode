import { describe, expect, it } from "vitest";
import { validateDiscoveredAsset, type ImageBomResult } from "@componode/core";
import { ClusterRequestError } from "../src/client.js";
import { OpenshiftImporter } from "../src/importer.js";
import {
  DB_REF,
  ENDPOINT,
  SECRETS,
  WEB_REF,
  baseReplies,
  entry,
  fakeCluster,
  runDetailed,
} from "./pod-fixtures.js";

// Spec 098 / US3 / FR-007, FR-015 - SBOM and registry problems never fail the
// run, never retire data (fields absent = prior rows kept) and are reported
// through non-secret capability markers. Inventory failures still fail the
// run exactly as in spec 097 (ADR-138 Amendment 1).

const OPT = { includePodImageSbom: true };
const PODS = "/api/v1/namespaces/shop/pods";
const good: ImageBomResult = { entries: [entry("pkg:npm/express@4.18.2")], edges: [], marker: { status: "OK" } };
const images = { [WEB_REF]: good, [DB_REF]: good };

const cap = (a: { details?: unknown }) => (a.details as Record<string, unknown>).capabilities as Record<string, { status: string; message?: string }> | undefined;
const workloads = (as: { category: string }[]) => as.filter((a) => a.category === "CONTAINER");

describe("pod-image enrichment degrades without failing the run", () => {
  it.each([
    [403, "FORBIDDEN"],
    [404, "UNAVAILABLE"],
    [500, "ERROR"],
  ])("pod list %i completes the run with a %s marker and no BOM fields", async (status, expected) => {
    const { assets, fetched } = await runDetailed(baseReplies({ [PODS]: new ClusterRequestError(status, "pods") }), OPT, images);
    expect(fetched).toEqual([]);
    for (const w of workloads(assets) as typeof assets) {
      expect(w.bomEntries).toBeUndefined();
      expect(w.relationships).toBeUndefined();
      expect(cap(w)?.bomInventory?.status).toBe(expected);
    }
    const cluster = assets.at(-1)!;
    expect(cluster.resourceType).toBe("Cluster");
    expect(cap(cluster)?.podImageSbom?.status).toBe(expected);
    for (const a of assets) expect(validateDiscoveredAsset(a)).toBe(true);
  });

  it("enriches other Projects when one Project's pod list is forbidden", async () => {
    const replies = baseReplies({
      "/project.openshift.io/v1/projects": [{ metadata: { name: "shop" } }, { metadata: { name: "billing" } }],
      "/namespaces/billing/deployments": [{ metadata: { name: "api" }, spec: { replicas: 1 }, status: { readyReplicas: 1 } }],
      "/namespaces/billing/statefulsets": [],
      "/namespaces/billing/daemonsets": [],
      "/namespaces/billing/deploymentconfigs": [],
      "/namespaces/billing/cronjobs": [],
      "/namespaces/billing/routes": [],
      "/namespaces/billing/persistentvolumeclaims": [],
      "/api/v1/namespaces/billing/pods": new ClusterRequestError(403, "pods"),
    });
    const { assets } = await runDetailed(replies, OPT, images);
    const web = assets.find((a) => a.name === "shop/web")!;
    const api = assets.find((a) => a.name === "billing/api")!;
    expect(web.bomEntries?.length).toBe(1);
    expect(api.bomEntries).toBeUndefined();
    expect(cap(api)?.bomInventory?.status).toBe("FORBIDDEN");
    expect(cap(assets.at(-1)!)?.podImageSbom?.status).toBe("FORBIDDEN");
  });

  it.each([
    ["an expired continue token / truncated page", new Error("incomplete list for pods")],
    ["request budget exhaustion", new Error("request budget exceeded")],
    ["an oversized response", new Error("response too large for pods")],
  ])("%s on the pod list yields an ERROR marker, not a partial authoritative set", async (_l, err) => {
    const { assets } = await runDetailed(baseReplies({ [PODS]: err }), OPT, images);
    for (const w of workloads(assets)) {
      expect(w.bomEntries).toBeUndefined();
      expect(cap(w)?.bomInventory?.status).toBe("ERROR");
    }
  });

  it("still fails the run on 401 or a TLS failure during enrichment", async () => {
    for (const err of [new ClusterRequestError(401, "pods"), new Error("TLS verification failed for api.ocp.example.com")]) {
      const reader = fakeCluster(baseReplies({ [PODS]: err }));
      const importer = new OpenshiftImporter(() => reader, async () => good);
      await expect(
        (async () => {
          for await (const a of importer.run({ endpoint: ENDPOINT, ...OPT }, SECRETS, (await import("./pod-fixtures.js")).context())) void a;
        })(),
      ).rejects.toThrow();
    }
  });

  it.each([
    ["auth required", { marker: { status: "FORBIDDEN", message: "registry GET -> 401" } } as ImageBomResult, "FORBIDDEN"],
    ["no attestation", { marker: { status: "UNAVAILABLE", message: "no SBOM attestation in registry referrers" } } as ImageBomResult, "UNAVAILABLE"],
    ["server error", { marker: { status: "ERROR", message: "registry GET -> 503" } } as ImageBomResult, "ERROR"],
  ])("registry failure (%s) degrades the workload and completes the run", async (_l, failure, expected) => {
    const { assets } = await runDetailed(baseReplies(), OPT, { [WEB_REF]: failure, [DB_REF]: failure });
    for (const w of workloads(assets)) {
      expect(w.bomEntries).toBeUndefined();
      expect(cap(w)?.bomInventory?.status).toBe(expected);
    }
    expect(cap(assets.at(-1)!)?.podImageSbom?.status).toBe(expected);
  });

  it("converts a throwing registry resolver into an ERROR marker", async () => {
    const { assets } = await runDetailed(baseReplies(), OPT, { [WEB_REF]: new Error("connect ECONNREFUSED 10.0.0.1:443"), [DB_REF]: good });
    const web = assets.find((a) => a.name === "shop/web")!;
    expect(web.bomEntries).toBeUndefined();
    expect(cap(web)?.bomInventory?.status).toBe("ERROR");
    expect(assets.find((a) => a.name === "shop/db")!.bomEntries?.length).toBe(1);
  });

  it("keeps a workload's resolved images when a sibling image fails (partial coverage authoritative)", async () => {
    const replies = baseReplies({
      [PODS]: [
        {
          metadata: { name: "web-1", ownerReferences: [{ kind: "ReplicaSet", name: "web-5d", controller: true }] },
          spec: { containers: [{ name: "a", image: "quay.io/acme/web:1" }, { name: "b", image: "quay.io/acme/db:1" }] },
          status: { containerStatuses: [{ name: "a", imageID: WEB_REF }, { name: "b", imageID: DB_REF }] },
        },
      ],
    });
    const { assets } = await runDetailed(replies, OPT, { [WEB_REF]: good, [DB_REF]: { marker: { status: "ERROR", message: "boom" } } });
    const web = assets.find((a) => a.name === "shop/web")!;
    expect(web.bomEntries).toHaveLength(1);
    expect(web.bomEntries?.[0]?.evidenceDetail).toBe("openshift:pod-spec:image:quay.io/acme/web:1");
    expect(cap(web)?.bomInventory?.status).toBe("OK");
  });

  it("stops without yielding partial BOM data when the run is aborted mid-enrichment", async () => {
    const ac = new AbortController();
    const images2 = { [WEB_REF]: good, [DB_REF]: good };
    const { assets } = await runDetailed(baseReplies(), OPT, images2, { signal: ac.signal });
    expect(assets.length).toBeGreaterThan(0);
    const ac2 = new AbortController();
    ac2.abort();
    const aborted = await runDetailed(baseReplies(), OPT, images2, { signal: ac2.signal });
    expect(aborted.assets).toEqual([]);
    expect(aborted.fetched).toEqual([]);
  });

  it("omits the Cluster podImageSbom marker when the opt-in is off", async () => {
    const { assets } = await runDetailed(baseReplies(), {}, images);
    expect(cap(assets.at(-1)!)?.podImageSbom).toBeUndefined();
  });

  it("still fails the run on a forbidden inventory kind (ADR-138 Amendment 1 unchanged)", async () => {
    const reader = fakeCluster(baseReplies({ "/namespaces/shop/routes": new ClusterRequestError(403, "routes") }));
    const importer = new OpenshiftImporter(() => reader, async () => good);
    const seen: string[] = [];
    const { context } = await import("./pod-fixtures.js");
    await expect(
      (async () => {
        for await (const a of importer.run({ endpoint: ENDPOINT, ...OPT }, SECRETS, context())) seen.push(a.resourceType);
      })(),
    ).rejects.toThrow("forbidden: cannot list routes in shop");
    expect(seen).not.toContain("Cluster");
  });
});
