import { isClusterRequestError } from "./client.js";
import { csvKey } from "./platform-objects.js";

// Listing + failure policy (ADR-138 Amendment 1).
//
// A COMPLETED run retires every membership the Source did not report, and
// the run contract has no partial-run signal. So:
//   404 (API group not served)  → authoritatively empty + capability marker
//   403 / incomplete list on an inventory kind → the run FAILS (never skip)
//   403/404 on enrichment (cluster version / infrastructure) → marker only
// Anything else (401, network, TLS, budget) propagates unchanged.

export interface ApiReader {
  get(path: string, kind: string): Promise<unknown>;
  list(path: string, kind: string): Promise<unknown[]>;
}

export interface CapabilityMarker {
  // `OK`/`ERROR` are used by the pod-image SBOM marker (spec 098).
  status: "OK" | "UNAVAILABLE" | "FORBIDDEN" | "ERROR";
  message?: string;
}
export type Capabilities = Record<string, CapabilityMarker>;

export interface ClusterFacts {
  clusterId?: string;
  version?: string;
  channel?: string;
  platform?: string;
  infrastructureName?: string;
}

export type WorkloadKind =
  | "Deployment"
  | "DeploymentConfig"
  | "StatefulSet"
  | "DaemonSet"
  | "CronJob";

export interface TaggedWorkload {
  kind: WorkloadKind;
  apiVersion: string;
  obj: K8sObject;
}

export interface K8sObject {
  metadata?: {
    name?: string;
    uid?: string;
    labels?: Record<string, string>;
    annotations?: Record<string, string>;
    [k: string]: unknown;
  };
  spec?: Record<string, any>;
  status?: Record<string, any>;
  [k: string]: unknown;
}

export interface ProjectResources {
  workloads: TaggedWorkload[];
  routes: K8sObject[];
  claims: K8sObject[];
  /** Spec 102 — present only when platform objects were requested. */
  imageStreams?: K8sObject[];
  buildConfigs?: K8sObject[];
}

interface ListSpec {
  /** Path segment, also the label used in `forbidden:` errors. */
  resource: string;
  /** Capability key recorded when the API group is not served. */
  key: string;
  group: string; // path prefix up to the namespaces segment
  /**
   * Only OpenShift-specific API groups may be absent from a cluster. A 404 on
   * an always-served group (apps, batch, core) is unexpected and must fail the
   * run rather than read as "authoritatively empty" and retire inventory.
   */
  optionalGroup?: true;
  workload?: { kind: WorkloadKind; apiVersion: string };
}

const SPECS = {
  deployments: { resource: "deployments", key: "deployments", group: "/apis/apps/v1", workload: { kind: "Deployment", apiVersion: "apps/v1" } },
  statefulsets: { resource: "statefulsets", key: "statefulSets", group: "/apis/apps/v1", workload: { kind: "StatefulSet", apiVersion: "apps/v1" } },
  daemonsets: { resource: "daemonsets", key: "daemonSets", group: "/apis/apps/v1", workload: { kind: "DaemonSet", apiVersion: "apps/v1" } },
  deploymentconfigs: { resource: "deploymentconfigs", key: "deploymentConfigs", group: "/apis/apps.openshift.io/v1", optionalGroup: true, workload: { kind: "DeploymentConfig", apiVersion: "apps.openshift.io/v1" } },
  cronjobs: { resource: "cronjobs", key: "cronJobs", group: "/apis/batch/v1", workload: { kind: "CronJob", apiVersion: "batch/v1" } },
  routes: { resource: "routes", key: "routes", group: "/apis/route.openshift.io/v1", optionalGroup: true },
  claims: { resource: "persistentvolumeclaims", key: "persistentVolumeClaims", group: "/api/v1" },
  // Spec 102 — Operators, ImageStreams, BuildConfigs (all optional API groups).
  subscriptions: { resource: "subscriptions", key: "operators", group: "/apis/operators.coreos.com/v1alpha1", optionalGroup: true },
  clusterserviceversions: { resource: "clusterserviceversions", key: "operators", group: "/apis/operators.coreos.com/v1alpha1", optionalGroup: true },
  imagestreams: { resource: "imagestreams", key: "imageStreams", group: "/apis/image.openshift.io/v1", optionalGroup: true },
  buildconfigs: { resource: "buildconfigs", key: "buildConfigs", group: "/apis/build.openshift.io/v1", optionalGroup: true },
} satisfies Record<string, ListSpec>;

