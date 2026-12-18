import { describe, expect, it } from "vitest";
import { validateDiscoveredAsset } from "@componode/core";
import {
  buildConfigAsset,
  buildEdges,
  imageStreamAsset,
  imageStreamDigests,
  matchWorkloadImageStreams,
  matchWorkloadOperator,
  operatorAssets,
  stripGitUrl,
} from "../src/platform-objects.js";
import type { MapContext } from "../src/mapping.js";
import type { ProjectPod } from "../src/pod-images.js";

const ctx: MapContext = { identity: "cid", endpoint: "https://api.example.com:6443", environmentLabel: "environment", environmentMap: {} };
const dg = (c: string) => `sha256:${c.repeat(64)}`;

const sub = (ns: string, pkg: string, csv?: string) => ({
  metadata: { name: `${pkg}-sub`, namespace: ns },
  spec: { name: pkg, channel: "stable", source: "redhat-operators", sourceNamespace: "openshift-marketplace", installPlanApproval: "Automatic" },
  status: csv ? { installedCSV: csv } : {},
});
const csvObj = (phase: string, version = "1.2.3") => ({ spec: { version }, status: { phase } });
const opts = (over: Record<string, unknown> = {}) => ({
  ctx,
  subscriptions: [],
  installed: new Map(),
  projectLabels: () => undefined,
  include: [],
  exclude: [],
  ...over,
});

describe("operatorAssets", () => {
  it("imports one valid Operator per Subscription with version, phase and status", () => {
    const r = operatorAssets(
      opts({
        subscriptions: [sub("openshift-operators", "pg", "pg.v1"), sub("openshift-operators", "kiali", "k.v1"), sub("ops", "idle")],
        installed: new Map([
          ["openshift-operators/pg.v1", csvObj("Succeeded")],
          ["openshift-operators/k.v1", csvObj("Failed", "2.0.0")],
        ]),
      }),
    );
    expect(r.assets).toHaveLength(3);
    for (const a of r.assets) expect(validateDiscoveredAsset(a)).toBe(true);
    const [pg, kiali, idle] = r.assets;
    expect(pg).toMatchObject({ category: "CONTAINER_ORCHESTRATION", resourceType: "Operator", externalId: "cid::Operator/pg@openshift-operators" });
    expect(pg?.instances[0]).toMatchObject({ status: "RUNNING", version: "1.2.3" });
    expect(pg?.details).toMatchObject({ package: "pg", channel: "stable", catalogSource: "redhat-operators", installedVersion: "1.2.3", phase: "Succeeded" });
    expect(kiali?.instances[0]?.status).toBe("ERROR");
    expect(idle?.instances[0]).toMatchObject({ status: "STOPPED", version: null });
    expect(idle?.details?.installedVersion).toBeNull();
  });

  it("records an unhealthy catalog source and treats a missing CSV as an error", () => {
    const unhealthy = { ...sub("ns", "pg", "pg.v1"), status: { installedCSV: "pg.v1", conditions: [{ type: "CatalogSourcesUnhealthy", status: "True" }] } };
    const healthy = { ...sub("ns", "ok"), status: { conditions: [{ type: "CatalogSourcesUnhealthy", status: "False" }] } };
    const r = operatorAssets(opts({ subscriptions: [unhealthy, healthy, sub("ns", "silent")] }));
    expect(r.assets.map((a) => a.details?.catalogSourceHealthy)).toEqual([false, true, null]);
    expect(r.assets[0]?.instances[0]?.status).toBe("ERROR");
  });

  it("is keyed by package and namespace, never by version, and de-duplicates", () => {
    const r = operatorAssets(opts({ subscriptions: [sub("ns", "pg", "pg.v1"), sub("ns", "pg", "pg.v2")] }));
    expect(r.assets).toHaveLength(1);
    expect(r.assets[0]?.externalId).toBe("cid::Operator/pg@ns");
  });

  it("is exempt from the system-Project default but honours explicit include/exclude", () => {
    const subs = [sub("openshift-operators", "a", "a.v1"), sub("team", "b", "b.v1")];
    expect(operatorAssets(opts({ subscriptions: subs })).assets).toHaveLength(2);
    expect(operatorAssets(opts({ subscriptions: subs, exclude: ["openshift-*"] })).assets.map((a) => a.details?.package)).toEqual(["b"]);
    expect(operatorAssets(opts({ subscriptions: subs, include: ["team"] })).assets.map((a) => a.details?.package)).toEqual(["b"]);
  });
});

describe("matchWorkloadOperator", () => {
  const byCsv = new Map([["ns/pg.v1", "cid::Operator/pg@ns"]]);
  const owned = (kind: string, name: string) => ({ metadata: { ownerReferences: [{ kind, name }] } });
  it("links via a ClusterServiceVersion ownerReference only", () => {
    expect(matchWorkloadOperator(owned("ClusterServiceVersion", "pg.v1"), "ns", byCsv)).toBe("cid::Operator/pg@ns");
    expect(matchWorkloadOperator(owned("ClusterServiceVersion", "other"), "ns", byCsv)).toBeUndefined();
    expect(matchWorkloadOperator(owned("Deployment", "pg.v1"), "ns", byCsv)).toBeUndefined();
    expect(matchWorkloadOperator(owned("ClusterServiceVersion", "pg.v1"), "elsewhere", byCsv)).toBeUndefined();
    expect(matchWorkloadOperator({ metadata: { name: "pg.v1" } }, "ns", byCsv)).toBeUndefined();
  });
});

const stream = (name: string, tags: Record<string, string[]>, spec: unknown[] = []) => ({
  metadata: { name, uid: "u" },
  spec: { tags: spec },
  status: { tags: Object.entries(tags).map(([tag, imgs]) => ({ tag, items: imgs.map((i) => ({ image: i })) })) },
});

