import { describe, expect, it } from "vitest";
import { validateDiscoveredAsset, type DiscoveredAsset } from "@componode/core";
import {
  claimAsset,
  clusterAsset,
  projectAsset,
  routeAsset,
  workloadAsset,
  type MapContext,
} from "../src/mapping.js";
import type { K8sObject, TaggedWorkload } from "../src/discovery.js";

const ctx: MapContext = {
  identity: "cluster-1",
  endpoint: "https://api.ocp.example.com:6443",
  environmentLabel: "environment",
  environmentMap: { prod: "PRODUCTION", qa: "TEST" },
};

const projectObj: K8sObject = {
  metadata: {
    name: "shop",
    labels: { environment: "prod", team: "payments" },
    annotations: {
      "openshift.io/display-name": "Shop",
      "openshift.io/description": "Storefront",
      "openshift.io/requester": "jane@example.com",
      "kubectl.kubernetes.io/last-applied-configuration": '{"secret":"hunter2"}',
    },
  },
  status: { phase: "Active" },
};

const deployment = (over: K8sObject = {}): TaggedWorkload => ({
  kind: "Deployment",
  apiVersion: "apps/v1",
  obj: {
    metadata: { name: "web", uid: "u-1", labels: { app: "web" } },
    spec: {
      replicas: 3,
      strategy: { type: "RollingUpdate" },
      template: {
        spec: {
          containers: [
            { name: "web", image: "quay.io/acme/web@sha256:abc", env: [{ name: "DB_PASSWORD", value: "hunter2" }], args: ["--token=x"], command: ["run"] },
            { name: "sidecar", image: "quay.io/acme/proxy:1.2" },
          ],
          volumes: [{ name: "s", secret: { secretName: "db-secret" } }],
        },
      },
    },
    status: { readyReplicas: 3, availableReplicas: 3, updatedReplicas: 3, conditions: [{ type: "Available", status: "True", reason: "MinimumReplicasAvailable", message: "long free text" }] },
    ...over,
  },
});

function ok(asset: DiscoveredAsset): DiscoveredAsset {
  expect(validateDiscoveredAsset(asset)).toBe(true);
  return asset;
}

describe("clusterAsset", () => {
  it("emits a Cluster component with no instances and bounded facts", () => {
    const a = ok(
      clusterAsset(ctx, { clusterId: "cluster-1", version: "4.18.3", channel: "stable-4.18", platform: "AWS", infrastructureName: "prod-abc" }, {}),
    );
    expect(a).toMatchObject({
      category: "CONTAINER_ORCHESTRATION",
      provider: "OPENSHIFT",
      resourceType: "Cluster",
      name: "prod-abc",
      externalId: "cluster-1::Cluster/cluster",
      instances: [],
    });
    expect(a.details).toMatchObject({ clusterId: "cluster-1", version: "4.18.3", channel: "stable-4.18", platform: "AWS", apiServerUrl: "https://api.ocp.example.com:6443/" });
    expect(a.details).not.toHaveProperty("capabilities");
  });

  it("falls back to the endpoint host for its name and records capability markers", () => {
    const a = ok(clusterAsset(ctx, {}, { clusterVersion: { status: "FORBIDDEN", message: "no access" } }));
    expect(a.name).toBe("api.ocp.example.com");
    expect(a.details?.capabilities).toEqual({ clusterVersion: { status: "FORBIDDEN", message: "no access" } });
  });
});

describe("projectAsset", () => {
  it("emits a Project component carrying only allowlisted annotations", () => {
    const a = ok(projectAsset(ctx, projectObj));
    expect(a).toMatchObject({
      category: "CONTAINER_ORCHESTRATION",
      provider: "OPENSHIFT",
      resourceType: "Project",
      name: "shop",
      externalId: "cluster-1::shop:Project/shop",
      instances: [],
    });
    expect(a.details).toMatchObject({ project: "shop", displayName: "Shop", description: "Storefront", phase: "Active" });
    const dump = JSON.stringify(a);
    expect(dump).not.toContain("jane@example.com");
    expect(dump).not.toContain("hunter2");
    expect(dump).not.toContain("last-applied");
  });
});

