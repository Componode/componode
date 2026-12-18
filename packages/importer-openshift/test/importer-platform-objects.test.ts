import { describe, expect, it } from "vitest";
import { validateDiscoveredAsset, type DiscoveredAsset } from "@componode/core";
import { ClusterRequestError } from "../src/client.js";
import { SPDX_EDGE_SUBJECT } from "@componode/core";
import { baseReplies, dg, entry, pod, runDetailed, type Reply } from "./pod-fixtures.js";

// Spec 102 / ADR-138 Amendment 7 - Operators, ImageStreams and BuildConfigs.

const APP_DIGEST = dg("e");
const POD_IMAGE_ID = `image-registry.openshift-image-registry.svc:5000/shop/app@${APP_DIGEST}`;

const replies = (over: Record<string, Reply> = {}) =>
  baseReplies({
    "/apis/operators.coreos.com/v1alpha1/subscriptions": [
      { metadata: { name: "pg-sub", namespace: "shop" }, spec: { name: "pg", channel: "stable" }, status: { installedCSV: "pg.v1" } },
    ],
    "/namespaces/shop/clusterserviceversions/pg.v1": { spec: { version: "1.0.0" }, status: { phase: "Succeeded" } },
    "/namespaces/shop/deployments": [
      {
        metadata: { name: "web", ownerReferences: [{ kind: "ClusterServiceVersion", name: "pg.v1" }] },
        spec: { replicas: 1 },
        status: { readyReplicas: 1 },
      },
    ],
    "/namespaces/shop/imagestreams": [
      { metadata: { name: "app" }, spec: { tags: [] }, status: { tags: [{ tag: "latest", items: [{ image: APP_DIGEST }] }] } },
    ],
    "/namespaces/shop/buildconfigs": [
      {
        metadata: { name: "app-build" },
        spec: { strategy: { type: "Docker", dockerStrategy: {} }, output: { to: { kind: "ImageStreamTag", name: "app:latest" } } },
        status: { lastVersion: 3 },
      },
    ],
    "/api/v1/namespaces/shop/pods": [
      pod("web-1", "ReplicaSet", "web-5d", "image-registry.svc/shop/app:latest", POD_IMAGE_ID),
      pod("db-0", "StatefulSet", "db", "quay.io/acme/db:1", `quay.io/acme/db@${dg("b")}`),
    ],
    ...over,
  });

const find = (as: DiscoveredAsset[], type: string) => as.filter((a) => a.resourceType === type);

