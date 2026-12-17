import { describe, expect, it } from "vitest";
import {
  SPDX_EDGE_SUBJECT,
  buildLibraryAsset,
  validateDiscoveredAsset,
  type DiscoveredAsset,
  type ImageBomResult,
} from "@componode/core";
import { ClusterRequestError } from "../src/client.js";
import {
  DB_REF,
  WEB_REF,
  baseReplies,
  dg,
  entry,
  pod,
  run,
  type Reply,
} from "./pod-fixtures.js";

// Spec 098 / ADR-133 - importer-openshift as declared-edge carrier 5.
// Carrier kind = the workload asset; each carried image document's
// SUBJECT -> package edges land on it. Target-side SUBJECT resolves to
// docker-image:{digestRef}, which no OpenShift run ever yields, so it drops
// at the backend pass. LIBRARY assets carry the run-wide edge union.

const web = (as: DiscoveredAsset[]) => as.find((a) => a.resourceType === "Deployment")!;
const db = (as: DiscoveredAsset[]) => as.find((a) => a.resourceType === "StatefulSet")!;
const libs = (as: DiscoveredAsset[]) => as.filter((a) => a.category === "LIBRARY");
const OPT = { includePodImageSbom: true, importDeclaredEdges: true };

const EXPRESS = "pkg:npm/express";
const ACCEPTS = "pkg:npm/accepts";
const SHARED = "pkg:npm/shared";
const EXTRA = "pkg:npm/extra";

const webImage: ImageBomResult = {
  entries: [entry(`${EXPRESS}@4.18.2`), entry(`${ACCEPTS}@1.3.8`), entry(`${SHARED}@1.0.0`)],
  edges: [
    { from: SPDX_EDGE_SUBJECT, to: EXPRESS },
    { from: EXPRESS, to: ACCEPTS },
    { from: ACCEPTS, to: SPDX_EDGE_SUBJECT },
  ],
  marker: { status: "OK" },
};
// Second image: SHARED is also here, and only here does it declare SHARED -> EXTRA.
const dbImage: ImageBomResult = {
  entries: [entry(`${SHARED}@1.0.0`), entry(`${EXTRA}@2.0.0`)],
  edges: [
    { from: SPDX_EDGE_SUBJECT, to: SHARED },
    { from: SHARED, to: EXTRA },
  ],
  marker: { status: "OK" },
};
const images = { [WEB_REF]: webImage, [DB_REF]: dbImage };

