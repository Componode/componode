import { describe, expect, it } from "vitest";
import { validateDiscoveredAsset, type DiscoveredAsset } from "@componode/core";
import { ClusterRequestError } from "../src/client.js";
import { baseReplies, runDetailed, WEB_REF, DB_REF, entry, type Reply } from "./pod-fixtures.js";

// Spec 099 — importer-level observed topology: Route → Service → live pod →
// workload, emitted as ATTACHED_TO on the workload's aggregate instance.
// Spec 101 adds RUNS_ON and MOUNTS to the same set (see the last describe).

const lpod = (name: string, kind: string, owner: string, labels: Record<string, string>, status: Record<string, unknown> = {}) => ({
  metadata: { name, labels, ownerReferences: [{ kind, name: owner, controller: true }] },
  spec: { containers: [{ name: "c", image: "quay.io/acme/x:1" }] },
  status: { phase: "Running", ...status },
});

const route = (name: string, service: string, extra: Record<string, unknown> = {}) => ({
  metadata: { name },
  spec: { host: `${name}.apps.example.com`, to: { kind: "Service", name: service }, ...extra },
});

const svc = (name: string, selector: Record<string, string>) => ({ metadata: { name }, spec: { selector } });

const routeId = (name: string) => `cid-1::shop:Route/${name}`;

function topologyReplies(over: Record<string, Reply> = {}): Record<string, Reply> {
  return baseReplies({
    "/namespaces/shop/routes": [route("web", "web")],
    "/api/v1/namespaces/shop/services": [svc("web", { app: "web" }), svc("db", { app: "db" })],
    "/api/v1/namespaces/shop/pods": [
      lpod("web-1", "ReplicaSet", "web-5d", { app: "web" }),
      lpod("db-0", "StatefulSet", "db", { app: "db" }),
    ],
    ...over,
  });
}

const ON = { importObservedTopology: true };

function find(assets: DiscoveredAsset[], resourceType: string, name: string) {
  const a = assets.find((x) => x.resourceType === resourceType && x.name.endsWith(name));
  if (!a) throw new Error(`asset ${resourceType}/${name} not yielded`);
  return a;
}
const full = (a: DiscoveredAsset) => a.instances[0]?.observedTopology;
// Route attachments only (spec 099); placement and mounts are asserted separately.
const topo = (a: DiscoveredAsset) => full(a)?.filter((e) => e.type === "ATTACHED_TO");
const cap = (a: DiscoveredAsset, key: string) =>
  (((a.details as Record<string, unknown>).capabilities ?? {}) as Record<string, { status: string; message?: string } | undefined>)[key];