describe("workloadAsset", () => {
  it("maps a Deployment to a CONTAINER component with exactly one aggregate instance", () => {
    const a = ok(workloadAsset(ctx, "shop", projectObj.metadata?.labels, deployment()));
    expect(a).toMatchObject({
      category: "CONTAINER",
      provider: "OPENSHIFT",
      resourceType: "Deployment",
      name: "shop/web",
      externalId: "cluster-1::shop:Deployment/web",
    });
    expect(a.instances).toHaveLength(1);
    const inst = a.instances[0]!;
    expect(inst).toMatchObject({ environment: "PRODUCTION", status: "RUNNING", url: null, version: null });
    expect(inst.externalId).toBe("shop:Deployment/web:0");
    expect(inst.rawConfig).toMatchObject({
      replicas: { desired: 3, ready: 3, available: 3, updated: 3 },
      strategy: "RollingUpdate",
      images: [
        { container: "web", image: "quay.io/acme/web@sha256:abc" },
        { container: "sidecar", image: "quay.io/acme/proxy:1.2" },
      ],
      conditions: [{ type: "Available", status: "True", reason: "MinimumReplicasAvailable" }],
    });
    expect(a.details).toMatchObject({ project: "shop", kind: "Deployment", apiVersion: "apps/v1", uid: "u-1", labels: { app: "web" } });
  });

  it("never copies env vars, args, commands, volumes or condition messages", () => {
    const dump = JSON.stringify(workloadAsset(ctx, "shop", {}, deployment()));
    for (const leak of ["hunter2", "DB_PASSWORD", "--token", "db-secret", "long free text", "\"command\""]) {
      expect(dump).not.toContain(leak);
    }
  });

  it("flags a DeploymentConfig as deprecated and keeps it distinct from a same-named Deployment", () => {
    const dc: TaggedWorkload = {
      kind: "DeploymentConfig",
      apiVersion: "apps.openshift.io/v1",
      obj: { metadata: { name: "web" }, spec: { replicas: 1, strategy: { type: "Rolling" }, template: { spec: { containers: [] } } }, status: { readyReplicas: 1 } },
    };
    const a = ok(workloadAsset(ctx, "shop", {}, dc));
    expect(a.resourceType).toBe("DeploymentConfig");
    expect(a.details?.deprecated).toBe(true);
    expect(a.externalId).not.toBe(workloadAsset(ctx, "shop", {}, deployment()).externalId);
    expect(workloadAsset(ctx, "shop", {}, deployment()).details).not.toHaveProperty("deprecated");
  });

  it("maps StatefulSet, DaemonSet and CronJob", () => {
    const sts = ok(workloadAsset(ctx, "p", {}, { kind: "StatefulSet", apiVersion: "apps/v1", obj: { metadata: { name: "db" }, spec: { replicas: 2, updateStrategy: { type: "RollingUpdate" } }, status: { readyReplicas: 2 } } }));
    expect(sts.instances[0]).toMatchObject({ status: "RUNNING" });
    expect(sts.instances[0]!.rawConfig).toMatchObject({ strategy: "RollingUpdate" });
    const ds = ok(workloadAsset(ctx, "p", {}, { kind: "DaemonSet", apiVersion: "apps/v1", obj: { metadata: { name: "agent" }, status: { desiredNumberScheduled: 3, numberReady: 0 } } }));
    expect(ds.instances[0]).toMatchObject({ status: "ERROR" });
    const cj = ok(workloadAsset(ctx, "p", {}, { kind: "CronJob", apiVersion: "batch/v1", obj: { metadata: { name: "nightly" }, spec: { schedule: "0 2 * * *", suspend: true, concurrencyPolicy: "Forbid", jobTemplate: { spec: { template: { spec: { containers: [{ name: "job", image: "img:1" }] } } } } } } }));
    expect(cj.instances[0]).toMatchObject({ status: "STOPPED" });
    expect(cj.instances[0]!.rawConfig).toMatchObject({ schedule: "0 2 * * *", suspended: true, images: [{ container: "job", image: "img:1" }] });
    expect(cj.instances[0]!.rawConfig).not.toHaveProperty("replicas");
  });

  it("scaled-to-zero workloads are STOPPED", () => {
    const a = workloadAsset(ctx, "shop", {}, deployment({ spec: { replicas: 0 } }));
    expect(a.instances[0]!.status).toBe("STOPPED");
  });

  it("uses the configured environment label (object first, then Project) and falls back to OTHER", () => {
    expect(workloadAsset(ctx, "shop", {}, deployment()).instances[0]!.environment).toBe("OTHER");
    expect(
      workloadAsset(ctx, "shop", {}, deployment({ metadata: { name: "web", labels: { environment: "qa" } } })).instances[0]!.environment,
    ).toBe("TEST");
  });

  it("bounds labels to 20 keys and 256-char values, and conditions to 10", () => {
    const labels = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`k${String(i).padStart(2, "0")}`, "v".repeat(300)]));
    const conditions = Array.from({ length: 15 }, (_, i) => ({ type: `C${i}`, status: "True", reason: "r" }));
    const a = workloadAsset(ctx, "shop", {}, deployment({ metadata: { name: "web", labels }, status: { readyReplicas: 3, conditions } }));
    const stored = a.details?.labels as Record<string, string>;
    expect(Object.keys(stored)).toHaveLength(20);
    expect(Object.values(stored).every((v) => v.length <= 256)).toBe(true);
    expect((a.instances[0]!.rawConfig as { conditions: unknown[] }).conditions).toHaveLength(10);
  });

  it("produces slugs within the 100-char contract and names within 255", () => {
    const longName = "n".repeat(240);
    const a = ok(workloadAsset(ctx, "shop", {}, deployment({ metadata: { name: longName } })));
    expect((a.slug ?? "").length).toBeLessThanOrEqual(100);
    expect(a.name.length).toBeLessThanOrEqual(255);
  });
});

