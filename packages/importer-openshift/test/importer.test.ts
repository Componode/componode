import { describe, expect, it, vi } from "vitest";
import {
  NOOP_LOGGER,
  validateDiscoveredAsset,
  type DiscoveredAsset,
  type DiscoveredBomEntry,
  type ImageBomResult,
  type ImporterContext,
} from "@componode/core";
import { ClusterRequestError } from "../src/client.js";
import type { ApiReader } from "../src/discovery.js";
import { OpenshiftImporter } from "../src/importer.js";

const ENDPOINT = "https://api.ocp.example.com:6443";
const SECRETS = { token: "sha256~tok" };

type Reply = unknown | Error;
interface FakeCluster {
  reader: ApiReader & { paths: string[]; closed: boolean; close(): void };
}

/** Path-substring → reply. Lists strip the query before matching. */
function fakeCluster(replies: Record<string, Reply>): FakeCluster["reader"] {
  const paths: string[] = [];
  const find = (path: string, kind: string) => {
    paths.push(path);
    const clean = path.split("?")[0] as string;
    for (const [needle, r] of Object.entries(replies)) {
      if (clean.endsWith(needle)) {
        if (r instanceof Error) throw r;
        return r;
      }
    }
    // Namespaces back every Project listing; an unconfigured cluster has none.
    if (clean.endsWith("/api/v1/namespaces")) return [];
    throw new ClusterRequestError(404, kind);
  };
  return {
    paths,
    closed: false,
    close() {
      this.closed = true;
    },
    get: async (p, k) => find(p, k),
    list: async (p, k) => find(p, k) as unknown[],
  };
}

const empty = (project: string) => ({
  [`/namespaces/${project}/deployments`]: [],
  [`/namespaces/${project}/statefulsets`]: [],
  [`/namespaces/${project}/daemonsets`]: [],
  [`/namespaces/${project}/deploymentconfigs`]: [],
  [`/namespaces/${project}/cronjobs`]: [],
  [`/namespaces/${project}/routes`]: [],
  [`/namespaces/${project}/persistentvolumeclaims`]: [],
});

const clusterInfo = {
  "clusterversions/version": { spec: { clusterID: "cid-1", channel: "stable-4.18" }, status: { desired: { version: "4.18.3" } } },
  "infrastructures/cluster": { status: { platform: "AWS", infrastructureName: "prod-abc" } },
};

const shopReplies = {
  "/namespaces/shop/deployments": [{ metadata: { name: "web" }, spec: { replicas: 2 }, status: { readyReplicas: 2 } }],
  "/namespaces/shop/statefulsets": [],
  "/namespaces/shop/daemonsets": [],
  "/namespaces/shop/deploymentconfigs": [{ metadata: { name: "legacy" }, spec: { replicas: 1 }, status: { readyReplicas: 1 } }],
  "/namespaces/shop/cronjobs": [],
  "/namespaces/shop/routes": [{ metadata: { name: "web" }, spec: { host: "web.apps.example.com", tls: { termination: "edge" } } }],
  "/namespaces/shop/persistentvolumeclaims": [{ metadata: { name: "data" }, spec: {} }],
};

function ctx(over: Partial<ImporterContext> = {}) {
  const events: string[] = [];
  const context: ImporterContext = {
    runId: "run-1",
    logger: NOOP_LOGGER,
    signal: new AbortController().signal,
    reportPhase: vi.fn((p: string) => void events.push(`phase:${p}`)),
    reportSourceIdentity: vi.fn(async () => {
      await Promise.resolve();
      events.push("identity");
    }),
    resolveTarget: vi.fn(),
    ...over,
  };
  return { context, events };
}

async function collect(
  reader: ApiReader,
  config: Record<string, unknown>,
  context: ImporterContext,
  secrets: Record<string, string> = SECRETS,
) {
  const importer = new OpenshiftImporter(() => reader);
  const assets: DiscoveredAsset[] = [];
  for await (const a of importer.run({ endpoint: ENDPOINT, ...config }, secrets, context)) assets.push(a);
  return assets;
}

