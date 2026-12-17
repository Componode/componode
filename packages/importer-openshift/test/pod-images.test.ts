import { describe, expect, it } from "vitest";
import { ClusterRequestError } from "../src/client.js";
import type { ApiReader, K8sObject, TaggedWorkload } from "../src/discovery.js";
import { collectProjectPodImages, readProjectPods, workloadKey } from "../src/pod-images.js";

// Spec 098 / research R1–R3 — pod → workload resolution and digest
// extraction. Enrichment, not inventory: failures become an outcome, never
// a throw (except abort / auth / TLS).

const D1 = `sha256:${"a".repeat(64)}`;
const D2 = `sha256:${"b".repeat(64)}`;
const D3 = `sha256:${"c".repeat(64)}`;

const wl = (kind: TaggedWorkload["kind"], name: string): TaggedWorkload => ({
  kind,
  apiVersion: "apps/v1",
  obj: { metadata: { name } },
});

const owner = (kind: string, name: string) => ({ ownerReferences: [{ kind, name, controller: true }] });

interface PodSpec {
  name: string;
  owner?: { kind: string; name: string };
  containers?: { name: string; image: string; imageID?: string }[];
  init?: { name: string; image: string; imageID?: string }[];
}

function pod(p: PodSpec): K8sObject {
  return {
    metadata: { name: p.name, ...(p.owner ? owner(p.owner.kind, p.owner.name) : {}) },
    spec: {
      containers: (p.containers ?? []).map((c) => ({ name: c.name, image: c.image })),
      initContainers: (p.init ?? []).map((c) => ({ name: c.name, image: c.image })),
    },
    status: {
      containerStatuses: (p.containers ?? []).map((c) => ({ name: c.name, imageID: c.imageID })),
      initContainerStatuses: (p.init ?? []).map((c) => ({ name: c.name, imageID: c.imageID })),
    },
  };
}

function reader(replies: Record<string, unknown | Error>) {
  const paths: string[] = [];
  const api: ApiReader & { paths: string[] } = {
    paths,
    get: async () => {
      throw new Error("get not expected");
    },
    list: async (path, kind) => {
      paths.push(path);
      const r = replies[path];
      if (r === undefined) throw new ClusterRequestError(404, kind);
      if (r instanceof Error) throw r;
      return r as unknown[];
    },
  };
  return api;
}

const signal = new AbortController().signal;
const NS = "/api/v1/namespaces/shop";

