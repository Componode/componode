import { describe, expect, it, vi } from "vitest";
import {
  NOOP_LOGGER,
  validateDiscoveredAsset,
  type DiscoveredAsset,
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