describe("importObservedTopology on — emission (US1)", () => {
  it("attaches each workload to the Routes that reach it and empties the rest", async () => {
    const { assets } = await runDetailed(topologyReplies(), ON, {});
    const web = find(assets, "Deployment", "web");
    const db = find(assets, "StatefulSet", "db");
    expect(topo(web)).toEqual([{ type: "ATTACHED_TO", targetExternalId: routeId("web") }]);
    expect(topo(db)).toEqual([]);
    for (const a of assets) expect(validateDiscoveredAsset(a)).toBe(true);
  });

  it("only targets Routes yielded in the same run", async () => {
    const { assets } = await runDetailed(
      topologyReplies({ "/namespaces/shop/routes": [route("web", "web"), route("web2", "db")] }),
      ON,
      {},
    );
    const yielded = new Set(assets.map((a) => a.externalId));
    for (const a of assets) for (const t of topo(a) ?? []) expect(yielded.has(t.targetExternalId)).toBe(true);
    expect(topo(find(assets, "StatefulSet", "db"))).toEqual([{ type: "ATTACHED_TO", targetExternalId: routeId("web2") }]);
  });

  it("is deterministic across identical runs", async () => {
    const a = await runDetailed(topologyReplies(), ON, {});
    const b = await runDetailed(topologyReplies(), ON, {});
    expect(JSON.stringify(a.assets)).toBe(JSON.stringify(b.assets));
  });

  it("follows alternate backends and every owner chain (DeploymentConfig, CronJob, DaemonSet)", async () => {
    const { assets } = await runDetailed(
      topologyReplies({
        "/namespaces/shop/deploymentconfigs": [{ metadata: { name: "legacy" }, spec: { replicas: 1 }, status: {} }],
        "/namespaces/shop/cronjobs": [{ metadata: { name: "nightly" }, spec: { schedule: "* * * * *" } }],
        "/namespaces/shop/daemonsets": [{ metadata: { name: "agent" }, status: {} }],
        "/namespaces/shop/routes": [
          route("shop", "web", { alternateBackends: [{ kind: "Service", name: "legacy", weight: 20 }, { kind: "Service", name: "batch", weight: 10 }, { kind: "Service", name: "agent", weight: 10 }] }),
        ],
        "/api/v1/namespaces/shop/services": [
          svc("web", { app: "web" }),
          svc("legacy", { deploymentconfig: "legacy" }),
          svc("batch", { job: "nightly" }),
          svc("agent", { app: "agent" }),
        ],
        "/api/v1/namespaces/shop/pods": [
          lpod("web-1", "ReplicaSet", "web-5d", { app: "web" }),
          lpod("legacy-1-x", "ReplicationController", "legacy-1", { deploymentconfig: "legacy" }),
          lpod("nightly-1-x", "Job", "nightly-1", { job: "nightly" }),
          lpod("agent-x", "DaemonSet", "agent", { app: "agent" }),
        ],
        "/api/v1/namespaces/shop/replicationcontrollers": [{ metadata: { name: "legacy-1", ownerReferences: [{ kind: "DeploymentConfig", name: "legacy" }] } }],
        "/apis/batch/v1/namespaces/shop/jobs": [{ metadata: { name: "nightly-1", ownerReferences: [{ kind: "CronJob", name: "nightly" }] } }],
      }),
      ON,
      {},
    );
    const want = [{ type: "ATTACHED_TO", targetExternalId: routeId("shop") }];
    for (const [type, name] of [["Deployment", "web"], ["DeploymentConfig", "legacy"], ["CronJob", "nightly"], ["DaemonSet", "agent"]] as const) {
      expect(topo(find(assets, type, name))).toEqual(want);
    }
    for (const a of assets) expect(validateDiscoveredAsset(a)).toBe(true);
  });

  it("reports nothing attached when the Route API is not served", async () => {
    const { assets } = await runDetailed(
      topologyReplies({ "/namespaces/shop/routes": new ClusterRequestError(404, "routes") }),
      ON,
      {},
    );
    expect(topo(find(assets, "Deployment", "web"))).toEqual([]);
  });

  it("never attaches across Projects", async () => {
    const { assets } = await runDetailed(
      topologyReplies({
        "/api/v1/namespaces/shop/services": [],
        "/api/v1/namespaces/other/services": [svc("web", { app: "web" })],
      }),
      ON,
      {},
    );
    expect(topo(find(assets, "Deployment", "web"))).toEqual([]);
  });

  it("does not require the SBOM option and reads the pod chain once when both are on", async () => {
    const solo = await runDetailed(topologyReplies(), ON, {});
    expect(topo(find(solo.assets, "Deployment", "web"))?.length).toBe(1);
    expect(solo.assets.some((a) => a.bomEntries)).toBe(false);

    const good = { entries: [entry("pkg:npm/express@4.18.2")], edges: [], marker: { status: "OK" as const } };
    const pods = [
      lpod("web-1", "ReplicaSet", "web-5d", { app: "web" }, { containerStatuses: [{ name: "c", imageID: WEB_REF }] }),
      lpod("db-0", "StatefulSet", "db", { app: "db" }, { containerStatuses: [{ name: "c", imageID: DB_REF }] }),
    ];
    const both = await runDetailed(
      topologyReplies({ "/api/v1/namespaces/shop/pods": pods }),
      { ...ON, includePodImageSbom: true },
      { [WEB_REF]: good, [DB_REF]: good },
    );
    const podReads = both.reader.paths.filter((p) => p.split("?")[0]!.endsWith("/pods"));
    expect(podReads).toHaveLength(1);
    for (const kind of ["replicasets", "replicationcontrollers", "jobs"]) {
      expect(both.reader.paths.filter((p) => p.split("?")[0]!.endsWith(`/${kind}`))).toHaveLength(1);
    }
    expect(topo(find(both.assets, "Deployment", "web"))?.length).toBe(1);
    expect(find(both.assets, "Deployment", "web").bomEntries?.length).toBeGreaterThan(0);
    expect(cap(find(both.assets, "Cluster", "prod-abc"), "podImageSbom")).toBeDefined();
  });

  it("logs counts and statuses only", async () => {
    const { logs } = await runDetailed(topologyReplies(), ON, {});
    const line = logs.find((l) => l[0] === "openshift observed topology");
    expect(line).toBeDefined();
    const dump = JSON.stringify(line);
    for (const secret of ["app", "web-1", "tok", "web.apps.example.com"]) expect(dump).not.toContain(`"${secret}"`);
  });
});

