import { describe, expect, it } from "vitest";
import { validateDiscoveredAsset } from "@componode/core";
import { workloadAsset, type MapContext } from "../src/mapping.js";
import type { TaggedWorkload } from "../src/discovery.js";
import type { ProjectPod } from "../src/pod-images.js";
import { clusterExternalId, resolveWorkloadStorage } from "../src/storage-topology.js";

// Spec 101 / research R2–R5 — claim mounts and cluster placement resolved from
// already-read live pods. Pure; no cluster, no I/O.

const ID = "cid-1";
const claimId = (name: string) => `${ID}::shop:PersistentVolumeClaim/${name}`;
const RUNS_ON = { type: "RUNS_ON", targetExternalId: clusterExternalId(ID) };

const wl = (kind: TaggedWorkload["kind"], name: string): TaggedWorkload => ({
  kind,
  apiVersion: "apps/v1",
  obj: { metadata: { name } },
});

interface PodSpec {
  volumes?: Record<string, unknown>[];
  containers?: Record<string, unknown>[];
  initContainers?: Record<string, unknown>[];
}

const pod = (name: string, workloadKey: string | null, spec: PodSpec, live = true): ProjectPod => ({
  name,
  workloadKey,
  labels: {},
  live,
  raw: { metadata: { name }, spec },
});

const pvcVol = (name: string, claimName: string) => ({ name, persistentVolumeClaim: { claimName } });
const mount = (name: string, mountPath: string | undefined, extra: Record<string, unknown> = {}) => ({
  name,
  ...(mountPath === undefined ? {} : { mountPath }),
  ...extra,
});

const web = wl("Deployment", "web");
const db = wl("StatefulSet", "db");

const resolve = (pods: ProjectPod[], workloads: TaggedWorkload[] = [web, db], claims = ["data", "logs", "db-0", "db-1"]) =>
  resolveWorkloadStorage({ identity: ID, project: "shop", workloads, pods, claimNames: new Set(claims) });

describe("resolveWorkloadStorage — placement (US2)", () => {
  it("places every workload on the Cluster even with no pods", () => {
    const out = resolve([]);
    expect(out.get("Deployment/web")).toEqual({ entries: [RUNS_ON] });
    expect(out.get("StatefulSet/db")).toEqual({ entries: [RUNS_ON] });
  });

  it("targets a different Cluster per Source identity", () => {
    const a = resolveWorkloadStorage({ identity: "cid-1", project: "shop", workloads: [web], pods: [], claimNames: new Set() });
    const b = resolveWorkloadStorage({ identity: "cid-2", project: "shop", workloads: [web], pods: [], claimNames: new Set() });
    expect(a.get("Deployment/web")).not.toEqual(b.get("Deployment/web"));
  });
});

describe("resolveWorkloadStorage — mounts (US1)", () => {
  it("reports a claim at its container mount path", () => {
    const out = resolve([
      pod("web-1", "Deployment/web", {
        volumes: [pvcVol("v", "data")],
        containers: [{ name: "c", volumeMounts: [mount("v", "/var/lib/data")] }],
      }),
    ]);
    expect(out.get("Deployment/web")).toEqual({
      entries: [RUNS_ON, { type: "MOUNTS", targetExternalId: claimId("data"), destination: "/var/lib/data" }],
    });
  });

  it("reports one entry per distinct path for the same claim", () => {
    const out = resolve([
      pod("web-1", "Deployment/web", {
        volumes: [pvcVol("v", "data")],
        containers: [{ name: "c", volumeMounts: [mount("v", "/b"), mount("v", "/a")] }],
      }),
    ]);
    const entries = (out.get("Deployment/web") as { entries: { destination?: string }[] }).entries;
    expect(entries.filter((e) => "destination" in e).map((e) => e.destination)).toEqual(["/a", "/b"]);
  });

  it("lets two workloads mount the same claim", () => {
    const spec = { volumes: [pvcVol("v", "data")], containers: [{ name: "c", volumeMounts: [mount("v", "/d")] }] };
    const out = resolve([pod("web-1", "Deployment/web", spec), pod("db-0", "StatefulSet/db", spec)]);
    for (const k of ["Deployment/web", "StatefulSet/db"]) {
      expect(out.get(k)).toEqual({ entries: [RUNS_ON, { type: "MOUNTS", targetExternalId: claimId("data"), destination: "/d" }] });
    }
  });

  it("unions per-pod claims of a StatefulSet and de-duplicates repeats", () => {
    const podSpec = (claim: string) => ({
      volumes: [pvcVol("v", claim)],
      containers: [{ name: "c", volumeMounts: [mount("v", "/data")] }],
    });
    const out = resolve([
      pod("db-0", "StatefulSet/db", podSpec("db-0")),
      pod("db-1", "StatefulSet/db", podSpec("db-1")),
      pod("db-1b", "StatefulSet/db", podSpec("db-1")),
    ]);
    expect(out.get("StatefulSet/db")).toEqual({
      entries: [
        RUNS_ON,
        { type: "MOUNTS", targetExternalId: claimId("db-0"), destination: "/data" },
        { type: "MOUNTS", targetExternalId: claimId("db-1"), destination: "/data" },
      ],
    });
  });

  it("counts initContainers and ignores subPath", () => {
    const out = resolve([
      pod("web-1", "Deployment/web", {
        volumes: [pvcVol("v", "data")],
        initContainers: [{ name: "i", volumeMounts: [mount("v", "/init", { subPath: "secret-dir" })] }],
        containers: [{ name: "c" }],
      }),
    ]);
    expect(JSON.stringify(out.get("Deployment/web"))).toContain('"destination":"/init"');
    expect(JSON.stringify(out.get("Deployment/web"))).not.toContain("secret-dir");
  });

  it("emits nothing for a claim volume no container mounts", () => {
    const out = resolve([
      pod("web-1", "Deployment/web", { volumes: [pvcVol("v", "data")], containers: [{ name: "c", volumeMounts: [] }] }),
    ]);
    expect(out.get("Deployment/web")).toEqual({ entries: [RUNS_ON] });
  });
});

