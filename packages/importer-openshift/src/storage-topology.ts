import type { DiscoveredObservedTopology } from "@componode/core";
import type { TaggedWorkload } from "./discovery.js";
import { buildExternalId } from "./identity.js";
import { workloadKey, type ProjectPod } from "./pod-images.js";

// Cluster placement and claim mounts (spec 101, ADR-136 Amendment 4,
// ADR-138 Amendment 6).
//
// Evidence is the pod specs already read for pod-image SBOMs and Route
// exposure: a live pod's PersistentVolumeClaim volumes joined to the container
// `volumeMounts` that use them. Nothing is inferred from names, labels, storage
// class or capacity, and no volume name, sub-path, host path or other volume
// kind ever leaves this module.

/** `externalId` of the Cluster component the run yields. */
export function clusterExternalId(identity: string): string {
  return buildExternalId(identity, { kind: "Cluster", name: "cluster" });
}

export type WorkloadStorage = { entries: DiscoveredObservedTopology[] } | { unresolved: true };

export interface WorkloadStorageInput {
  /** Resolved Source identity, as used to build every `externalId`. */
  identity: string;
  project: string;
  /** The Project's imported workloads: every one is placed on the Cluster. */
  workloads: readonly TaggedWorkload[];
  pods: readonly ProjectPod[];
  /** Names of the PersistentVolumeClaims yielded for this Project in this run. */
  claimNames: ReadonlySet<string>;
}

type Rec = Record<string, unknown>;
const asRecords = (v: unknown): Rec[] =>
  Array.isArray(v) ? v.filter((x): x is Rec => !!x && typeof x === "object" && !Array.isArray(x)) : [];

const RANK: Record<DiscoveredObservedTopology["type"], number> = { RUNS_ON: 0, MOUNTS: 1, ATTACHED_TO: 2 };

/** Stable order and exact-duplicate collapse for one instance's topology set. */
export function normalizeTopology(entries: readonly DiscoveredObservedTopology[]): DiscoveredObservedTopology[] {
  const destination = (e: DiscoveredObservedTopology) => (e.type === "MOUNTS" ? e.destination : "");
  const unique = new Map<string, DiscoveredObservedTopology>();
  for (const e of entries) unique.set(JSON.stringify([e.type, e.targetExternalId, destination(e)]), e);
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return [...unique.values()].sort(
    (a, b) =>
      RANK[a.type] - RANK[b.type] ||
      cmp(a.targetExternalId, b.targetExternalId) ||
      cmp(destination(a), destination(b)),
  );
}

/**
 * Longest mount path reported. The path is stored in a unique index with the
 * claim identity, and pod specs are cluster-supplied, so an unbounded value
 * could fail ingest; a longer one is treated as unresolved, never truncated.
 */
export const MAX_MOUNT_PATH = 1024;

type PodMounts = { claim: string; path: string }[] | "unresolved";

/** (claim, mountPath) pairs a pod mounts, or "unresolved" when one cannot be tied to a usable path. */
function podMounts(pod: ProjectPod, claimNames: ReadonlySet<string>): PodMounts {
  const spec = (pod.raw.spec ?? {}) as Rec;
  const claimByVolume = new Map<string, string>();
  for (const v of asRecords(spec.volumes)) {
    const claim = (v.persistentVolumeClaim as Rec | undefined)?.claimName;
    if (typeof v.name === "string" && typeof claim === "string" && claim !== "") claimByVolume.set(v.name, claim);
  }
  const out: { claim: string; path: string }[] = [];
  for (const c of [...asRecords(spec.initContainers), ...asRecords(spec.containers)]) {
    for (const m of asRecords(c.volumeMounts)) {
      const claim = typeof m.name === "string" ? claimByVolume.get(m.name) : undefined;
      if (claim === undefined) continue; // not a claim volume: outside the relation model
      if (typeof m.mountPath !== "string" || m.mountPath === "" || m.mountPath.length > MAX_MOUNT_PATH) return "unresolved";
      if (!claimNames.has(claim)) return "unresolved";
      out.push({ claim, path: m.mountPath });
    }
  }
  return out;
}

/**
 * `workloadKey → { entries } | { unresolved }`. Every workload gets one
 * `RUNS_ON` the Cluster plus a `MOUNTS` per (claim, path) its live pods mount.
 * A mounted claim that was not yielded in this run (or has no usable path)
 * makes only that workload unresolved, so it keeps its prior claims
 * (ADR-136 §4). Pods that are finished, terminating, or not owned by an
 * imported workload contribute nothing.
 */
export function resolveWorkloadStorage(input: WorkloadStorageInput): Map<string, WorkloadStorage> {
  const cluster = clusterExternalId(input.identity);
  const mounts = new Map<string, DiscoveredObservedTopology[]>();
  const unresolved = new Set<string>();
  for (const w of input.workloads) {
    const name = w.obj.metadata?.name;
    if (name) mounts.set(workloadKey(w.kind, name), []);
  }

  for (const pod of input.pods) {
    if (!pod.live || pod.workloadKey === null) continue;
    const list = mounts.get(pod.workloadKey);
    if (!list) continue;
    const found = podMounts(pod, input.claimNames);
    if (found === "unresolved") {
      unresolved.add(pod.workloadKey);
      continue;
    }
    for (const { claim, path } of found) {
      list.push({
        type: "MOUNTS",
        targetExternalId: buildExternalId(input.identity, {
          kind: "PersistentVolumeClaim",
          name: claim,
          project: input.project,
        }),
        destination: path,
      });
    }
  }

  const result = new Map<string, WorkloadStorage>();
  for (const [key, list] of mounts) {
    result.set(
      key,
      unresolved.has(key)
        ? { unresolved: true }
        : { entries: normalizeTopology([{ type: "RUNS_ON", targetExternalId: cluster }, ...list]) },
    );
  }
  return result;
}