describe("OpenshiftImporter.run", () => {
  it("reports source identity (cluster ID) before the first yield", async () => {
    const reader = fakeCluster({ ...clusterInfo, "/project.openshift.io/v1/projects": [{ metadata: { name: "shop" } }], ...shopReplies });
    const { context, events } = ctx();
    const importer = new OpenshiftImporter(() => reader);
    const it = importer.run({ endpoint: ENDPOINT }, SECRETS, context);
    const first = await it.next();
    expect(first.done).toBe(false);
    expect(events.indexOf("identity")).toBeGreaterThanOrEqual(0);
    expect(context.reportSourceIdentity).toHaveBeenCalledWith({ externalIdentity: "cid-1", label: "prod-abc" });
    for await (const _ of it) void _;
  });

  it("yields Project, workloads, Routes, PVCs per Project, then the Cluster — all valid", async () => {
    const reader = fakeCluster({ ...clusterInfo, "/project.openshift.io/v1/projects": [{ metadata: { name: "shop", labels: { environment: "prod" } } }], ...shopReplies });
    const { context, events } = ctx();
    const assets = await collect(reader, { environmentMap: { prod: "PRODUCTION" } }, context);

    expect(assets.map((a) => `${a.resourceType}:${a.name}`)).toEqual([
      "Project:shop",
      "Deployment:shop/web",
      "DeploymentConfig:shop/legacy",
      "Route:shop/web",
      "PersistentVolumeClaim:shop/data",
      "Cluster:prod-abc",
    ]);
    for (const a of assets) expect(validateDiscoveredAsset(a)).toBe(true);
    expect(assets.every((a) => a.externalId.startsWith("cid-1::"))).toBe(true);
    expect(assets.every((a) => a.provider === "OPENSHIFT")).toBe(true);
    expect(assets.find((a) => a.resourceType === "Deployment")!.instances[0]!.environment).toBe("PRODUCTION");
    expect(assets.flatMap((a) => a.instances).length).toBe(3); // 2 workloads + 1 route, never pods
    expect(reader.closed).toBe(true);
    expect(events.filter((e) => e.startsWith("phase:"))).toEqual([
      "phase:Initializing",
      "phase:Resolving cluster",
      "phase:Listing projects",
      "phase:Processing shop",
      "phase:Completed",
    ]);
  });

  it("emits the Cluster component even with zero Projects", async () => {
    const reader = fakeCluster({ ...clusterInfo, "/project.openshift.io/v1/projects": [] });
    const assets = await collect(reader, {}, ctx().context);
    expect(assets.map((a) => a.resourceType)).toEqual(["Cluster"]);
  });

  it("skips platform Projects by default and imports them with includeSystemProjects", async () => {
    const projects = [{ metadata: { name: "shop" } }, { metadata: { name: "openshift-monitoring" } }, { metadata: { name: "kube-system" } }, { metadata: { name: "default" } }];
    const base = { ...clusterInfo, "/project.openshift.io/v1/projects": projects, ...shopReplies, ...empty("openshift-monitoring"), ...empty("kube-system"), ...empty("default") };
    const names = (as: DiscoveredAsset[]) => as.filter((a) => a.resourceType === "Project").map((a) => a.name);
    expect(names(await collect(fakeCluster(base), {}, ctx().context))).toEqual(["shop"]);
    expect(names(await collect(fakeCluster(base), { includeSystemProjects: true }, ctx().context))).toEqual(["shop", "openshift-monitoring", "kube-system", "default"]);
    expect(names(await collect(fakeCluster(base), { projectExclude: ["shop"] }, ctx().context))).toEqual([]);
  });

  it("records UNAVAILABLE markers on the Cluster when an API group is not served", async () => {
    const { ["/namespaces/shop/routes"]: _r, ["/namespaces/shop/deploymentconfigs"]: _d, ...rest } = shopReplies;
    void _r; void _d;
    const reader = fakeCluster({ ...clusterInfo, "/project.openshift.io/v1/projects": [{ metadata: { name: "shop" } }], ...rest });
    const assets = await collect(reader, {}, ctx().context);
    expect(assets.some((a) => a.resourceType === "Route")).toBe(false);
    const cluster = assets.at(-1)!;
    expect(cluster.details?.capabilities).toMatchObject({
      routes: { status: "UNAVAILABLE" },
      deploymentConfigs: { status: "UNAVAILABLE" },
    });
  });

  it("falls back to sourceKey, then the canonical endpoint, when the cluster ID is unreadable", async () => {
    const noCv = { "clusterversions/version": new ClusterRequestError(403, "clusterVersion"), "infrastructures/cluster": new ClusterRequestError(404, "infrastructure"), "/project.openshift.io/v1/projects": [] };
    const a = ctx();
    const assets = await collect(fakeCluster(noCv), { sourceKey: "prod-ocp" }, a.context);
    expect(a.context.reportSourceIdentity).toHaveBeenCalledWith({ externalIdentity: "prod-ocp", label: undefined });
    expect(assets[0]!.externalId).toBe("prod-ocp::Cluster/cluster");
    const b = ctx();
    await collect(fakeCluster(noCv), {}, b.context);
    expect(b.context.reportSourceIdentity).toHaveBeenCalledWith({ externalIdentity: "https://api.ocp.example.com:6443/", label: undefined });
  });

  it("fails the run on a forbidden inventory kind — and never yields the Cluster", async () => {
    const reader = fakeCluster({
      ...clusterInfo,
      "/project.openshift.io/v1/projects": [{ metadata: { name: "shop" } }, { metadata: { name: "billing" } }],
      ...shopReplies,
      ...empty("billing"),
      "/namespaces/billing/routes": new ClusterRequestError(403, "routes"),
    });
    const importer = new OpenshiftImporter(() => reader);
    const seen: string[] = [];
    await expect(
      (async () => {
        for await (const a of importer.run({ endpoint: ENDPOINT }, SECRETS, ctx().context)) seen.push(a.resourceType);
      })(),
    ).rejects.toThrow("forbidden: cannot list routes in billing");
    expect(seen).not.toContain("Cluster");
    expect(reader.closed).toBe(true);
  });

  it("never requests secrets, configmaps or pods", async () => {
    const reader = fakeCluster({ ...clusterInfo, "/project.openshift.io/v1/projects": [{ metadata: { name: "shop" } }], ...shopReplies });
    await collect(reader, {}, ctx().context);
    expect(reader.paths.length).toBeGreaterThan(0);
    for (const p of reader.paths) expect(p).not.toMatch(/secrets|configmaps|\/pods/);
  });

  it("stops when the signal is aborted", async () => {
    const reader = fakeCluster({ ...clusterInfo, "/project.openshift.io/v1/projects": [{ metadata: { name: "shop" } }], ...shopReplies });
    const ac = new AbortController();
    ac.abort();
    expect(await collect(reader, {}, ctx({ signal: ac.signal }).context)).toEqual([]);
    expect(reader.paths).toEqual([]);
  });

  it("requires a token credential", async () => {
    const reader = fakeCluster({});
    await expect(collect(reader, {}, ctx().context, {})).rejects.toThrow("openshift importer requires a token credential");
  });

  it("rejects an invalid config before any request", async () => {
    const reader = fakeCluster({});
    await expect(collect(reader, { endpoint: "http://insecure" }, ctx().context)).rejects.toThrow();
    expect(reader.paths).toEqual([]);
  });
});