describe("importPlatformObjects (spec 102)", () => {
  it("yields valid Operator, ImageStream and BuildConfig assets with details-only links by default", async () => {
    const { assets } = await runDetailed(replies(), { importPlatformObjects: true }, {});
    for (const a of assets) expect(validateDiscoveredAsset(a)).toBe(true);
    expect(find(assets, "Operator")).toHaveLength(1);
    expect(find(assets, "ImageStream")).toHaveLength(1);
    expect(find(assets, "BuildConfig")).toHaveLength(1);
    const web = find(assets, "Deployment")[0]!;
    expect(web.details).toMatchObject({ managedBy: "pg (shop)", imageStreams: ["shop/app"] });
    expect(web.relationships).toBeUndefined();
    expect(find(assets, "ImageStream")[0]!.relationships).toBeUndefined();
    const cluster = find(assets, "Cluster")[0]!;
    expect((cluster.details?.capabilities as Record<string, unknown>).platformObjects).toEqual({ status: "OK" });
  });

  it("declares DEPENDS_ON edges only with importDeclaredEdges", async () => {
    const { assets } = await runDetailed(replies(), { importPlatformObjects: true, importDeclaredEdges: true }, {});
    const web = find(assets, "Deployment")[0]!;
    expect(web.relationships).toEqual([
      { type: "DEPENDS_ON", targetExternalId: "cid-1::Operator/pg@shop" },
      { type: "DEPENDS_ON", targetExternalId: "cid-1::shop:ImageStream/app" },
    ]);
    expect(find(assets, "ImageStream")[0]!.relationships).toBeUndefined();
    expect(find(assets, "BuildConfig")[0]!.relationships).toEqual([
      { type: "DEPENDS_ON", targetExternalId: "cid-1::shop:ImageStream/app" },
    ]);
  });

  it("makes no extra request and yields nothing new when the option is off", async () => {
    const off = await runDetailed(replies(), {}, {});
    expect(off.reader.paths.some((p) => /operators\.coreos|imagestreams|buildconfigs/.test(p))).toBe(false);
    expect(find(off.assets, "Operator")).toHaveLength(0);
    expect(find(off.assets, "Deployment")[0]!.details).not.toHaveProperty("managedBy");
    const cluster = find(off.assets, "Cluster")[0]!;
    expect(cluster.details?.capabilities ?? {}).not.toHaveProperty("platformObjects");
  });

  it("treats unserved OLM/image/build groups as empty with a marker, without failing", async () => {
    const r = baseReplies();
    const { assets } = await runDetailed(r, { importPlatformObjects: true }, {});
    expect(find(assets, "Operator")).toHaveLength(0);
    const caps = find(assets, "Cluster")[0]!.details?.capabilities as Record<string, { status: string }>;
    expect(caps.operators?.status).toBe("UNAVAILABLE");
    expect(caps.platformObjects?.status).toBe("UNAVAILABLE");
  });

  it("fails the run when a served group is forbidden", async () => {
    await expect(
      runDetailed(replies({ "/namespaces/shop/imagestreams": new ClusterRequestError(403, "imagestreams") }), { importPlatformObjects: true }, {}),
    ).rejects.toThrow(/forbidden: cannot list imagestreams in shop/);
  });

  it("links no ImageStream when the pod read fails, and keeps the run going", async () => {
    const { assets } = await runDetailed(
      replies({ "/api/v1/namespaces/shop/pods": new ClusterRequestError(403, "pods") }),
      { importPlatformObjects: true, importDeclaredEdges: true },
      {},
    );
    const web = find(assets, "Deployment")[0]!;
    expect(web.details).not.toHaveProperty("imageStreams");
    expect(web.details).toHaveProperty("managedBy");
    const caps = find(assets, "Cluster")[0]!.details?.capabilities as Record<string, { status: string; message?: string }>;
    expect(caps.platformObjects?.status).toBe("UNAVAILABLE");
    expect(caps.platformObjects?.message).toMatch(/pods could not be read/);
  });

  it("logs counts only", async () => {
    const { logs } = await runDetailed(replies(), { importPlatformObjects: true }, {});
    const line = logs.find((l) => l[0] === "openshift platform objects");
    expect(line?.[1]).toEqual({ operators: 1, imageStreams: 1, buildConfigs: 1, managedWorkloads: 1, imageLinkedWorkloads: 1 });
  });

  it("merges SBOM edges and platform edges on one workload without duplicates", async () => {
    const image = {
      entries: [entry("pkg:npm/express@4.18.2")],
      edges: [{ from: SPDX_EDGE_SUBJECT, to: "pkg:npm/express" }],
      marker: { status: "OK" as const },
    };
    const { assets } = await runDetailed(
      replies(),
      { includePodImageSbom: true, importPlatformObjects: true, importDeclaredEdges: true },
      { [POD_IMAGE_ID]: image },
    );
    const web = find(assets, "Deployment")[0]!;
    const targets = (web.relationships ?? []).map((r) => r.targetExternalId);
    expect(targets).toEqual([
      "pkg:npm/express",
      "cid-1::Operator/pg@shop",
      "cid-1::shop:ImageStream/app",
    ]);
    expect(new Set(targets).size).toBe(targets.length);
    for (const a of assets) expect(validateDiscoveredAsset(a)).toBe(true);
  });
});