describe("resolveWorkloadStorage — fail-closed admission (US3)", () => {
  it("ignores non-claim volumes and never echoes their names or paths", () => {
    const out = resolve([
      pod("web-1", "Deployment/web", {
        volumes: [
          { name: "e", emptyDir: {} },
          { name: "c", configMap: { name: "app-config" } },
          { name: "s", secret: { secretName: "app-secret" } },
          { name: "p", projected: { sources: [] } },
          { name: "d", downwardAPI: { items: [] } },
          { name: "h", hostPath: { path: "/etc/host-secret" } },
          { name: "x", ephemeral: { volumeClaimTemplate: {} } },
        ],
        containers: [
          {
            name: "c",
            volumeMounts: ["e", "c", "s", "p", "d", "h", "x"].map((n) => mount(n, `/m/${n}`)),
          },
        ],
      }),
    ]);
    expect(out.get("Deployment/web")).toEqual({ entries: [RUNS_ON] });
    const text = JSON.stringify([...out]);
    for (const leak of ["app-config", "app-secret", "host-secret"]) expect(text).not.toContain(leak);
  });

  it("does not count finished or terminating pods", () => {
    const spec = { volumes: [pvcVol("v", "data")], containers: [{ name: "c", volumeMounts: [mount("v", "/d")] }] };
    const out = resolve([pod("web-1", "Deployment/web", spec, false)]);
    expect(out.get("Deployment/web")).toEqual({ entries: [RUNS_ON] });
  });

  it("ignores pods that resolve to no inventoried workload", () => {
    const spec = { volumes: [pvcVol("v", "ghost")], containers: [{ name: "c", volumeMounts: [mount("v", "/d")] }] };
    const out = resolve([pod("stray", null, spec)]);
    expect(out.get("Deployment/web")).toEqual({ entries: [RUNS_ON] });
    expect(out.get("StatefulSet/db")).toEqual({ entries: [RUNS_ON] });
  });

  it("marks only the workload mounting an unimported claim as unresolved", () => {
    const out = resolve([
      pod("web-1", "Deployment/web", {
        volumes: [pvcVol("v", "missing")],
        containers: [{ name: "c", volumeMounts: [mount("v", "/d")] }],
      }),
      pod("db-0", "StatefulSet/db", {
        volumes: [pvcVol("v", "db-0")],
        containers: [{ name: "c", volumeMounts: [mount("v", "/data")] }],
      }),
    ]);
    expect(out.get("Deployment/web")).toEqual({ unresolved: true });
    expect(out.get("StatefulSet/db")).toMatchObject({ entries: expect.any(Array) });
  });

  it.each([undefined, ""])("marks a mount with mountPath %j as unresolved", (path) => {
    const out = resolve([
      pod("web-1", "Deployment/web", {
        volumes: [pvcVol("v", "data")],
        containers: [{ name: "c", volumeMounts: [mount("v", path)] }],
      }),
    ]);
    expect(out.get("Deployment/web")).toEqual({ unresolved: true });
  });

  it("marks a mount path over 1024 characters as unresolved and accepts exactly 1024", () => {
    const at = (path: string) =>
      resolve([
        pod("web-1", "Deployment/web", {
          volumes: [pvcVol("v", "data")],
          containers: [{ name: "c", volumeMounts: [mount("v", path)] }],
        }),
      ]).get("Deployment/web");
    expect(at("/" + "a".repeat(1023))).toMatchObject({ entries: expect.any(Array) });
    expect(at("/" + "a".repeat(1024))).toEqual({ unresolved: true });
  });

  it("produces deterministic output regardless of pod order", () => {
    const a = pod("a", "Deployment/web", { volumes: [pvcVol("v", "data")], containers: [{ name: "c", volumeMounts: [mount("v", "/a")] }] });
    const b = pod("b", "Deployment/web", { volumes: [pvcVol("v", "logs")], containers: [{ name: "c", volumeMounts: [mount("v", "/b")] }] });
    expect(JSON.stringify([...resolve([a, b])])).toBe(JSON.stringify([...resolve([b, a])]));
  });
});

describe("resolveWorkloadStorage — importer contract", () => {
  it("produces entries that pass validateDiscoveredAsset on the workload asset", () => {
    const mapCtx: MapContext = { identity: ID, endpoint: "https://api.ocp.example.com:6443", environmentLabel: "environment", environmentMap: {} };
    const out = resolve([
      pod("web-1", "Deployment/web", {
        volumes: [pvcVol("v", "data")],
        containers: [{ name: "c", volumeMounts: [mount("v", "/var/lib/data")] }],
      }),
    ]).get("Deployment/web");
    expect(out).toHaveProperty("entries");
    const entries = (out as { entries: never[] }).entries;
    const asset = workloadAsset(mapCtx, "shop", {}, web, undefined, { entries });
    expect(validateDiscoveredAsset(asset)).toBe(true);
    expect(asset.instances[0]?.observedTopology).toHaveLength(2);
  });
});