describe("OpenshiftImporter - declared edges (spec 098)", () => {
  it("resolves SUBJECT->package edges onto the workload's own carrier, with every asset valid", async () => {
    const assets = await run(baseReplies(), OPT, images);
    for (const a of assets) expect(validateDiscoveredAsset(a)).toBe(true);
    const w = web(assets);
    expect(w.relationships).toEqual([{ type: "DEPENDS_ON", targetExternalId: EXPRESS }]);
    expect(db(assets).relationships).toEqual([{ type: "DEPENDS_ON", targetExternalId: SHARED }]);
  });

  it("yields one LIBRARY per unique purl identity carrying the run-wide edge union", async () => {
    const assets = await run(baseReplies(), OPT, images);
    const l = libs(assets);
    expect(l.map((a) => a.externalId).sort()).toEqual([ACCEPTS, EXPRESS, EXTRA, SHARED].sort());
    const byId = new Map(l.map((a) => [a.externalId, a]));
    expect(byId.get(EXPRESS)?.relationships).toEqual([{ type: "DEPENDS_ON", targetExternalId: ACCEPTS }]);
    // Only the db image declares SHARED -> EXTRA; the single SHARED yield must carry it.
    expect(byId.get(SHARED)?.relationships).toEqual([{ type: "DEPENDS_ON", targetExternalId: EXTRA }]);
    // package -> SUBJECT resolves to an image identity no OpenShift run yields.
    expect(byId.get(ACCEPTS)?.relationships).toEqual([
      { type: "DEPENDS_ON", targetExternalId: `docker-image:${WEB_REF}` },
    ]);
    expect(byId.get(EXTRA)?.relationships).toBeUndefined();
  });

  it("builds LIBRARY assets with the shared core helper shape (identity, provider, slug)", async () => {
    const assets = await run(baseReplies(), OPT, images);
    const express = libs(assets).find((a) => a.externalId === EXPRESS)!;
    const expected = buildLibraryAsset(EXPRESS, entry(`${EXPRESS}@4.18.2`), express.relationships ?? []);
    expect(express).toEqual(expected);
    expect(express.slug).toBe("pkg-npm-express");
  });

  it("emits authoritatively-empty relationships for a graph-less SBOM, and still yields LIBRARY assets", async () => {
    const bare: ImageBomResult = { entries: [entry(`${EXPRESS}@4.18.2`)], edges: [], marker: { status: "OK" } };
    const assets = await run(baseReplies(), OPT, { [WEB_REF]: bare, [DB_REF]: bare });
    expect(web(assets).relationships).toEqual([]);
    expect(db(assets).relationships).toEqual([]);
    expect(libs(assets)).toHaveLength(1);
    expect(libs(assets)[0]?.relationships).toBeUndefined();
  });

  it.each([
    ["no attestation", {}, {}],
    [
      "pods list forbidden",
      { "/api/v1/namespaces/shop/pods": new ClusterRequestError(403, "pods") },
      images,
    ],
    [
      "registry failure",
      {},
      { [WEB_REF]: { marker: { status: "ERROR", message: "boom" } }, [DB_REF]: { marker: { status: "FORBIDDEN", message: "401" } } } as Record<string, ImageBomResult>,
    ],
  ])("omits relationships and bomEntries entirely on a degraded workload (%s)", async (_label, replyOver, imgs) => {
    const assets = await run(baseReplies(replyOver as Record<string, Reply>), OPT, imgs as Record<string, ImageBomResult>);
    for (const w of [web(assets), db(assets)]) {
      expect(w.bomEntries).toBeUndefined();
      expect(w.relationships).toBeUndefined();
    }
    expect(libs(assets)).toHaveLength(0);
    for (const a of assets) expect(validateDiscoveredAsset(a)).toBe(true);
  });

  it("is authoritative only for the resolved set on partial image coverage", async () => {
    const replies = baseReplies({
      "/api/v1/namespaces/shop/pods": [
        {
          metadata: { name: "web-1", ownerReferences: [{ kind: "ReplicaSet", name: "web-5d", controller: true }] },
          spec: { containers: [{ name: "a", image: "quay.io/acme/web:1" }, { name: "b", image: "quay.io/acme/side:1" }] },
          status: {
            containerStatuses: [
              { name: "a", imageID: WEB_REF },
              { name: "b", imageID: `quay.io/acme/side@${dg("c")}` },
            ],
          },
        },
      ],
    });
    const assets = await run(replies, OPT, { [WEB_REF]: webImage });
    const w = web(assets);
    expect(w.bomEntries?.length).toBe(3);
    expect(w.relationships).toEqual([{ type: "DEPENDS_ON", targetExternalId: EXPRESS }]);
    expect((w.details as Record<string, unknown>).capabilities).toEqual({ bomInventory: { status: "OK" } });
  });

  it("emits bomEntries but no relationships and no LIBRARY when only includePodImageSbom is on", async () => {
    const assets = await run(baseReplies(), { includePodImageSbom: true }, images);
    expect(web(assets).bomEntries?.length).toBeGreaterThan(0);
    for (const a of assets) expect(a.relationships).toBeUndefined();
    expect(libs(assets)).toHaveLength(0);
  });

  it("yields libraries after every Project asset and before the Cluster asset", async () => {
    const assets = await run(baseReplies(), OPT, images);
    const idx = (pred: (a: DiscoveredAsset) => boolean) => assets.findIndex(pred);
    const lastWorkload = Math.max(...assets.map((a, i) => (a.category === "CONTAINER" ? i : -1)));
    const firstLib = idx((a) => a.category === "LIBRARY");
    const cluster = idx((a) => a.resourceType === "Cluster");
    expect(firstLib).toBeGreaterThan(lastWorkload);
    expect(cluster).toBeGreaterThan(Math.max(...assets.map((a, i) => (a.category === "LIBRARY" ? i : -1))));
    expect(cluster).toBe(assets.length - 1);
  });

  it("makes each SBOM-bearing workload declare its own image's subject edges when images are shared", async () => {
    const replies = baseReplies({
      "/api/v1/namespaces/shop/pods": [
        pod("web-1", "ReplicaSet", "web-5d", "quay.io/acme/web:1", WEB_REF),
        pod("db-0", "StatefulSet", "db", "quay.io/acme/web:1", WEB_REF),
      ],
    });
    const assets = await run(replies, OPT, images);
    expect(web(assets).relationships).toEqual(db(assets).relationships);
    expect(web(assets).relationships).toEqual([{ type: "DEPENDS_ON", targetExternalId: EXPRESS }]);
  });
});