// Spec 098 — pod-image SBOM inventory on workload assets.
describe("OpenshiftImporter.run — includePodImageSbom (spec 098)", () => {
  const dg = (c: string) => `sha256:${c.repeat(64)}`;
  const entry = (purl: string): DiscoveredBomEntry => ({
    purl,
    name: purl.split("/").pop()!.split("@")[0]!,
    evidenceSource: "IMAGE_LAYER",
    evidenceDetail: "referrers:x",
  });
  const ownedPod = (name: string, kind: string, owner: string, image: string, digestChar: string) => ({
    metadata: { name, ownerReferences: [{ kind, name: owner, controller: true }] },
    spec: { containers: [{ name: "c", image }] },
    status: { containerStatuses: [{ name: "c", imageID: `${image.split(":")[0]}@${dg(digestChar)}` }] },
  });

  const shopAll = {
    "/namespaces/shop/deployments": [
      { metadata: { name: "web" }, spec: { replicas: 2 }, status: { readyReplicas: 2 } },
      { metadata: { name: "idle" }, spec: { replicas: 0 }, status: {} },
    ],
    "/namespaces/shop/statefulsets": [{ metadata: { name: "db" }, spec: { replicas: 1 }, status: { readyReplicas: 1 } }],
    "/namespaces/shop/daemonsets": [{ metadata: { name: "agent" }, status: { desiredNumberScheduled: 1, numberReady: 1 } }],
    "/namespaces/shop/deploymentconfigs": [{ metadata: { name: "legacy" }, spec: { replicas: 1 }, status: { readyReplicas: 1 } }],
    "/namespaces/shop/cronjobs": [{ metadata: { name: "nightly" }, spec: { schedule: "0 2 * * *" } }],
    "/namespaces/shop/routes": [{ metadata: { name: "web" }, spec: { host: "web.apps.example.com" } }],
    "/namespaces/shop/persistentvolumeclaims": [{ metadata: { name: "data" }, spec: {} }],
    "/api/v1/namespaces/shop/pods": [
      ownedPod("web-1", "ReplicaSet", "web-5d", "quay.io/acme/web:1", "a"),
      ownedPod("legacy-1-x", "ReplicationController", "legacy-1", "quay.io/acme/legacy:1", "b"),
      ownedPod("nightly-1-x", "Job", "nightly-1", "quay.io/acme/job:1", "c"),
      ownedPod("db-0", "StatefulSet", "db", "quay.io/acme/db:1", "d"),
      ownedPod("agent-x", "DaemonSet", "agent", "quay.io/acme/agent:1", "e"),
    ],
    "/apis/apps/v1/namespaces/shop/replicasets": [{ metadata: { name: "web-5d", ownerReferences: [{ kind: "Deployment", name: "web" }] } }],
    "/api/v1/namespaces/shop/replicationcontrollers": [{ metadata: { name: "legacy-1", ownerReferences: [{ kind: "DeploymentConfig", name: "legacy" }] } }],
    "/apis/batch/v1/namespaces/shop/jobs": [{ metadata: { name: "nightly-1", ownerReferences: [{ kind: "CronJob", name: "nightly" }] } }],
  };
  const projects = { "/project.openshift.io/v1/projects": [{ metadata: { name: "shop", labels: { environment: "prod" } } }] };
  const cluster = () => fakeCluster({ ...clusterInfo, ...projects, ...shopAll });

  const fetchOk = vi.fn(async (digestRef: string): Promise<ImageBomResult> => ({
    entries: [entry(`pkg:npm/pkg-${digestRef.slice(-3)}@1.0.0`)],
    edges: [],
    marker: { status: "OK" },
  }));

  async function run(
    reader: ApiReader,
    config: Record<string, unknown>,
    fetchImageBom?: (r: string, o: { signal: AbortSignal }) => Promise<ImageBomResult>,
  ) {
    const importer = new OpenshiftImporter(() => reader, fetchImageBom);
    const out: DiscoveredAsset[] = [];
    for await (const a of importer.run({ endpoint: ENDPOINT, ...config }, SECRETS, ctx().context)) out.push(a);
    return out;
  }

  it("attaches bomEntries to all five workload kinds and to no other asset", async () => {
    fetchOk.mockClear();
    const assets = await run(cluster(), { includePodImageSbom: true }, fetchOk);
    for (const a of assets) expect(validateDiscoveredAsset(a)).toBe(true);
    const withBom = assets.filter((a) => a.bomEntries && a.bomEntries.length > 0).map((a) => `${a.resourceType}:${a.name}`).sort();
    expect(withBom).toEqual(
      ["CronJob:shop/nightly", "DaemonSet:shop/agent", "Deployment:shop/web", "DeploymentConfig:shop/legacy", "StatefulSet:shop/db"].sort(),
    );
    for (const a of assets.filter((x) => !["CONTAINER"].includes(x.category))) {
      expect(a.bomEntries).toBeUndefined();
      expect(a.relationships).toBeUndefined();
    }
    const web = assets.find((a) => a.name === "shop/web" && a.resourceType === "Deployment")!;
    expect((web.details as Record<string, unknown>).capabilities).toEqual({ bomInventory: { status: "OK" } });
    expect(web.bomEntries?.[0]?.evidenceDetail).toBe("openshift:pod-spec:image:quay.io/acme/web:1");
    expect(fetchOk).toHaveBeenCalledTimes(5);
  });

  it("leaves a scaled-to-zero workload (no pods) identical to the opt-in-off asset", async () => {
    const on = await run(cluster(), { includePodImageSbom: true }, fetchOk);
    const off = await run(cluster(), {});
    const pick = (as: DiscoveredAsset[]) => as.find((a) => a.name === "shop/idle")!;
    expect(pick(on)).toEqual(pick(off));
    expect(pick(on).bomEntries).toBeUndefined();
    expect((pick(on).details as Record<string, unknown>).capabilities).toBeUndefined();
  });

  it("makes no pod, controller or registry request when the opt-in is off, and matches the 097 output", async () => {
    fetchOk.mockClear();
    const reader = cluster();
    const withFetchInjected = await run(reader, {}, fetchOk);
    expect(fetchOk).not.toHaveBeenCalled();
    for (const p of reader.paths) expect(p).not.toMatch(/\/pods|replicasets|replicationcontrollers|\/jobs/);
    const plain = await run(cluster(), {});
    expect(withFetchInjected).toEqual(plain);
    for (const a of plain) {
      expect(a.bomEntries).toBeUndefined();
      expect(a.relationships).toBeUndefined();
    }
  });

  it("never reads pods of Projects that the include/exclude/system rules drop", async () => {
    const reader = fakeCluster({
      ...clusterInfo,
      "/project.openshift.io/v1/projects": [{ metadata: { name: "shop" } }, { metadata: { name: "openshift-monitoring" } }],
      ...shopAll,
      ...empty("openshift-monitoring"),
    });
    await run(reader, { includePodImageSbom: true, projectExclude: ["shop"] }, fetchOk);
    for (const p of reader.paths) expect(p).not.toMatch(/\/(shop|openshift-monitoring)\/(pods|replicasets|replicationcontrollers|jobs)/);
  });

  it("is idempotent across identical runs", async () => {
    const a = await run(cluster(), { includePodImageSbom: true }, fetchOk);
    const b = await run(cluster(), { includePodImageSbom: true }, fetchOk);
    expect(b).toEqual(a);
  });

  it("emits one Cluster podImageSbom capability marker when enabled and none when disabled", async () => {
    const on = await run(cluster(), { includePodImageSbom: true }, fetchOk);
    expect((on.at(-1)!.details as Record<string, unknown>).capabilities).toMatchObject({ podImageSbom: { status: "OK" } });
    const off = await run(cluster(), {});
    expect((off.at(-1)!.details as Record<string, unknown>).capabilities).toBeUndefined();
  });
});
