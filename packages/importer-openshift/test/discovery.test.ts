import { describe, expect, it } from "vitest";
import { ClusterRequestError } from "../src/client.js";
import { Discovery, prefetchOrdered, type ApiReader } from "../src/discovery.js";

type Reply = unknown | ClusterRequestError | Error;

/** Stub reader: `routes` maps a path substring to a reply (first match wins). */
function stub(routes: Record<string, Reply>): ApiReader & { paths: string[] } {
  const paths: string[] = [];
  const reply = (path: string, kind: string): unknown => {
    paths.push(path);
    for (const [needle, r] of Object.entries(routes)) {
      if (path.includes(needle)) {
        if (r instanceof Error) throw r;
        return r;
      }
    }
    throw new ClusterRequestError(404, kind);
  };
  return {
    paths,
    get: async (path, kind) => reply(path, kind),
    list: async (path, kind) => reply(path, kind) as unknown[],
  };
}

const forbidden = (kind: string) => new ClusterRequestError(403, kind);
const notFound = (kind: string) => new ClusterRequestError(404, kind);

const allEmpty = {
  "/deployments": [],
  "/statefulsets": [],
  "/daemonsets": [],
  "/deploymentconfigs": [],
  "/cronjobs": [],
  "/routes": [],
  "/persistentvolumeclaims": [],
};

describe("Discovery.readCluster", () => {
  it("reads cluster ID, version, channel and platform", async () => {
    const d = new Discovery(
      stub({
        "clusterversions/version": {
          spec: { clusterID: "11111111-2222-3333-4444-555555555555", channel: "stable-4.18" },
          status: { desired: { version: "4.18.3" } },
        },
        "infrastructures/cluster": {
          status: { platform: "AWS", infrastructureName: "prod-abc12", apiServerURL: "https://api.prod.example.com:6443" },
        },
      }),
    );
    expect(await d.readCluster()).toEqual({
      clusterId: "11111111-2222-3333-4444-555555555555",
      version: "4.18.3",
      channel: "stable-4.18",
      platform: "AWS",
      infrastructureName: "prod-abc12",
    });
    expect(d.capabilities).toEqual({});
  });

  it("degrades with markers when cluster version / infrastructure are forbidden or absent", async () => {
    const d = new Discovery(
      stub({
        "clusterversions/version": forbidden("clusterVersion"),
        "infrastructures/cluster": notFound("infrastructure"),
      }),
    );
    expect(await d.readCluster()).toEqual({});
    expect(d.capabilities.clusterVersion?.status).toBe("FORBIDDEN");
    expect(d.capabilities.infrastructure?.status).toBe("UNAVAILABLE");
  });

  it("propagates authentication failures", async () => {
    const d = new Discovery(stub({ "clusterversions/version": new ClusterRequestError(401, "clusterVersion") }));
    await expect(d.readCluster()).rejects.toMatchObject({ status: 401 });
  });
});

describe("Discovery.listProjects", () => {
  it("lists OpenShift projects", async () => {
    const d = new Discovery(
      stub({
        "/project.openshift.io/v1/projects": [{ metadata: { name: "a" } }],
        "/api/v1/namespaces": [{ metadata: { name: "a" } }],
      }),
    );
    expect(await d.listProjects()).toEqual([{ metadata: { name: "a" } }]);
  });

  it("includes namespaces the Projects API hides from a list-only token", async () => {
    const d = new Discovery(
      stub({
        "/project.openshift.io/v1/projects": [{ metadata: { name: "a", labels: { x: "1" } } }],
        "/api/v1/namespaces": [{ metadata: { name: "a" } }, { metadata: { name: "b" } }, { metadata: { name: "c" } }],
      }),
    );
    const out = await d.listProjects();
    expect(out.map((p) => p.metadata?.name).sort()).toEqual(["a", "b", "c"]);
    // The Project object wins over its namespace for the shared name.
    expect(out.find((p) => p.metadata?.name === "a")?.metadata?.labels).toEqual({ x: "1" });
  });

  it("uses namespaces alone when the project API is not served", async () => {
    const d = new Discovery(
      stub({
        "/project.openshift.io/v1/projects": notFound("projects"),
        "/api/v1/namespaces": [{ metadata: { name: "ns1" } }],
      }),
    );
    expect(await d.listProjects()).toEqual([{ metadata: { name: "ns1" } }]);
  });

  it("fails the run when namespaces are forbidden", async () => {
    const d = new Discovery(
      stub({ "/project.openshift.io/v1/projects": [], "/api/v1/namespaces": forbidden("namespaces") }),
    );
    await expect(d.listProjects()).rejects.toThrow("forbidden: cannot list namespaces in cluster");
  });

  it("fails the run when projects are forbidden", async () => {
    const d = new Discovery(stub({ "/projects": forbidden("projects") }));
    await expect(d.listProjects()).rejects.toThrow("forbidden: cannot list projects in cluster");
  });
});