describe("routeAsset", () => {
  const route = (over: K8sObject = {}): K8sObject => ({
    metadata: { name: "web", labels: { environment: "prod" } },
    spec: { host: "web.apps.example.com", path: "/", to: { kind: "Service", name: "web" }, tls: { termination: "edge", key: "-----BEGIN PRIVATE KEY-----", certificate: "CERT" } },
    status: { ingress: [{ conditions: [{ type: "Admitted", status: "True" }] }] },
    ...over,
  });

  it("maps a Route to a NETWORK component whose instance URL is the host", () => {
    const a = ok(routeAsset(ctx, "shop", {}, route()));
    expect(a).toMatchObject({ category: "NETWORK", provider: "OPENSHIFT", resourceType: "Route", name: "shop/web", externalId: "cluster-1::shop:Route/web" });
    expect(a.instances).toHaveLength(1);
    expect(a.instances[0]).toMatchObject({ url: "https://web.apps.example.com", status: "RUNNING", environment: "PRODUCTION" });
    expect(a.details).toMatchObject({ host: "web.apps.example.com", path: "/", tlsTermination: "edge", targetService: "web", admitted: true });
  });

  it("never copies TLS key material", () => {
    const dump = JSON.stringify(routeAsset(ctx, "shop", {}, route()));
    expect(dump).not.toContain("PRIVATE KEY");
    expect(dump).not.toContain("CERT\"");
  });

  it("uses http:// without TLS and omits the URL when there is no host", () => {
    const plain = routeAsset(ctx, "shop", {}, route({ spec: { host: "plain.example.com", to: { name: "web" } } }));
    expect(plain.instances[0]!.url).toBe("http://plain.example.com");
    expect(plain.details?.tlsTermination).toBeNull();
    const none = ok(routeAsset(ctx, "shop", {}, route({ spec: { to: { name: "web" } } })));
    expect(none.instances[0]!.url ?? null).toBeNull();
  });

  it("is ERROR when every router rejected it and null status when none reported", () => {
    const rejected = routeAsset(ctx, "shop", {}, route({ status: { ingress: [{ conditions: [{ type: "Admitted", status: "False" }] }] } }));
    expect(rejected.instances[0]!.status).toBe("ERROR");
    expect(routeAsset(ctx, "shop", {}, route({ status: {} })).instances[0]!.status ?? null).toBeNull();
  });
});

describe("claimAsset", () => {
  it("maps a PVC to a metadata-only STORAGE component with no instances", () => {
    const a = ok(
      claimAsset(ctx, "shop", {
        metadata: { name: "data" },
        spec: { storageClassName: "gp3", accessModes: ["ReadWriteOnce"], volumeMode: "Filesystem", volumeName: "pv-123", resources: { requests: { storage: "10Gi" } } },
        status: { phase: "Bound" },
      }),
    );
    expect(a).toMatchObject({ category: "STORAGE", provider: "OPENSHIFT", resourceType: "PersistentVolumeClaim", name: "shop/data", externalId: "cluster-1::shop:PersistentVolumeClaim/data", instances: [] });
    expect(a.details).toMatchObject({ project: "shop", storageClass: "gp3", accessModes: ["ReadWriteOnce"], requestedStorage: "10Gi", phase: "Bound", volumeMode: "Filesystem" });
  });
});