describe("importObservedTopology on — degradation (US2)", () => {
  const chainFailures: [string, string, number, string][] = [
    ["services 403", "/api/v1/namespaces/shop/services", 403, "FORBIDDEN"],
    ["services 404", "/api/v1/namespaces/shop/services", 404, "UNAVAILABLE"],
    ["services 500", "/api/v1/namespaces/shop/services", 500, "ERROR"],
    ["pods 403", "/api/v1/namespaces/shop/pods", 403, "FORBIDDEN"],
    ["replicasets 404", "/apis/apps/v1/namespaces/shop/replicasets", 404, "UNAVAILABLE"],
    ["jobs 500", "/apis/batch/v1/namespaces/shop/jobs", 500, "ERROR"],
  ];

  for (const [label, path, status, expected] of chainFailures) {
    it(`${label}: run succeeds, topology omitted with a marker, inventory intact`, async () => {
      const { assets } = await runDetailed(topologyReplies({ [path]: new ClusterRequestError(status, "x") }), ON, {});
      const web = find(assets, "Deployment", "web");
      const db = find(assets, "StatefulSet", "db");
      for (const w of [web, db]) {
        expect(w.instances[0]).not.toHaveProperty("observedTopology");
        expect(cap(w, "observedTopology")).toMatchObject({ status: expected });
        expect(cap(w, "observedTopology")?.message).toContain("shop");
        expect(validateDiscoveredAsset(w)).toBe(true);
      }
      expect(find(assets, "Route", "web")).toBeDefined();
      expect(cap(find(assets, "Cluster", "prod-abc"), "observedTopology")).toMatchObject({ status: expected });
    });
  }

  it("a healthy run reports an OK marker on the Cluster only", async () => {
    const { assets } = await runDetailed(topologyReplies(), ON, {});
    expect(cap(find(assets, "Cluster", "prod-abc"), "observedTopology")).toEqual({ status: "OK" });
    expect(cap(find(assets, "Deployment", "web"), "observedTopology")).toBeUndefined();
  });

  it("degrades one Project without affecting a fully-read sibling", async () => {
    const { assets } = await runDetailed(
      topologyReplies({
        "/project.openshift.io/v1/projects": [{ metadata: { name: "shop" } }, { metadata: { name: "blog" } }],
        "/namespaces/blog/deployments": [{ metadata: { name: "site" }, spec: { replicas: 1 }, status: { readyReplicas: 1 } }],
        "/namespaces/blog/statefulsets": [],
        "/namespaces/blog/daemonsets": [],
        "/namespaces/blog/deploymentconfigs": [],
        "/namespaces/blog/cronjobs": [],
        "/namespaces/blog/routes": [],
        "/namespaces/blog/persistentvolumeclaims": [],
        "/api/v1/namespaces/blog/pods": [],
        "/api/v1/namespaces/blog/services": new ClusterRequestError(403, "services"),
      }),
      ON,
      {},
    );
    expect(find(assets, "Deployment", "site").instances[0]).not.toHaveProperty("observedTopology");
    expect(topo(find(assets, "Deployment", "web"))?.length).toBe(1);
    expect(cap(find(assets, "Cluster", "prod-abc"), "observedTopology")).toMatchObject({ status: "FORBIDDEN" });
  });

  it("a shared pod-read failure degrades both the SBOM and topology markers", async () => {
    const { assets } = await runDetailed(
      topologyReplies({ "/api/v1/namespaces/shop/pods": new ClusterRequestError(403, "pods") }),
      { ...ON, includePodImageSbom: true },
      {},
    );
    const web = find(assets, "Deployment", "web");
    expect(cap(web, "bomInventory")).toMatchObject({ status: "FORBIDDEN" });
    expect(cap(web, "observedTopology")).toMatchObject({ status: "FORBIDDEN" });
    expect(web.bomEntries).toBeUndefined();
    expect(web.instances[0]).not.toHaveProperty("observedTopology");
  });

  it("still fails the run on 401", async () => {
    await expect(
      runDetailed(topologyReplies({ "/api/v1/namespaces/shop/services": new ClusterRequestError(401, "services") }), ON, {}),
    ).rejects.toThrow();
  });

  it("still fails the run when a Route inventory list is forbidden (ADR-138 A1 unchanged)", async () => {
    await expect(
      runDetailed(topologyReplies({ "/namespaces/shop/routes": new ClusterRequestError(403, "routes") }), ON, {}),
    ).rejects.toThrow(/forbidden/);
  });

  it("never leaks selectors, labels, pod or error details into assets", async () => {
    const { assets } = await runDetailed(
      topologyReplies({ "/api/v1/namespaces/shop/services": new ClusterRequestError(500, "services", "boom sha256~tok body") }),
      ON,
      {},
    );
    const dump = JSON.stringify(assets);
    expect(dump).not.toContain("sha256~tok");
    expect(dump).not.toContain("boom");
    const ok = JSON.stringify((await runDetailed(topologyReplies(), ON, {})).assets);
    expect(ok).not.toContain('"selector"');
    expect(ok).not.toContain("web-1");
  });
});