describe("Discovery.listProjectResources", () => {
  it("returns tagged workloads, routes and claims", async () => {
    const d = new Discovery(
      stub({
        ...allEmpty,
        "/deployments": [{ metadata: { name: "web" } }],
        "/routes": [{ metadata: { name: "r" } }],
        "/persistentvolumeclaims": [{ metadata: { name: "data" } }],
      }),
    );
    const out = await d.listProjectResources("shop");
    expect(out.workloads).toEqual([
      { kind: "Deployment", apiVersion: "apps/v1", obj: { metadata: { name: "web" } } },
    ]);
    expect(out.routes).toEqual([{ metadata: { name: "r" } }]);
    expect(out.claims).toEqual([{ metadata: { name: "data" } }]);
  });

  it.each([
    ["deploymentconfigs", "deploymentConfigs"],
    ["routes", "routes"],
  ])("treats a missing %s API as empty and records an UNAVAILABLE marker", async (needle, key) => {
    const d = new Discovery(stub({ ...allEmpty, [`/${needle}`]: notFound(key) }));
    const out = await d.listProjectResources("shop");
    expect(out.routes).toEqual([]);
    expect(d.capabilities[key]?.status).toBe("UNAVAILABLE");
  });

  it.each([
    "deployments",
    "statefulsets",
    "daemonsets",
    "deploymentconfigs",
    "cronjobs",
    "routes",
    "persistentvolumeclaims",
  ])("fails the run when %s is forbidden (never degrades — retirement safety)", async (kind) => {
    const d = new Discovery(stub({ ...allEmpty, [`/${kind}`]: forbidden(kind) }));
    await expect(d.listProjectResources("shop")).rejects.toThrow(
      new RegExp(`^forbidden: cannot list ${kind} in shop$`),
    );
  });

  it("propagates an incomplete list unchanged", async () => {
    const d = new Discovery(stub({ ...allEmpty, "/routes": new Error("incomplete list for routes") }));
    await expect(d.listProjectResources("shop")).rejects.toThrow("incomplete list for routes");
  });

  it("encodes the project name in paths", async () => {
    const reader = stub(allEmpty);
    await new Discovery(reader).listProjectResources("a/b");
    expect(reader.paths.every((p) => p.includes("a%2Fb"))).toBe(true);
  });
});

describe("prefetchOrdered", () => {
  it("yields results in input order with bounded concurrency", async () => {
    let active = 0;
    let peak = 0;
    const out: number[] = [];
    const delays = [30, 5, 20, 1, 10, 3];
    for await (const v of prefetchOrdered(
      delays.map((_, i) => i),
      async (i) => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, delays[i]));
        active -= 1;
        return i;
      },
      4,
    )) {
      out.push(v);
    }
    expect(out).toEqual([0, 1, 2, 3, 4, 5]);
    expect(peak).toBeLessThanOrEqual(4);
  });

  it("rejects at the failing item's turn and starts nothing past it", async () => {
    const started: number[] = [];
    const seen: number[] = [];
    await expect(
      (async () => {
        for await (const v of prefetchOrdered([0, 1, 2, 3, 4, 5, 6, 7], async (i) => {
          started.push(i);
          if (i === 1) throw new Error("boom");
          return i;
        }, 2)) {
          seen.push(v);
        }
      })(),
    ).rejects.toThrow("boom");
    expect(seen).toEqual([0]);
    expect(started.length).toBeLessThan(8);
  });
});