const NOT_SERVED = "API group is not served by this cluster";

export class Discovery {
  readonly capabilities: Capabilities = {};

  constructor(private readonly api: ApiReader) {}

  /** Cluster ID + facts. 403/404 degrade to markers; auth/network errors propagate. */
  async readCluster(): Promise<ClusterFacts> {
    const facts: ClusterFacts = {};
    const cv = await this.optionalGet(
      "/apis/config.openshift.io/v1/clusterversions/version",
      "clusterVersion",
    );
    if (cv) {
      const clusterId = cv.spec?.clusterID;
      if (typeof clusterId === "string" && clusterId) facts.clusterId = clusterId;
      const version = cv.status?.desired?.version;
      if (typeof version === "string") facts.version = version;
      const channel = cv.spec?.channel;
      if (typeof channel === "string") facts.channel = channel;
    }
    const infra = await this.optionalGet(
      "/apis/config.openshift.io/v1/infrastructures/cluster",
      "infrastructure",
    );
    if (infra) {
      const platform = infra.status?.platform;
      if (typeof platform === "string") facts.platform = platform;
      const name = infra.status?.infrastructureName;
      if (typeof name === "string") facts.infrastructureName = name;
    }
    return facts;
  }

  /**
   * Every Project on the cluster. The OpenShift Projects API returns only the
   * Projects the caller can read, which for a list-only ServiceAccount can be a
   * tiny subset, so namespaces are the authoritative list and Project objects
   * (richer metadata) replace the matching namespace. A missing Projects API
   * (404, non-OpenShift cluster) leaves the namespaces alone.
   */
  async listProjects(): Promise<K8sObject[]> {
    let projects: K8sObject[] = [];
    try {
      projects = (await this.api.list("/apis/project.openshift.io/v1/projects", "projects")) as K8sObject[];
    } catch (err) {
      if (!isStatus(err, 404)) throw this.inventoryError(err, "projects", "cluster");
    }
    let namespaces: K8sObject[];
    try {
      namespaces = (await this.api.list("/api/v1/namespaces", "namespaces")) as K8sObject[];
    } catch (err) {
      throw this.inventoryError(err, "namespaces", "cluster");
    }
    const byName = new Map<string, K8sObject>();
    for (const ns of namespaces) {
      const name = ns.metadata?.name;
      if (name) byName.set(name, ns);
    }
    for (const p of projects) {
      const name = p.metadata?.name;
      if (name) byName.set(name, p);
    }
    return [...byName.values()];
  }

  /** Every inventory kind for one Project, listed sequentially. */
  async listProjectResources(project: string, platformObjects = false): Promise<ProjectResources> {
    const workloads: TaggedWorkload[] = [];
    for (const spec of [SPECS.deployments, SPECS.statefulsets, SPECS.daemonsets, SPECS.deploymentconfigs, SPECS.cronjobs]) {
      for (const obj of await this.listKind(spec, project)) {
        workloads.push({ ...spec.workload, obj });
      }
    }
    const routes = await this.listKind(SPECS.routes, project);
    const claims = await this.listKind(SPECS.claims, project);
    if (!platformObjects) return { workloads, routes, claims };
    const imageStreams = await this.listKind(SPECS.imagestreams, project);
    const buildConfigs = await this.listKind(SPECS.buildconfigs, project);
    return { workloads, routes, claims, imageStreams, buildConfigs };
  }