describe("importObservedTopology off — stability (US4)", () => {
  it("omits every topology field and makes no Services request, by default and when false", async () => {
    for (const config of [{}, { importObservedTopology: false }]) {
      const { assets, reader } = await runDetailed(topologyReplies(), config, {});
      for (const a of assets) {
        expect(a.instances.every((i) => !("observedTopology" in i))).toBe(true);
        expect(cap(a, "observedTopology")).toBeUndefined();
      }
      expect(reader.paths.some((p) => p.endsWith("/services"))).toBe(false);
      expect(reader.paths.some((p) => p.endsWith("/pods"))).toBe(false);
    }
  });

  it("with only the SBOM option on, issues exactly the spec 098 pod requests and no Services request", async () => {
    const { reader } = await runDetailed(topologyReplies(), { includePodImageSbom: true }, {});
    expect(reader.paths.some((p) => p.endsWith("/services"))).toBe(false);
    expect(reader.paths.filter((p) => p.endsWith("/pods"))).toHaveLength(1);
  });
});

// Spec 101 — claim mounts and cluster placement on the same authoritative set.
const claim = (name: string) => ({ metadata: { name }, spec: { accessModes: ["ReadWriteOnce"] } });
const claimId = (name: string) => `cid-1::shop:PersistentVolumeClaim/${name}`;
const CLUSTER = "cid-1::Cluster/cluster";
const mpod = (
  name: string,
  kind: string,
  owner: string,
  labels: Record<string, string>,
  claimName: string,
  mountPath: string | undefined,
) => ({
  metadata: { name, labels, ownerReferences: [{ kind, name: owner, controller: true }] },
  spec: {
    volumes: [{ name: "v", persistentVolumeClaim: { claimName } }],
    containers: [{ name: "c", image: "quay.io/acme/x:1", volumeMounts: [{ name: "v", ...(mountPath === undefined ? {} : { mountPath }) }] }],
  },
  status: { phase: "Running" },
});

