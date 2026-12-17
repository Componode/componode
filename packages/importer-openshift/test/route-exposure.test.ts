import { describe, expect, it } from "vitest";
import { ClusterRequestError } from "../src/client.js";
import type { ApiReader, K8sObject, TaggedWorkload } from "../src/discovery.js";
import type { ProjectPod } from "../src/pod-images.js";
import { listProjectServices, resolveRouteExposure } from "../src/route-exposure.js";

// Spec 099 / research R2, R5 — Route backend → Service selector → live pod →
// owning workload. Pure resolution; no cluster, no I/O.

const ID = "cid-1";
const routeId = (name: string) => `${ID}::shop:Route/${name}`;

const wl = (kind: TaggedWorkload["kind"], name: string): TaggedWorkload => ({
  kind,
  apiVersion: "apps/v1",
  obj: { metadata: { name } },
});

const route = (name: string, to: Record<string, unknown>, alternate: Record<string, unknown>[] = []): K8sObject => ({
  metadata: { name },
  spec: { to, ...(alternate.length ? { alternateBackends: alternate } : {}) },
});

const svc = (name: string, selector?: Record<string, string> | null, type?: string): K8sObject => ({
  metadata: { name },
  spec: { ...(selector === null ? {} : { selector }), ...(type ? { type } : {}) },
});

const pod = (
  name: string,
  workloadKey: string | null,
  labels: Record<string, string>,
  live = true,
): ProjectPod => ({ name, workloadKey, labels, live, raw: { metadata: { name, labels } } });

const resolve = (input: {
  routes: K8sObject[];
  services: K8sObject[];
  pods: ProjectPod[];
  workloads: TaggedWorkload[];
}) => resolveRouteExposure({ identity: ID, project: "shop", ...input });

const web = wl("Deployment", "web");
const api = wl("Deployment", "api");

describe("resolveRouteExposure — attachments", () => {
  it("attaches the workload whose live pods a Route's Service selects", () => {
    const out = resolve({
      routes: [route("web", { kind: "Service", name: "web" })],
      services: [svc("web", { app: "web" })],
      pods: [pod("web-1", "Deployment/web", { app: "web", "pod-template-hash": "5d" })],
      workloads: [web, api],
    });
    expect(out.get("Deployment/web")).toEqual([routeId("web")]);
    // Every workload of the Project is present; nothing reaches `api`.
    expect(out.get("Deployment/api")).toEqual([]);
  });

  it("considers alternate backends as well as the primary one", () => {
    const out = resolve({
      routes: [
        route("shop", { kind: "Service", name: "web", weight: 100 }, [{ kind: "Service", name: "api", weight: 50 }]),
      ],
      services: [svc("web", { app: "web" }), svc("api", { app: "api" })],
      pods: [pod("web-1", "Deployment/web", { app: "web" }), pod("api-1", "Deployment/api", { app: "api" })],
      workloads: [web, api],
    });
    expect(out.get("Deployment/web")).toEqual([routeId("shop")]);
    expect(out.get("Deployment/api")).toEqual([routeId("shop")]);
  });

  it("attaches every workload a single Service selects (DeploymentConfig + Deployment, StatefulSet + DaemonSet)", () => {
    const dc = wl("DeploymentConfig", "legacy");
    const sts = wl("StatefulSet", "db");
    const ds = wl("DaemonSet", "agent");
    const out = resolve({
      routes: [route("app", { name: "app" })],
      services: [svc("app", { tier: "app" })],
      pods: [
        pod("legacy-1", "DeploymentConfig/legacy", { tier: "app", deploymentconfig: "legacy" }),
        pod("web-1", "Deployment/web", { tier: "app" }),
        pod("db-0", "StatefulSet/db", { tier: "app" }),
        pod("agent-x", "DaemonSet/agent", { tier: "app" }),
      ],
      workloads: [web, dc, sts, ds],
    });
    for (const key of ["Deployment/web", "DeploymentConfig/legacy", "StatefulSet/db", "DaemonSet/agent"]) {
      expect(out.get(key)).toEqual([routeId("app")]);
    }
  });

  it("reports every Route that reaches a workload, sorted and de-duplicated", () => {
    const out = resolve({
      routes: [
        route("zeta", { name: "web" }),
        route("alpha", { name: "web" }),
        route("alpha-too", { name: "web-alias" }),
      ],
      services: [svc("web", { app: "web" }), svc("web-alias", { app: "web" })],
      pods: [pod("web-1", "Deployment/web", { app: "web" }), pod("web-2", "Deployment/web", { app: "web" })],
      workloads: [web],
    });
    expect(out.get("Deployment/web")).toEqual([routeId("alpha"), routeId("alpha-too"), routeId("zeta")]);
  });

  it("collapses pods of two ReplicaSets of one Deployment (a rollout) into one attachment", () => {
    const out = resolve({
      routes: [route("web", { name: "web" })],
      services: [svc("web", { app: "web" })],
      pods: [
        pod("web-old", "Deployment/web", { app: "web", "pod-template-hash": "old" }),
        pod("web-new", "Deployment/web", { app: "web", "pod-template-hash": "new" }),
      ],
      workloads: [web],
    });
    expect(out.get("Deployment/web")).toEqual([routeId("web")]);
  });

  it("matches on live pod labels, including labels the workload template never declared", () => {
    const wlWithTemplate: TaggedWorkload = {
      kind: "DeploymentConfig",
      apiVersion: "apps.openshift.io/v1",
      obj: { metadata: { name: "legacy" }, spec: { template: { metadata: { labels: { app: "legacy" } } } } },
    };
    const out = resolve({
      routes: [route("legacy", { name: "legacy" })],
      services: [svc("legacy", { deploymentconfig: "legacy" })],
      pods: [pod("legacy-1-x", "DeploymentConfig/legacy", { app: "legacy", deploymentconfig: "legacy" })],
      workloads: [wlWithTemplate],
    });
    expect(out.get("DeploymentConfig/legacy")).toEqual([routeId("legacy")]);
  });

  it("gives a workload with no live matching pod (scaled to zero) an empty authoritative set", () => {
    const out = resolve({
      routes: [route("web", { name: "web" })],
      services: [svc("web", { app: "web" })],
      pods: [],
      workloads: [web],
    });
    expect(out.get("Deployment/web")).toEqual([]);
    expect(out.has("Deployment/web")).toBe(true);
  });

  it("accepts a backend without a kind (Route's default is Service) and an absent weight", () => {
    const out = resolve({
      routes: [route("web", { name: "web" })],
      services: [svc("web", { app: "web" })],
      pods: [pod("web-1", "Deployment/web", { app: "web" })],
      workloads: [web],
    });
    expect(out.get("Deployment/web")).toEqual([routeId("web")]);
  });
});