  /**
   * Spec 102 — every OLM Subscription (cluster-wide) and, per Subscription, the
   * installed ClusterServiceVersion by name (a GET, so the per-namespace
   * copies of an AllNamespaces Operator are never listed). A missing API group
   * is authoritatively empty with a marker; a forbidden read fails the run.
   */
  async listOperators(): Promise<{ subscriptions: K8sObject[]; installed: Map<string, K8sObject> }> {
    const spec = SPECS.subscriptions;
    let subscriptions: K8sObject[];
    try {
      subscriptions = (await this.api.list(`${spec.group}/${spec.resource}`, spec.resource)) as K8sObject[];
    } catch (err) {
      if (isStatus(err, 404)) {
        this.mark(spec.key, "UNAVAILABLE", NOT_SERVED);
        return { subscriptions: [], installed: new Map() };
      }
      throw this.inventoryError(err, spec.resource, "cluster");
    }
    const installed = new Map<string, K8sObject>();
    for (const sub of subscriptions) {
      const ns = sub.metadata?.namespace;
      const csv = sub.status?.installedCSV;
      if (typeof ns !== "string" || typeof csv !== "string" || !ns || !csv) continue;
      const key = csvKey(ns, csv);
      if (installed.has(key)) continue;
      const path = `${SPECS.clusterserviceversions.group}/namespaces/${encodeURIComponent(ns)}/clusterserviceversions/${encodeURIComponent(csv)}`;
      try {
        installed.set(key, (await this.api.get(path, "clusterserviceversions")) as K8sObject);
      } catch (err) {
        if (isStatus(err, 404)) continue;
        if (isStatus(err, 403)) throw new Error(`forbidden: cannot read clusterserviceversions in ${ns}`);
        throw err;
      }
    }
    return { subscriptions, installed };
  }

  private async listKind(spec: ListSpec, project: string): Promise<K8sObject[]> {
    const path = `${spec.group}/namespaces/${encodeURIComponent(project)}/${spec.resource}`;
    try {
      return (await this.api.list(path, spec.resource)) as K8sObject[];
    } catch (err) {
      if (spec.optionalGroup && isStatus(err, 404)) {
        this.mark(spec.key, "UNAVAILABLE", NOT_SERVED);
        return [];
      }
      throw this.inventoryError(err, spec.resource, project);
    }
  }

  private async optionalGet(path: string, key: string): Promise<K8sObject | undefined> {
    try {
      return (await this.api.get(path, key)) as K8sObject;
    } catch (err) {
      if (isStatus(err, 403)) {
        this.mark(key, "FORBIDDEN", "token cannot read this object; identity falls back");
        return undefined;
      }
      if (isStatus(err, 404)) {
        this.mark(key, "UNAVAILABLE", NOT_SERVED);
        return undefined;
      }
      throw err;
    }
  }

  private mark(key: string, status: CapabilityMarker["status"], message: string) {
    this.capabilities[key] ??= { status, message };
  }

  private inventoryError(err: unknown, kind: string, scope: string): Error {
    if (isStatus(err, 403)) {
      return new Error(`forbidden: cannot list ${kind} in ${scope}`);
    }
    return err instanceof Error ? err : new Error(`failed to list ${kind}`);
  }
}

function isStatus(err: unknown, status: number): boolean {
  return isClusterRequestError(err) && err.status === status;
}

/**
 * Runs `fn` over `items` with at most `concurrency` in flight, yielding
 * results in input order. A failure surfaces when its turn comes and no
 * further item is started after it.
 */
export async function* prefetchOrdered<T, R>(
  items: readonly T[],
  fn: (item: T) => Promise<R>,
  concurrency: number,
): AsyncGenerator<R> {
  const pending: Promise<R>[] = [];
  let next = 0;
  let failed = false;
  const launch = () => {
    while (!failed && pending.length < concurrency && next < items.length) {
      const item = items[next++] as T;
      const p = fn(item);
      // Observe rejections immediately so a later await is the only throw site.
      p.catch(() => {
        failed = true;
      });
      pending.push(p);
    }
  };
  launch();
  while (pending.length > 0) {
    const head = pending.shift() as Promise<R>;
    yield await head;
    launch();
  }
}
