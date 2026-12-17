import { parseRepoDigest } from "@componode/core";
import { isClusterRequestError } from "./client.js";
import type { ApiReader, K8sObject, TaggedWorkload } from "./discovery.js";

// Pod → workload image resolution (spec 098, ADR-138 Amendment 3).
//
// Enrichment, not inventory: a pod or controller list that cannot be read
// never fails the run and never retires anything — it only means the image
// digests are unknown, which the caller reports as a capability marker and
// by omitting `bomEntries`/`relationships` (ADR-057 A1: field absent = keep
// prior rows). That is the deliberate exception to ADR-138 Amendment 1's
// fail-closed rule, which exists because absent *Components* are retired.
//
// Only owner references are used to map pods to workloads — never names.
// Read-only `list` calls on pods, replicasets, replicationcontrollers and
// jobs; never Secrets, ConfigMaps or ImageStreams.

export type PodImageStatus = "OK" | "FORBIDDEN" | "UNAVAILABLE" | "ERROR";

export interface PodImageOutcome {
  status: PodImageStatus;
  message?: string;
}

/** `{Kind}/{name}` within one Project. */
export function workloadKey(kind: string, name: string): string {
  return `${kind}/${name}`;
}

/** workloadKey → spec image → pullable digest reference (null when unknown). */
export type WorkloadImages = Map<string, Map<string, string | null>>;

interface OwnerRef {
  kind?: string;
  name?: string;
  controller?: boolean;
}

interface Owner {
  kind: string;
  name: string;
}

function ownerOf(obj: K8sObject): Owner | null {
  const refs = obj.metadata?.ownerReferences;
  if (!Array.isArray(refs)) return null;
  const list = refs as OwnerRef[];
  const ref = list.find((r) => r.controller === true) ?? list[0];
  return ref?.kind && ref.name ? { kind: ref.kind, name: ref.name } : null;
}

function indexOwners(objects: unknown[]): Map<string, Owner> {
  const out = new Map<string, Owner>();
  for (const o of objects as K8sObject[]) {
    const name = o.metadata?.name;
    const owner = ownerOf(o);
    if (typeof name === "string" && owner) out.set(name, owner);
  }
  return out;
}

/** `docker-pullable://repo@sha256:…` / `cri-o://…` / bare → `repo@sha256:…`. */
function pullableDigest(imageID: unknown): string | null {
  if (typeof imageID !== "string" || imageID === "") return null;
  const idx = imageID.indexOf("://");
  const candidate = idx >= 0 ? imageID.slice(idx + 3) : imageID;
  return parseRepoDigest(candidate) ? candidate : null;
}