describe("resolveRouteExposure — fail-closed admission", () => {
  const base = (overrides: Partial<Parameters<typeof resolve>[0]>) =>
    resolve({
      routes: [route("web", { kind: "Service", name: "web" })],
      services: [svc("web", { app: "web" })],
      pods: [pod("web-1", "Deployment/web", { app: "web" })],
      workloads: [web],
      ...overrides,
    });

  it("treats a Service without a selector, with an empty selector, or of type ExternalName as selecting nothing", () => {
    for (const service of [svc("web", null), svc("web", {}), svc("web", { app: "web" }, "ExternalName")]) {
      expect(base({ services: [service] }).get("Deployment/web")).toEqual([]);
    }
  });

  it("ignores a selector with a non-string value rather than guessing", () => {
    const bad: K8sObject = { metadata: { name: "web" }, spec: { selector: { app: 7 } } };
    expect(base({ services: [bad] }).get("Deployment/web")).toEqual([]);
  });

  it("yields nothing for a backend whose Service does not exist, without disturbing others", () => {
    const out = base({
      routes: [route("ghost", { name: "missing" }), route("web", { name: "web" })],
    });
    expect(out.get("Deployment/web")).toEqual([routeId("web")]);
  });

  it("ignores backends that are not a Service", () => {
    expect(base({ routes: [route("web", { kind: "Deployment", name: "web" })] }).get("Deployment/web")).toEqual([]);
  });

  it("excludes a zero-weight backend but counts an absent weight", () => {
    const out = resolve({
      routes: [route("shop", { name: "web", weight: 100 }, [{ name: "api", weight: 0 }])],
      services: [svc("web", { app: "web" }), svc("api", { app: "api" })],
      pods: [pod("web-1", "Deployment/web", { app: "web" }), pod("api-1", "Deployment/api", { app: "api" })],
      workloads: [web, api],
    });
    expect(out.get("Deployment/web")).toEqual([routeId("shop")]);
    expect(out.get("Deployment/api")).toEqual([]);
  });

  it("never matches by name, host, annotation or port coincidence", () => {
    const out = base({
      routes: [
        {
          metadata: { name: "web", annotations: { "app.openshift.io/connects-to": "web" } },
          spec: { host: "web.apps.example.com", to: { name: "other" }, port: { targetPort: "web" } },
        },
      ],
      services: [svc("other", { app: "nothing" }), svc("web", { app: "web" })],
    });
    expect(out.get("Deployment/web")).toEqual([]);
  });

  it("requires every selector pair to match (superset labels match, subsets do not)", () => {
    const services = [svc("web", { app: "web", tier: "front" })];
    expect(base({ services, pods: [pod("p", "Deployment/web", { app: "web", tier: "front", extra: "1" })] }).get("Deployment/web")).toEqual([routeId("web")]);
    expect(base({ services, pods: [pod("p", "Deployment/web", { app: "web" })] }).get("Deployment/web")).toEqual([]);
    expect(base({ services, pods: [pod("p", "Deployment/web", { app: "web", tier: "back" })] }).get("Deployment/web")).toEqual([]);
  });

  it("ignores finished and terminating pods, but not pods that are merely not ready", () => {
    expect(base({ pods: [pod("done", "Deployment/web", { app: "web" }, false)] }).get("Deployment/web")).toEqual([]);
    // `live` carries no readiness: a running-but-unready pod arrives as live.
    expect(base({ pods: [pod("unready", "Deployment/web", { app: "web" }, true)] }).get("Deployment/web")).toEqual([routeId("web")]);
  });

  it("lets pods without an imported owner contribute nothing and not disturb other workloads", () => {
    const out = base({
      pods: [pod("bare", null, { app: "web" }), pod("web-1", "Deployment/web", { app: "web" })],
    });
    expect(out.get("Deployment/web")).toEqual([routeId("web")]);
    expect([...out.keys()]).toEqual(["Deployment/web"]);
  });

  it("never reports a workload that is not in the Project's workload list", () => {
    const out = base({ pods: [pod("x", "Deployment/stranger", { app: "web" })] });
    expect(out.has("Deployment/stranger")).toBe(false);
  });

  it("is deterministic regardless of input order", () => {
    const routes = [route("b", { name: "web" }), route("a", { name: "web" })];
    const forward = base({ routes }).get("Deployment/web");
    const reversed = base({ routes: [...routes].reverse() }).get("Deployment/web");
    expect(forward).toEqual(reversed);
    expect(forward).toEqual([routeId("a"), routeId("b")]);
  });
});