describe("collectProjectPodImages", () => {
  it("maps pods to the five workload kinds through their owner chains", async () => {
    const api = reader({
      [`${NS}/pods`]: [
        pod({ name: "web-1", owner: { kind: "ReplicaSet", name: "web-5d" }, containers: [{ name: "c", image: "quay.io/a/web:1", imageID: `quay.io/a/web@${D1}` }] }),
        pod({ name: "legacy-1", owner: { kind: "ReplicationController", name: "legacy-1" }, containers: [{ name: "c", image: "quay.io/a/legacy:1", imageID: `quay.io/a/legacy@${D2}` }] }),
        pod({ name: "nightly-1-x", owner: { kind: "Job", name: "nightly-1" }, containers: [{ name: "c", image: "quay.io/a/job:1", imageID: `quay.io/a/job@${D3}` }] }),
        pod({ name: "db-0", owner: { kind: "StatefulSet", name: "db" }, containers: [{ name: "c", image: "quay.io/a/db:1", imageID: `quay.io/a/db@${D1}` }] }),
        pod({ name: "agent-x", owner: { kind: "DaemonSet", name: "agent" }, containers: [{ name: "c", image: "quay.io/a/agent:1", imageID: `quay.io/a/agent@${D2}` }] }),
      ],
      "/apis/apps/v1/namespaces/shop/replicasets": [{ metadata: { name: "web-5d", ...owner("Deployment", "web") } }],
      [`${NS}/replicationcontrollers`]: [{ metadata: { name: "legacy-1", ...owner("DeploymentConfig", "legacy") } }],
      "/apis/batch/v1/namespaces/shop/jobs": [{ metadata: { name: "nightly-1", ...owner("CronJob", "nightly") } }],
    });
    const res = await collectProjectPodImages(
      api,
      "shop",
      [wl("Deployment", "web"), wl("DeploymentConfig", "legacy"), wl("CronJob", "nightly"), wl("StatefulSet", "db"), wl("DaemonSet", "agent")],
      signal,
    );
    expect(res.outcome.status).toBe("OK");
    expect([...res.images.keys()].sort()).toEqual(
      ["CronJob/nightly", "DaemonSet/agent", "Deployment/web", "DeploymentConfig/legacy", "StatefulSet/db"].sort(),
    );
    expect(res.images.get(workloadKey("Deployment", "web"))?.get("quay.io/a/web:1")).toBe(`quay.io/a/web@${D1}`);
    expect(res.images.get(workloadKey("CronJob", "nightly"))?.get("quay.io/a/job:1")).toBe(`quay.io/a/job@${D3}`);
  });

  it("treats Object.prototype names in owner kinds as unknown owners, never a failure", async () => {
    const api = reader({
      [`${NS}/pods`]: [
        pod({ name: "p1", owner: { kind: "constructor", name: "web-5d" }, containers: [{ name: "c", image: "x:1", imageID: `x@${D1}` }] }),
        pod({ name: "p2", owner: { kind: "__proto__", name: "x" }, containers: [{ name: "c", image: "x:1", imageID: `x@${D1}` }] }),
        pod({ name: "p3", owner: { kind: "toString", name: "x" }, containers: [{ name: "c", image: "x:1", imageID: `x@${D1}` }] }),
      ],
      "/apis/apps/v1/namespaces/shop/replicasets": [],
      [`${NS}/replicationcontrollers`]: [],
      "/apis/batch/v1/namespaces/shop/jobs": [],
    });
    const res = await collectProjectPodImages(api, "shop", [wl("Deployment", "web")], signal);
    expect(res.outcome.status).toBe("OK");
    expect(res.images.size).toBe(0);
  });

  it("ignores orphan pods and pods owned by controllers that are not imported workloads", async () => {
    const api = reader({
      [`${NS}/pods`]: [
        pod({ name: "orphan", containers: [{ name: "c", image: "x:1", imageID: `x@${D1}` }] }),
        pod({ name: "op-1", owner: { kind: "ReplicaSet", name: "op-rs" }, containers: [{ name: "c", image: "x:1", imageID: `x@${D1}` }] }),
        pod({ name: "other", owner: { kind: "StatefulSet", name: "not-imported" }, containers: [{ name: "c", image: "x:1", imageID: `x@${D1}` }] }),
      ],
      "/apis/apps/v1/namespaces/shop/replicasets": [{ metadata: { name: "op-rs", ...owner("Operator", "op") } }],
      [`${NS}/replicationcontrollers`]: [],
      "/apis/batch/v1/namespaces/shop/jobs": [],
    });
    const res = await collectProjectPodImages(api, "shop", [wl("Deployment", "web")], signal);
    expect(res.images.size).toBe(0);
    expect(res.outcome.status).toBe("OK");
  });

  it("extracts digests from imageID in docker-pullable, cri-o and scheme forms, init containers included", async () => {
    const api = reader({
      [`${NS}/pods`]: [
        pod({
          name: "web-1",
          owner: { kind: "StatefulSet", name: "web" },
          containers: [
            { name: "a", image: "quay.io/a/a:1", imageID: `docker-pullable://quay.io/a/a@${D1}` },
            { name: "b", image: "quay.io/a/b:1", imageID: `quay.io/a/b@${D2}` },
            { name: "c", image: "quay.io/a/c:1", imageID: `cri-o://quay.io/a/c@${D3}` },
          ],
          init: [{ name: "i", image: "quay.io/a/i:1", imageID: `quay.io/a/i@${D1}` }],
        }),
      ],
      "/apis/apps/v1/namespaces/shop/replicasets": [],
      [`${NS}/replicationcontrollers`]: [],
      "/apis/batch/v1/namespaces/shop/jobs": [],
    });
    const res = await collectProjectPodImages(api, "shop", [wl("StatefulSet", "web")], signal);
    const imgs = res.images.get("StatefulSet/web");
    expect(imgs?.get("quay.io/a/a:1")).toBe(`quay.io/a/a@${D1}`);
    expect(imgs?.get("quay.io/a/b:1")).toBe(`quay.io/a/b@${D2}`);
    expect(imgs?.get("quay.io/a/c:1")).toBe(`quay.io/a/c@${D3}`);
    expect(imgs?.get("quay.io/a/i:1")).toBe(`quay.io/a/i@${D1}`);
  });

  it("uses a digest-pinned spec image when imageID is absent, and null for tag-only images", async () => {
    const api = reader({
      [`${NS}/pods`]: [
        pod({
          name: "d-0",
          owner: { kind: "DaemonSet", name: "agent" },
          containers: [
            { name: "pinned", image: `quay.io/a/p@${D1}` },
            { name: "tagged", image: "quay.io/a/t:latest", imageID: "sha256:deadbeef-not-a-pullable-ref" },
          ],
        }),
      ],
      "/apis/apps/v1/namespaces/shop/replicasets": [],
      [`${NS}/replicationcontrollers`]: [],
      "/apis/batch/v1/namespaces/shop/jobs": [],
    });
    const res = await collectProjectPodImages(api, "shop", [wl("DaemonSet", "agent")], signal);
    const imgs = res.images.get("DaemonSet/agent");
    expect(imgs?.get(`quay.io/a/p@${D1}`)).toBe(`quay.io/a/p@${D1}`);
    expect(imgs?.get("quay.io/a/t:latest")).toBeNull();
  });

  it("dedupes images per workload across replicas", async () => {
    const mk = (n: string) =>
      pod({ name: n, owner: { kind: "StatefulSet", name: "db" }, containers: [{ name: "c", image: "quay.io/a/db:1", imageID: `quay.io/a/db@${D1}` }] });
    const api = reader({
      [`${NS}/pods`]: [mk("db-0"), mk("db-1"), mk("db-2")],
      "/apis/apps/v1/namespaces/shop/replicasets": [],
      [`${NS}/replicationcontrollers`]: [],
      "/apis/batch/v1/namespaces/shop/jobs": [],
    });
    const res = await collectProjectPodImages(api, "shop", [wl("StatefulSet", "db")], signal);
    expect(res.images.get("StatefulSet/db")?.size).toBe(1);
  });

  it("requests exactly pods, replicasets, replicationcontrollers and jobs for the Project", async () => {
    const api = reader({
      [`${NS}/pods`]: [pod({ name: "p", owner: { kind: "ReplicaSet", name: "r" }, containers: [{ name: "c", image: "x:1", imageID: `x@${D1}` }] })],
      "/apis/apps/v1/namespaces/shop/replicasets": [],
      [`${NS}/replicationcontrollers`]: [],
      "/apis/batch/v1/namespaces/shop/jobs": [],
    });
    await collectProjectPodImages(api, "shop", [wl("Deployment", "web")], signal);
    expect([...api.paths].sort()).toEqual(
      [
        `${NS}/pods`,
        "/apis/apps/v1/namespaces/shop/replicasets",
        `${NS}/replicationcontrollers`,
        "/apis/batch/v1/namespaces/shop/jobs",
      ].sort(),
    );
  });

  it("skips the controller lists when the Project has no pods", async () => {
    const api = reader({ [`${NS}/pods`]: [] });
    const res = await collectProjectPodImages(api, "shop", [wl("Deployment", "web")], signal);
    expect(api.paths).toEqual([`${NS}/pods`]);
    expect(res.images.size).toBe(0);
    expect(res.outcome.status).toBe("OK");
  });

  it("URL-encodes the Project name in every path", async () => {
    const api = reader({ "/api/v1/namespaces/a%2Fb/pods": [] });
    await collectProjectPodImages(api, "a/b", [], signal);
    expect(api.paths).toEqual(["/api/v1/namespaces/a%2Fb/pods"]);
  });

  describe("failure policy (enrichment, never fails the run)", () => {
    const failing = (err: Error, only: "pods" | "replicasets" = "pods") =>
      reader({
        [`${NS}/pods`]:
          only === "pods" ? err : [pod({ name: "p", owner: { kind: "ReplicaSet", name: "r" }, containers: [{ name: "c", image: "x:1", imageID: `x@${D1}` }] })],
        "/apis/apps/v1/namespaces/shop/replicasets": only === "replicasets" ? err : [],
        [`${NS}/replicationcontrollers`]: [],
        "/apis/batch/v1/namespaces/shop/jobs": [],
      });

    it.each([
      [403, "FORBIDDEN"],
      [404, "UNAVAILABLE"],
      [500, "ERROR"],
    ])("maps a %i on the pod list to %s with no images", async (status, expected) => {
      const res = await collectProjectPodImages(failing(new ClusterRequestError(status, "pods")), "shop", [wl("Deployment", "web")], signal);
      expect(res.outcome.status).toBe(expected);
      expect(res.images.size).toBe(0);
    });

    it("treats a failed controller list as unknown for the whole Project (no partial authority)", async () => {
      const res = await collectProjectPodImages(failing(new ClusterRequestError(403, "replicasets"), "replicasets"), "shop", [wl("Deployment", "web")], signal);
      expect(res.outcome.status).toBe("FORBIDDEN");
      expect(res.images.size).toBe(0);
    });

    it("maps an incomplete list (non-HTTP error) to ERROR", async () => {
      const res = await collectProjectPodImages(failing(new Error("incomplete list for pods")), "shop", [wl("Deployment", "web")], signal);
      expect(res.outcome.status).toBe("ERROR");
      expect(res.images.size).toBe(0);
    });

    it("builds messages from kind and status class only", async () => {
      const res = await collectProjectPodImages(
        failing(new ClusterRequestError(403, "pods", "request failed (403) for pods: Bearer sha256~secret")),
        "shop",
        [wl("Deployment", "web")],
        signal,
      );
      expect(res.outcome.message).toBeDefined();
      expect(res.outcome.message).not.toContain("sha256~secret");
      expect(res.outcome.message).not.toContain("Bearer");
    });

    it("rethrows 401 so authentication failures still fail the run", async () => {
      await expect(
        collectProjectPodImages(failing(new ClusterRequestError(401, "pods")), "shop", [wl("Deployment", "web")], signal),
      ).rejects.toMatchObject({ status: 401 });
    });

    it("rethrows when the run is aborted", async () => {
      const ac = new AbortController();
      ac.abort();
      await expect(
        collectProjectPodImages(failing(new Error("aborted")), "shop", [wl("Deployment", "web")], ac.signal),
      ).rejects.toThrow();
    });
  });
});