interface ContainerLike {
  name?: string;
  image?: string;
}
interface StatusLike {
  name?: string;
  imageID?: string;
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function digestFor(container: ContainerLike, statuses: StatusLike[]): string | null {
  const image = container.image;
  if (image && parseRepoDigest(image)) return image;
  const status = statuses.find((s) => s.name === container.name);
  return pullableDigest(status?.imageID);
}

/** Auth and TLS failures are not enrichment problems — they fail the run as they would anyway. */
export function mustPropagate(err: unknown, signal: AbortSignal): boolean {
  if (signal.aborted) return true;
  if (isClusterRequestError(err) && err.status === 401) return true;
  return err instanceof Error && /^TLS verification failed/.test(err.message);
}

/** Messages are built from the kind and a status class only — never a body, path query or token. */
export function outcomeFor(err: unknown, project: string): PodImageOutcome {
  if (isClusterRequestError(err)) {
    if (err.status === 403) {
      return { status: "FORBIDDEN", message: `forbidden: cannot list ${err.kind} in ${project}` };
    }
    if (err.status === 404) {
      return { status: "UNAVAILABLE", message: `${err.kind} API is not served for ${project}` };
    }
    return { status: "ERROR", message: `listing ${err.kind} in ${project} failed (${err.status})` };
  }
  return { status: "ERROR", message: `could not complete the pod read for ${project}` };
}

/** One pod of a Project, resolved to the imported workload that owns it (spec 099). */
export interface ProjectPod {
  name: string;
  /** `{Kind}/{name}` of the imported workload that owns the pod, or null. */
  workloadKey: string | null;
  labels: Record<string, string>;
  /** False once the pod finished (`Succeeded`/`Failed`) or is being deleted. */
  live: boolean;
  raw: K8sObject;
}

function podLabels(pod: K8sObject): Record<string, string> {
  const out: Record<string, string> = {};
  const labels = pod.metadata?.labels;
  if (labels && typeof labels === "object") {
    for (const [k, v] of Object.entries(labels)) if (typeof v === "string") out[k] = v;
  }
  return out;
}

function isLive(pod: K8sObject): boolean {
  const phase = (pod.status as Record<string, unknown> | undefined)?.phase;
  if (phase === "Succeeded" || phase === "Failed") return false;
  return pod.metadata?.deletionTimestamp === undefined || pod.metadata?.deletionTimestamp === null;
}

/**
 * Reads, once per Project, the pods plus the intermediate controllers
 * (ReplicaSets, ReplicationControllers, Jobs) and resolves every pod to the
 * imported workload that owns it through owner references only — never names.
 * Shared by the pod-image SBOM pass (spec 098) and the observed-topology pass
 * (spec 099) so a Project is read once when both are on. Enrichment, not
 * inventory: a failed or partial read returns an outcome, never a throw
 * (except abort / auth / TLS), and never a partial pod set.
 */
export async function readProjectPods(
  api: ApiReader,
  project: string,
  workloads: readonly TaggedWorkload[],
  signal: AbortSignal,
): Promise<{ pods: ProjectPod[]; outcome: PodImageOutcome }> {
  const enc = encodeURIComponent(project);
  const wanted = new Set<string>();
  for (const w of workloads) {
    const name = w.obj.metadata?.name;
    if (name) wanted.add(workloadKey(w.kind, name));
  }

  let pods: K8sObject[];
  let replicaSets: Map<string, Owner>;
  let controllers: Map<string, Owner>;
  let jobs: Map<string, Owner>;
  try {
    pods = (await api.list(`/api/v1/namespaces/${enc}/pods`, "pods")) as K8sObject[];
    if (pods.length === 0) return { pods: [], outcome: { status: "OK" } };
    replicaSets = indexOwners(await api.list(`/apis/apps/v1/namespaces/${enc}/replicasets`, "replicasets"));
    controllers = indexOwners(await api.list(`/api/v1/namespaces/${enc}/replicationcontrollers`, "replicationcontrollers"));
    jobs = indexOwners(await api.list(`/apis/batch/v1/namespaces/${enc}/jobs`, "jobs"));
  } catch (err) {
    if (mustPropagate(err, signal)) throw err;
    // Any partial read leaves the Project's pods unknown — never a
    // partially authoritative set.
    return { pods: [], outcome: outcomeFor(err, project) };
  }

  // A Map: owner kinds are cluster-supplied, so never index a plain object by them.
  const intermediate = new Map<string, Map<string, Owner>>([
    ["ReplicaSet", replicaSets],
    ["ReplicationController", controllers],
    ["Job", jobs],
  ]);

  const resolveKey = (pod: K8sObject): string | null => {
    const direct = ownerOf(pod);
    if (!direct) return null;
    let kind = direct.kind;
    let name = direct.name;
    const via = intermediate.get(kind);
    if (via) {
      const next = via.get(name);
      if (!next) return null;
      kind = next.kind;
      name = next.name;
    }
    const key = workloadKey(kind, name);
    return wanted.has(key) ? key : null;
  };

  return {
    pods: pods.map((raw) => ({
      name: raw.metadata?.name ?? "",
      workloadKey: resolveKey(raw),
      labels: podLabels(raw),
      live: isLive(raw),
      raw,
    })),
    outcome: { status: "OK" },
  };
}

/** Image digests per workload from already-read pods (spec 098 semantics). */
export function imagesFromPods(pods: readonly ProjectPod[]): WorkloadImages {
  const images: WorkloadImages = new Map();
  for (const { workloadKey: key, raw: pod } of pods) {
    if (!key) continue;
    const spec = (pod.spec ?? {}) as Record<string, unknown>;
    const status = (pod.status ?? {}) as Record<string, unknown>;
    const pairs: [ContainerLike[], StatusLike[]][] = [
      [asArray<ContainerLike>(spec.containers), asArray<StatusLike>(status.containerStatuses)],
      [asArray<ContainerLike>(spec.initContainers), asArray<StatusLike>(status.initContainerStatuses)],
    ];
    for (const [containers, statuses] of pairs) {
      for (const container of containers) {
        if (!container.image) continue;
        const perImage = images.get(key) ?? new Map<string, string | null>();
        const digest = digestFor(container, statuses);
        // A later replica that did report a digest upgrades an unknown one.
        if (!perImage.has(container.image) || (perImage.get(container.image) === null && digest !== null)) {
          perImage.set(container.image, digest);
        }
        images.set(key, perImage);
      }
    }
  }
  return images;
}

/**
 * Resolves, for one Project, which images each imported workload's running
 * pods use. `workloads` are the Project's already-discovered workloads; pods
 * whose owner chain does not end at one of them are ignored.
 */
export async function collectProjectPodImages(
  api: ApiReader,
  project: string,
  workloads: readonly TaggedWorkload[],
  signal: AbortSignal,
): Promise<{ images: WorkloadImages; outcome: PodImageOutcome }> {
  const { pods, outcome } = await readProjectPods(api, project, workloads, signal);
  return { images: imagesFromPods(pods), outcome };
}