describe("listProjectServices", () => {
  function reader(reply: unknown | Error) {
    const paths: string[] = [];
    const api: ApiReader & { paths: string[] } = {
      paths,
      get: async () => {
        throw new Error("get not expected");
      },
      list: async (path) => {
        paths.push(path);
        if (reply instanceof Error) throw reply;
        return reply as unknown[];
      },
    };
    return api;
  }
  const signal = new AbortController().signal;

  it("issues one read-only list of Services in the Project", async () => {
    const api = reader([svc("web", { app: "web" })]);
    const res = await listProjectServices(api, "shop", signal);
    expect(api.paths).toEqual(["/api/v1/namespaces/shop/services"]);
    expect(res.outcome.status).toBe("OK");
    expect(res.services).toHaveLength(1);
  });

  it("maps 403, 404 and other failures to a status-class-only outcome and no services", async () => {
    for (const [status, expected] of [[403, "FORBIDDEN"], [404, "UNAVAILABLE"], [500, "ERROR"]] as const) {
      const res = await listProjectServices(reader(new ClusterRequestError(status, "services")), "shop", signal);
      expect(res.services).toEqual([]);
      expect(res.outcome.status).toBe(expected);
      expect(res.outcome.message).toContain("shop");
      expect(res.outcome.message).not.toMatch(/token|bearer|body/i);
    }
  });

  it("propagates 401 and abort", async () => {
    await expect(listProjectServices(reader(new ClusterRequestError(401, "services")), "shop", signal)).rejects.toThrow();
    const ac = new AbortController();
    ac.abort();
    await expect(listProjectServices(reader(new Error("boom")), "shop", ac.signal)).rejects.toThrow();
  });
});