describe("readProjectPods (spec 099)", () => {
  const replies = (over: Record<string, unknown | Error> = {}) => ({
    [`${NS}/pods`]: [
      {
        ...pod({ name: "web-1", owner: { kind: "ReplicaSet", name: "web-5d" }, containers: [{ name: "c", image: "x:1", imageID: `x@${D1}` }] }),
        metadata: { name: "web-1", labels: { app: "web" }, ...owner("ReplicaSet", "web-5d") },
      },
      { ...pod({ name: "done-1", owner: { kind: "Job", name: "nightly-1" } }), metadata: { name: "done-1", labels: { app: "job" }, ...owner("Job", "nightly-1") }, status: { phase: "Succeeded" } },
      { ...pod({ name: "gone-1", owner: { kind: "StatefulSet", name: "db" } }), metadata: { name: "gone-1", labels: { app: "db" }, deletionTimestamp: "2026-12-17T00:00:00Z", ...owner("StatefulSet", "db") } },
      { ...pod({ name: "bare" }), metadata: { name: "bare", labels: { app: "web" } } },
    ],
    "/apis/apps/v1/namespaces/shop/replicasets": [{ metadata: { name: "web-5d", ...owner("Deployment", "web") } }],
    [`${NS}/replicationcontrollers`]: [],
    "/apis/batch/v1/namespaces/shop/jobs": [{ metadata: { name: "nightly-1", ...owner("CronJob", "nightly") } }],
    ...over,
  });
  const workloads = [wl("Deployment", "web"), wl("CronJob", "nightly"), wl("StatefulSet", "db")];

  it("resolves workload keys through owner chains and reports labels and liveness", async () => {
    const res = await readProjectPods(reader(replies()), "shop", workloads, signal);
    expect(res.outcome.status).toBe("OK");
    const byName = new Map(res.pods.map((p) => [p.name, p]));
    expect(byName.get("web-1")).toMatchObject({ workloadKey: "Deployment/web", labels: { app: "web" }, live: true });
    expect(byName.get("done-1")).toMatchObject({ workloadKey: "CronJob/nightly", live: false });
    expect(byName.get("gone-1")).toMatchObject({ workloadKey: "StatefulSet/db", live: false });
    expect(byName.get("bare")).toMatchObject({ workloadKey: null, live: true });
  });

  it("short-circuits when there are no pods", async () => {
    const api = reader({ [`${NS}/pods`]: [] });
    const res = await readProjectPods(api, "shop", workloads, signal);
    expect(res).toMatchObject({ pods: [], outcome: { status: "OK" } });
    expect(api.paths).toEqual([`${NS}/pods`]);
  });

  it("returns no pods and a status-class-only outcome on any list failure", async () => {
    for (const [path, status, expected] of [
      [`${NS}/pods`, 403, "FORBIDDEN"],
      ["/apis/apps/v1/namespaces/shop/replicasets", 404, "UNAVAILABLE"],
      ["/apis/batch/v1/namespaces/shop/jobs", 500, "ERROR"],
    ] as const) {
      const res = await readProjectPods(reader(replies({ [path]: new ClusterRequestError(status, "x") })), "shop", workloads, signal);
      expect(res.pods).toEqual([]);
      expect(res.outcome.status).toBe(expected);
      expect(res.outcome.message).not.toMatch(/token|body/i);
    }
  });

  it("still propagates 401 and abort", async () => {
    await expect(
      readProjectPods(reader(replies({ [`${NS}/pods`]: new ClusterRequestError(401, "pods") })), "shop", workloads, signal),
    ).rejects.toThrow();
    const ac = new AbortController();
    ac.abort();
    await expect(
      readProjectPods(reader(replies({ [`${NS}/pods`]: new Error("boom") })), "shop", workloads, ac.signal),
    ).rejects.toThrow();
  });

  it("leaves collectProjectPodImages results unchanged (spec 098 parity)", async () => {
    const res = await collectProjectPodImages(reader(replies()), "shop", workloads, signal);
    expect(res.outcome.status).toBe("OK");
    expect(res.images.get("Deployment/web")?.get("x:1")).toBe(`x@${D1}`);
  });
});