describe("importObservedTopology on — storage mounts and placement (spec 101)", () => {
  it("places every workload on the Cluster and reports claim mounts with their path", async () => {
    const { assets } = await runDetailed(
      topologyReplies({
        "/namespaces/shop/persistentvolumeclaims": [claim("data")],
        "/api/v1/namespaces/shop/pods": [
          lpod("web-1", "ReplicaSet", "web-5d", { app: "web" }),
          mpod("db-0", "StatefulSet", "db", { app: "db" }, "data", "/var/lib/data"),
        ],
      }),
      ON,
      {},
    );
    const cluster = find(assets, "Cluster", "prod-abc");
    expect(cluster.externalId).toBe(CLUSTER);
    expect(full(find(assets, "Deployment", "web"))).toEqual([
      { type: "RUNS_ON", targetExternalId: CLUSTER },
      { type: "ATTACHED_TO", targetExternalId: routeId("web") },
    ]);
    expect(full(find(assets, "StatefulSet", "db"))).toEqual([
      { type: "RUNS_ON", targetExternalId: CLUSTER },
      { type: "MOUNTS", targetExternalId: claimId("data"), destination: "/var/lib/data" },
    ]);
    const yielded = new Set(assets.map((a) => a.externalId));
    for (const a of assets) for (const t of full(a) ?? []) expect(yielded.has(t.targetExternalId)).toBe(true);
    for (const a of assets) expect(validateDiscoveredAsset(a)).toBe(true);
  });

  it("keeps placement for a workload scaled to zero, with no mounts", async () => {
    const { assets } = await runDetailed(
      topologyReplies({ "/namespaces/shop/persistentvolumeclaims": [claim("data")], "/api/v1/namespaces/shop/pods": [] }),
      ON,
      {},
    );
    expect(full(find(assets, "StatefulSet", "db"))).toEqual([{ type: "RUNS_ON", targetExternalId: CLUSTER }]);
  });

  it("omits topology for only the workload mounting an unimported claim, with a marker", async () => {
    const { assets } = await runDetailed(
      topologyReplies({
        "/namespaces/shop/persistentvolumeclaims": [claim("data")],
        "/api/v1/namespaces/shop/pods": [
          mpod("web-1", "ReplicaSet", "web-5d", { app: "web" }, "ghost", "/g"),
          mpod("db-0", "StatefulSet", "db", { app: "db" }, "data", "/d"),
        ],
      }),
      ON,
      {},
    );
    const web = find(assets, "Deployment", "web");
    expect(web.instances[0]).not.toHaveProperty("observedTopology");
    expect(cap(web, "observedTopology")).toMatchObject({ status: "UNAVAILABLE" });
    expect(JSON.stringify(cap(web, "observedTopology"))).not.toContain("ghost");
    expect(full(find(assets, "StatefulSet", "db"))?.length).toBe(2);
    expect(cap(find(assets, "Cluster", "prod-abc"), "observedTopology")).toMatchObject({ status: "UNAVAILABLE" });
    expect(validateDiscoveredAsset(web)).toBe(true);
  });

  it("treats a mount without a path as unresolved", async () => {
    const { assets } = await runDetailed(
      topologyReplies({
        "/namespaces/shop/persistentvolumeclaims": [claim("data")],
        "/api/v1/namespaces/shop/pods": [mpod("db-0", "StatefulSet", "db", { app: "db" }, "data", undefined)],
      }),
      ON,
      {},
    );
    expect(find(assets, "StatefulSet", "db").instances[0]).not.toHaveProperty("observedTopology");
  });

  it("logs counts only for mounts and placement", async () => {
    const { logs } = await runDetailed(
      topologyReplies({
        "/namespaces/shop/persistentvolumeclaims": [claim("data")],
        "/api/v1/namespaces/shop/pods": [mpod("db-0", "StatefulSet", "db", { app: "db" }, "data", "/secret-path")],
      }),
      ON,
      {},
    );
    const line = logs.find((l) => l[0] === "openshift observed topology");
    expect(line?.[1]).toMatchObject({ placedWorkloads: 2, mountedClaims: 1, unresolvedWorkloads: 0 });
    expect(JSON.stringify(line)).not.toContain("secret-path");
  });
});