describe("imageStreamAsset", () => {
  it("maps tags, source refs, digests and unresolved tags", () => {
    const is = stream("app", { latest: [dg("a"), dg("b")], empty: [] }, [
      { name: "ext", from: { kind: "DockerImage", name: "quay.io/acme/x:1" } },
    ]);
    const a = imageStreamAsset(ctx, "shop", is);
    expect(imageStreamAsset(ctx, "shop", stream("c", {}, [{ name: "x", from: { kind: "DockerImage", name: "https://u:p@reg.example.com/a:1" } }])).details?.tags).toEqual([
      { name: "x", sourceKind: "DockerImage", sourceRef: "https://reg.example.com/a:1", digest: null, resolved: false },
    ]);
    expect(validateDiscoveredAsset(a)).toBe(true);
    expect(a).toMatchObject({ category: "PACKAGE_REGISTRY", resourceType: "ImageStream", externalId: "cid::shop:ImageStream/app", instances: [] });
    expect(a.details?.tags).toEqual([
      { name: "empty", sourceKind: null, sourceRef: null, digest: null, resolved: false },
      { name: "ext", sourceKind: "DockerImage", sourceRef: "quay.io/acme/x:1", digest: null, resolved: false },
      { name: "latest", sourceKind: null, sourceRef: null, digest: dg("a"), resolved: true },
    ]);
    expect(imageStreamDigests(is).sort()).toEqual([dg("a"), dg("b")]);
  });
});

const pod = (workloadKey: string | null, imageID: string, live = true): ProjectPod => ({
  name: "p",
  workloadKey,
  labels: {},
  live,
  raw: { status: { containerStatuses: [{ name: "c", imageID }] } },
});

describe("matchWorkloadImageStreams", () => {
  const streams = new Map([
    ["app", [dg("a")]],
    ["twin1", [dg("c")]],
    ["twin2", [dg("c")]],
  ]);
  it("links an exact digest held by exactly one stream", () => {
    const m = matchWorkloadImageStreams([pod("Deployment/web", `image-registry.svc:5000/shop/app@${dg("a")}`)], streams);
    expect(m.get("Deployment/web")).toEqual(["app"]);
  });
  it("skips ambiguous, unmatched, finished and unowned pods", () => {
    const m = matchWorkloadImageStreams(
      [
        pod("Deployment/amb", `r/x@${dg("c")}`),
        pod("Deployment/none", `r/x@${dg("f")}`),
        pod("Deployment/done", `r/x@${dg("a")}`, false),
        pod(null, `r/x@${dg("a")}`),
      ],
      streams,
    );
    expect(m.size).toBe(0);
  });
});

describe("stripGitUrl", () => {
  it("removes userinfo, query and fragment", () => {
    expect(stripGitUrl("https://user:tok@github.com/acme/app.git?x=1#f")).toBe("https://github.com/acme/app.git");
    expect(stripGitUrl("git@github.com:acme/app.git")).toBe("github.com:acme/app.git");
    expect(stripGitUrl("")).toBeNull();
    expect(stripGitUrl(undefined)).toBeNull();
  });
});

const bc = (name: string, over: Record<string, unknown> = {}) => ({
  metadata: { name, uid: "u" },
  spec: {
    strategy: { type: "Source", sourceStrategy: { from: { kind: "ImageStreamTag", name: "base:latest", namespace: "openshift" } } },
    output: { to: { kind: "ImageStreamTag", name: "app:latest" } },
    source: { git: { uri: "https://u:p@github.com/acme/app.git" } },
    triggers: [{ type: "GitHub", github: { secret: "CANARY" } }, { type: "ConfigChange" }, { type: "GitHub" }],
    ...over,
  },
  status: { lastVersion: 7 },
});

describe("buildConfigAsset and buildEdges", () => {
  it("maps allowlisted facts only", () => {
    const a = buildConfigAsset(ctx, "shop", bc("app"));
    expect(validateDiscoveredAsset(a)).toBe(true);
    expect(a).toMatchObject({ category: "JOB", resourceType: "BuildConfig", externalId: "cid::shop:BuildConfig/app" });
    expect(a.details).toMatchObject({
      strategy: "Source",
      triggers: ["GitHub", "ConfigChange"],
      outputKind: "ImageStreamTag",
      outputImageStream: "shop/app",
      inputImageStream: "openshift/base",
      gitSource: "https://github.com/acme/app.git",
      lastVersion: 7,
    });
    expect(JSON.stringify(a)).not.toContain("CANARY");
  });
  it("reports no ImageStream for an external-registry output", () => {
    const a = buildConfigAsset(ctx, "shop", bc("x", { output: { to: { kind: "DockerImage", name: "quay.io/a/b" } } }));
    expect(a.details).toMatchObject({ outputKind: "DockerImage", outputImageStream: null });
  });
  it("declares input and output edges on the BuildConfig, de-duplicated", () => {
    const e = buildEdges("cid", "shop", [bc("app")]);
    expect(e.get("app")).toEqual([
      { type: "DEPENDS_ON", targetExternalId: "cid::openshift:ImageStream/base" },
      { type: "DEPENDS_ON", targetExternalId: "cid::shop:ImageStream/app" },
    ]);
    const same = buildEdges("cid", "shop", [
      bc("loop", { strategy: { type: "Source", sourceStrategy: { from: { kind: "ImageStreamTag", name: "app:base" } } } }),
    ]);
    expect(same.get("loop")).toEqual([{ type: "DEPENDS_ON", targetExternalId: "cid::shop:ImageStream/app" }]);
  });
});