describe("no per-pod instances", () => {
  it("never emits more than one instance for a workload", () => {
    const a = workloadAsset(ctx, "shop", {}, deployment({ spec: { replicas: 50 }, status: { readyReplicas: 50 } }));
    expect(a.instances).toHaveLength(1);
  });
});

// Spec 098 — optional pod-image BOM on workload assets.
describe("workloadAsset bom (spec 098)", () => {
  const entries: NonNullable<DiscoveredAsset["bomEntries"]> = [
    {
      purl: "pkg:npm/express@4.18.2",
      name: "express",
      version: "4.18.2",
      evidenceSource: "IMAGE_LAYER",
      evidenceDetail: "openshift:pod-spec:image:quay.io/acme/web@sha256:abc",
    },
  ];

  it("is identical to the BOM-less asset when bom is omitted", () => {
    const a = ok(workloadAsset(ctx, "shop", {}, deployment()));
    expect(a.bomEntries).toBeUndefined();
    expect(a.relationships).toBeUndefined();
    expect((a.details as Record<string, unknown>).capabilities).toBeUndefined();
  });

  it("sets bomEntries and the bomInventory marker when entries resolved", () => {
    const a = ok(workloadAsset(ctx, "shop", {}, deployment(), { entries, marker: { status: "OK" } }));
    expect(a.bomEntries).toEqual(entries);
    expect((a.details as Record<string, unknown>).capabilities).toEqual({ bomInventory: { status: "OK" } });
    expect(a.relationships).toBeUndefined();
  });

  it("sets only the marker when no image resolved (field absent keeps prior rows)", () => {
    const marker = { status: "UNAVAILABLE" as const, message: "no SBOM attestation in registry referrers" };
    const a = ok(workloadAsset(ctx, "shop", {}, deployment(), { marker }));
    expect(a.bomEntries).toBeUndefined();
    expect(a.relationships).toBeUndefined();
    expect((a.details as Record<string, unknown>).capabilities).toEqual({ bomInventory: marker });
  });
});

// Spec 099 — optional observed topology on the workload's aggregate instance.
describe("workloadAsset topology (spec 099)", () => {
  const route = "cluster-1::shop:Route/web";

  it("is identical to the topology-less asset when topology is omitted", () => {
    const a = ok(workloadAsset(ctx, "shop", {}, deployment()));
    expect(a.instances[0]).not.toHaveProperty("observedTopology");
    expect((a.details as Record<string, unknown>).capabilities).toBeUndefined();
  });

  it("sets observedTopology on the single instance, including an empty set", () => {
    const a = ok(
      workloadAsset(ctx, "shop", {}, deployment(), undefined, {
        entries: [{ type: "ATTACHED_TO", targetExternalId: route }],
      }),
    );
    expect(a.instances).toHaveLength(1);
    expect(a.instances[0]?.observedTopology).toEqual([{ type: "ATTACHED_TO", targetExternalId: route }]);
    expect((a.details as Record<string, unknown>).capabilities).toBeUndefined();

    const empty = ok(workloadAsset(ctx, "shop", {}, deployment(), undefined, { entries: [] }));
    expect(empty.instances[0]?.observedTopology).toEqual([]);
  });

  it("accepts MOUNTS with a destination and RUNS_ON (spec 101)", () => {
    const entries = [
      { type: "RUNS_ON" as const, targetExternalId: "cluster-1::Cluster/cluster" },
      { type: "MOUNTS" as const, targetExternalId: "cluster-1::shop:PersistentVolumeClaim/data", destination: "/var/lib/data" },
    ];
    const a = ok(workloadAsset(ctx, "shop", {}, deployment(), undefined, { entries }));
    expect(a.instances[0]?.observedTopology).toEqual(entries);
  });

  it("omits the field and records the marker when the chain was unreadable, keeping bomInventory", () => {
    const marker = { status: "FORBIDDEN" as const, message: "forbidden: cannot list services in shop" };
    const a = ok(
      workloadAsset(ctx, "shop", {}, deployment(), { marker: { status: "OK" } }, { marker }),
    );
    expect(a.instances[0]).not.toHaveProperty("observedTopology");
    expect((a.details as Record<string, unknown>).capabilities).toEqual({
      bomInventory: { status: "OK" },
      observedTopology: marker,
    });
  });
});
