import type { ApiReader, K8sObject, TaggedWorkload } from "./discovery.js";
import { buildExternalId } from "./identity.js";
import {
  mustPropagate,
  outcomeFor,
  workloadKey,
  type PodImageOutcome,
  type ProjectPod,
} from "./pod-images.js";

// Route → Service → live pod → workload resolution (spec 099, ADR-136
// Amendment 3, ADR-138 Amendment 4).
//
// A Route names one or more Services as backends; a Service selects pods by
// label; the pods belong to an imported workload through owner references
// (resolved once in `readProjectPods`). The result is, per workload, the set
// of Routes that currently reach it. Nothing here is inferred: no names,
// hosts, annotations, ports or traffic — only the cluster's own selector and
// ownership definitions. Services are read for resolution only and never
// become catalog entities. Selectors and label values are never logged.

/** Services of one Project, or an outcome explaining why they could not be read. */
export interface ProjectServices {
  services: K8sObject[];
  outcome: PodImageOutcome;
}

/**
 * One read-only `list` of Services in a Project. Enrichment, not inventory
 * (ADR-138 Amendment 3 item 4): a failed or incomplete list becomes an
 * outcome — never a throw, except abort / auth / TLS — and never a partial
 * set, so no workload gets a partially authoritative topology.
 */
export async function listProjectServices(
  api: ApiReader,
  project: string,
  signal: AbortSignal,
): Promise<ProjectServices> {
  try {
    const services = (await api.list(
      `/api/v1/namespaces/${encodeURIComponent(project)}/services`,
      "services",
    )) as K8sObject[];
    return { services, outcome: { status: "OK" } };
  } catch (err) {
    if (mustPropagate(err, signal)) throw err;
    return { services: [], outcome: outcomeFor(err, project) };
  }
}

type Selector = readonly (readonly [string, string])[];

/** A Service selects pods only with a non-empty, all-string selector and a type other than ExternalName. */
function selectorOf(service: K8sObject): Selector | null {
  const spec = service.spec;
  if (!spec || spec.type === "ExternalName") return null;
  const raw = spec.selector;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const pairs = Object.entries(raw as Record<string, unknown>);
  if (pairs.length === 0) return null;
  const out: [string, string][] = [];
  for (const [k, v] of pairs) {
    if (typeof v !== "string") return null;
    out.push([k, v]);
  }
  return out;
}

function matches(selector: Selector, labels: Readonly<Record<string, string>>): boolean {
  return selector.every(([k, v]) => Object.hasOwn(labels, k) && labels[k] === v);
}

interface Backend {
  kind?: unknown;
  name?: unknown;
  weight?: unknown;
}

/** Service names a Route sends traffic to: `spec.to` plus `alternateBackends`, weight 0 excluded. */
function backendServices(route: K8sObject): string[] {
  const spec = route.spec ?? {};
  const alternates = Array.isArray(spec.alternateBackends) ? (spec.alternateBackends as Backend[]) : [];
  const names = new Set<string>();
  for (const b of [spec.to as Backend | undefined, ...alternates]) {
    if (!b || typeof b !== "object") continue;
    if (b.kind !== undefined && b.kind !== "Service") continue;
    if (typeof b.name !== "string" || b.name === "") continue;
    // An absent weight is the Route default (100); an explicit 0 sends nothing.
    if (b.weight === 0) continue;
    names.add(b.name);
  }
  return [...names];
}

export interface RouteExposureInput {
  /** Resolved Source identity, as used to build every `externalId`. */
  identity: string;
  project: string;
  /** The Project's Routes (already imported in this run). */
  routes: readonly K8sObject[];
  services: readonly K8sObject[];
  pods: readonly ProjectPod[];
  /** The Project's imported workloads: every one gets an entry, `[]` when nothing reaches it. */
  workloads: readonly TaggedWorkload[];
}

/**
 * `workloadKey → sorted, de-duplicated Route externalIds`. Only reports
 * workloads in `workloads`; pods that do not resolve to one contribute
 * nothing and never affect another workload's set.
 */
export function resolveRouteExposure(input: RouteExposureInput): Map<string, string[]> {
  const result = new Map<string, Set<string>>();
  for (const w of input.workloads) {
    const name = w.obj.metadata?.name;
    if (name) result.set(workloadKey(w.kind, name), new Set());
  }

  const servicesByName = new Map<string, K8sObject>();
  for (const s of input.services) {
    const name = s.metadata?.name;
    if (name) servicesByName.set(name, s);
  }
  const livePods = input.pods.filter((p) => p.live && p.workloadKey !== null);

  for (const route of input.routes) {
    const routeName = route.metadata?.name;
    if (!routeName) continue;
    const targetExternalId = buildExternalId(input.identity, {
      kind: "Route",
      name: routeName,
      project: input.project,
    });
    for (const serviceName of backendServices(route)) {
      const service = servicesByName.get(serviceName);
      const selector = service ? selectorOf(service) : null;
      if (!selector) continue;
      for (const pod of livePods) {
        if (!matches(selector, pod.labels)) continue;
        result.get(pod.workloadKey as string)?.add(targetExternalId);
      }
    }
  }

  return new Map([...result].map(([key, set]) => [key, [...set].sort()]));
}