describe("Discovery — 404 only means 'not served' for OpenShift-specific groups", () => {
  it.each(["/deployments", "/statefulsets", "/daemonsets", "/cronjobs", "/persistentvolumeclaims"])(
    "a 404 on always-served %s fails the run instead of reading as empty",
    async (needle) => {
      const d = new Discovery(stub({ ...allEmpty, [needle]: notFound("x") }));
      await expect(d.listProjectResources("shop")).rejects.toThrow(/404/);
    },
  );
});

describe("Discovery — Operators, ImageStreams and BuildConfigs (spec 102)", () => {
  it("lists Subscriptions once and GETs each installed CSV by name", async () => {
    const reader = stub({
      "/subscriptions": [
        { metadata: { name: "a", namespace: "ops" }, spec: { name: "pg" }, status: { installedCSV: "pg.v1" } },
        { metadata: { name: "b", namespace: "ops" }, spec: { name: "pg2" }, status: { installedCSV: "pg.v1" } },
        { metadata: { name: "c", namespace: "ops" }, spec: { name: "none" }, status: {} },
      ],
      "/namespaces/ops/clusterserviceversions/pg.v1": { spec: { version: "1.0.0" } },
    });
    const { subscriptions, installed } = await new Discovery(reader).listOperators();
    expect(subscriptions).toHaveLength(3);
    expect([...installed.keys()]).toEqual(["ops/pg.v1"]);
    expect(reader.paths.filter((p) => p.includes("clusterserviceversions"))).toHaveLength(1);
  });

  it("treats a missing OLM group as empty with a marker, and a missing CSV as absent", async () => {
    const d = new Discovery(stub({}));
    expect((await d.listOperators()).subscriptions).toEqual([]);
    expect(d.capabilities.operators?.status).toBe("UNAVAILABLE");
    const d2 = new Discovery(
      stub({ "/subscriptions": [{ metadata: { namespace: "ops" }, status: { installedCSV: "x" } }] }),
    );
    expect((await d2.listOperators()).installed.size).toBe(0);
  });

  it("fails the run on a forbidden Subscriptions list or CSV read", async () => {
    await expect(new Discovery(stub({ "/subscriptions": forbidden("subscriptions") })).listOperators()).rejects.toThrow(
      /forbidden: cannot list subscriptions/,
    );
    await expect(
      new Discovery(
        stub({
          "/subscriptions": [{ metadata: { namespace: "ops" }, status: { installedCSV: "x" } }],
          "/clusterserviceversions/x": forbidden("clusterserviceversions"),
        }),
      ).listOperators(),
    ).rejects.toThrow(/forbidden/);
  });

  it("requests ImageStreams and BuildConfigs only when asked, 404 → empty + marker, 403 → fails", async () => {
    const reader = stub(allEmpty);
    await new Discovery(reader).listProjectResources("shop");
    expect(reader.paths.some((p) => p.includes("imagestreams") || p.includes("buildconfigs"))).toBe(false);

    const d = new Discovery(stub(allEmpty));
    const res = await d.listProjectResources("shop", true);
    expect(res.imageStreams).toEqual([]);
    expect(res.buildConfigs).toEqual([]);
    expect(d.capabilities.imageStreams?.status).toBe("UNAVAILABLE");

    await expect(
      new Discovery(stub({ ...allEmpty, "/imagestreams": forbidden("imagestreams") })).listProjectResources("shop", true),
    ).rejects.toThrow(/forbidden: cannot list imagestreams in shop/);
  });
});
