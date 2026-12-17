import type { InstanceStatus } from "@componode/core";
import type { K8sObject, WorkloadKind } from "./discovery.js";

// Operational-state mapping (data-model.md status table). Logical lifecycle
// is the core's concern; this is Instance.status only.

interface Condition {
  type?: string;
  status?: string;
}

function conditionIs(obj: K8sObject, type: string, status: string): boolean {
  const conditions = obj.status?.conditions as Condition[] | undefined;
  return Array.isArray(conditions) && conditions.some((c) => c.type === type && c.status === status);
}

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export interface ReplicaFacts {
  desired: number;
  ready: number;
  available: number;
  updated: number;
}

/** Bounded replica counts, or null for kinds without replicas (CronJob). */
export function replicaFacts(kind: WorkloadKind, obj: K8sObject): ReplicaFacts | null {
  if (kind === "CronJob") return null;
  if (kind === "DaemonSet") {
    return {
      desired: num(obj.status?.desiredNumberScheduled),
      ready: num(obj.status?.numberReady),
      available: num(obj.status?.numberAvailable),
      updated: num(obj.status?.updatedNumberScheduled),
    };
  }
  const specReplicas = obj.spec?.replicas;
  return {
    desired: typeof specReplicas === "number" ? specReplicas : 1,
    ready: num(obj.status?.readyReplicas),
    available: num(obj.status?.availableReplicas),
    updated: num(obj.status?.updatedReplicas),
  };
}

export function workloadStatus(kind: WorkloadKind, obj: K8sObject): InstanceStatus {
  if (kind === "CronJob") {
    return obj.spec?.suspend === true ? "STOPPED" : "RUNNING";
  }
  const facts = replicaFacts(kind, obj) as ReplicaFacts;
  if (facts.desired === 0) return "STOPPED";
  if (facts.ready >= facts.desired) return "RUNNING";
  if (facts.ready === 0) return "ERROR";
  // Partially ready: a rolling update unless the controller says otherwise.
  return conditionIs(obj, "Available", "False") || conditionIs(obj, "Progressing", "False")
    ? "ERROR"
    : "RUNNING";
}

interface Ingress {
  conditions?: Condition[];
}

export function routeStatus(obj: K8sObject): InstanceStatus | null {
  const ingress = (obj.status?.ingress as Ingress[] | undefined) ?? [];
  const admitted = ingress
    .flatMap((i) => i.conditions ?? [])
    .filter((c) => c.type === "Admitted");
  if (admitted.length === 0) return null;
  if (admitted.some((c) => c.status === "True")) return "RUNNING";
  return admitted.every((c) => c.status === "False") ? "ERROR" : null;
}
