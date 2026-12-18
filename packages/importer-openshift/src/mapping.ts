import {
  canonicalizeSourceIdentity,
  slugify,
  type BomCapabilityMarker,
  type DiscoveredAsset,
  type DiscoveredAssetInstance,
  type DiscoveredBomEntry,
  type DiscoveredObservedTopology,
  type Environment,
} from "@componode/core";
import type { Capabilities, ClusterFacts, K8sObject, TaggedWorkload } from "./discovery.js";
import { resolveEnvironment } from "./environment.js";
import { buildExternalId } from "./identity.js";
import { replicaFacts, routeStatus, workloadStatus } from "./status.js";

// DiscoveredAsset mapping (data-model.md). Everything copied out of a cluster
// object is on an explicit allowlist and bounded — never spread an object,
// never copy annotations (kubectl `last-applied-configuration` can embed
// secrets), env vars, args, commands, volume sources or TLS key material.

export interface MapContext {
  /** Resolved Source identity (cluster ID | sourceKey | canonical endpoint). */
  identity: string;
  /** Configured API endpoint (https, no credentials). */
  endpoint: string;
  environmentLabel: string;
  environmentMap: Readonly<Record<string, Environment>>;
}

const MAX_LABELS = 20;
const MAX_LABEL_VALUE = 256;
const MAX_CONDITIONS = 10;
const MAX_CONTAINERS = 20;
const MAX_DESCRIPTION = 1024;
const MAX_TEXT = 256;

export type Labels = Record<string, string> | undefined;

export const str = (v: unknown, max = MAX_TEXT): string | null =>
  typeof v === "string" && v !== "" ? v.slice(0, max) : null;

export function boundedLabels(labels: Labels): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of Object.keys(labels ?? {}).sort().slice(0, MAX_LABELS)) {
    const value = (labels as Record<string, unknown>)[key];
    out[key] = typeof value === "string" ? value.slice(0, MAX_LABEL_VALUE) : "";
  }
  return out;
}

function nameOf(obj: K8sObject): string {
  return obj.metadata?.name ?? "";
}

const nsName = (project: string, name: string) => `${project}/${name}`.slice(0, 255);
export const slugOf = (...parts: string[]) => slugify(parts.join("-"), 100);

function commonDetails(project: string, kind: string, apiVersion: string, obj: K8sObject) {
  return {
    project,
    kind,
    apiVersion,
    uid: str(obj.metadata?.uid),
    labels: boundedLabels(obj.metadata?.labels),
  };
}

function environmentOf(ctx: MapContext, projectLabels: Labels, obj: K8sObject) {
  return resolveEnvironment(ctx.environmentLabel, ctx.environmentMap, obj.metadata?.labels, projectLabels);
}

export function clusterAsset(
  ctx: MapContext,
  facts: ClusterFacts,
  capabilities: Capabilities,
): DiscoveredAsset {
  const host = new URL(ctx.endpoint).hostname;
  const name = (facts.infrastructureName ?? host).slice(0, 255);
  return {
    category: "CONTAINER_ORCHESTRATION",
    provider: "OPENSHIFT",
    resourceType: "Cluster",
    name,
    externalId: buildExternalId(ctx.identity, { kind: "Cluster", name: "cluster" }),
    slug: slugOf(name, "cluster"),
    details: {
      clusterId: facts.clusterId ?? null,
      version: facts.version ?? null,
      channel: facts.channel ?? null,
      platform: facts.platform ?? null,
      apiServerUrl: canonicalizeSourceIdentity(ctx.endpoint),
      ...(Object.keys(capabilities).length > 0 ? { capabilities } : {}),
    },
    instances: [],
  };
}

export function projectAsset(ctx: MapContext, project: K8sObject): DiscoveredAsset {
  const name = nameOf(project);
  const annotations = project.metadata?.annotations ?? {};
  return {
    category: "CONTAINER_ORCHESTRATION",
    provider: "OPENSHIFT",
    resourceType: "Project",
    name,
    externalId: buildExternalId(ctx.identity, { kind: "Project", name, project: name }),
    slug: slugOf(name, "project"),
    details: {
      project: name,
      kind: "Project",
      displayName: str(annotations["openshift.io/display-name"]),
      description: str(annotations["openshift.io/description"], MAX_DESCRIPTION),
      phase: str(project.status?.phase),
      labels: boundedLabels(project.metadata?.labels),
    },
    instances: [],
  };
}

interface PodSpecLike {
  containers?: { name?: string; image?: string }[];
}

function imagesOf(kind: TaggedWorkload["kind"], obj: K8sObject): { container: string; image: string }[] {
  const podSpec: PodSpecLike | undefined =
    kind === "CronJob"
      ? obj.spec?.jobTemplate?.spec?.template?.spec
      : obj.spec?.template?.spec;
  return (podSpec?.containers ?? [])
    .slice(0, MAX_CONTAINERS)
    .filter((c) => typeof c.image === "string")
    .map((c) => ({ container: str(c.name) ?? "", image: str(c.image, 512) ?? "" }));
}

function strategyOf(kind: TaggedWorkload["kind"], obj: K8sObject): string | null {
  const type =
    kind === "StatefulSet" || kind === "DaemonSet"
      ? obj.spec?.updateStrategy?.type
      : kind === "CronJob"
        ? obj.spec?.concurrencyPolicy
        : obj.spec?.strategy?.type;
  return str(type, 64);
}

function conditionsOf(obj: K8sObject) {
  const conditions = Array.isArray(obj.status?.conditions) ? (obj.status?.conditions as Record<string, unknown>[]) : [];
  return conditions.slice(0, MAX_CONDITIONS).map((c) => ({
    type: str(c.type, 64) ?? "",
    status: str(c.status, 16) ?? "",
    reason: str(c.reason, 128),
  }));
}

/**
 * Pod-image BOM for one workload (spec 098). `entries` present ⇔ ≥1 image
 * SBOM resolved; a marker-only value means no SBOM data — the fields stay
 * absent so the run is non-authoritative and prior rows are kept
 * (ADR-057 A1). Relationships are attached by the importer, not here.
 */
export interface WorkloadBom {
  entries?: DiscoveredBomEntry[];
  marker: BomCapabilityMarker;
}

/**
 * Observed topology for one workload (specs 099 and 101, ADR-136): `ATTACHED_TO`
 * Routes, `MOUNTS` claims and `RUNS_ON` the Cluster. `entries` present
 * (including `[]`) is authoritative for the instance; a marker-only value
 * means the chain could not be read, so the field stays absent and prior
 * claims are preserved.
 */
export interface WorkloadTopology {
  entries?: DiscoveredObservedTopology[];
  marker?: BomCapabilityMarker;
}

export function workloadAsset(
  ctx: MapContext,
  project: string,
  projectLabels: Labels,
  w: TaggedWorkload,
  bom?: WorkloadBom,
  topology?: WorkloadTopology,
): DiscoveredAsset {
  const name = nameOf(w.obj);
  const local = `${project}:${w.kind}/${name}`;
  const rawConfig: Record<string, unknown> = {
    images: imagesOf(w.kind, w.obj),
    strategy: strategyOf(w.kind, w.obj),
    conditions: conditionsOf(w.obj),
  };
  const replicas = replicaFacts(w.kind, w.obj);
  if (replicas) rawConfig.replicas = replicas;
  if (w.kind === "CronJob") {
    rawConfig.schedule = str(w.obj.spec?.schedule, 128);
    rawConfig.suspended = w.obj.spec?.suspend === true;
  }
  const instance: DiscoveredAssetInstance = {
    environment: environmentOf(ctx, projectLabels, w.obj),
    externalId: `${local}:0`,
    url: null,
    status: workloadStatus(w.kind, w.obj),
    version: null,
    deployedAt: null,
    rawConfig,
  };
  const asset: DiscoveredAsset = {
    category: "CONTAINER",
    provider: "OPENSHIFT",
    resourceType: w.kind,
    name: nsName(project, name),
    externalId: buildExternalId(ctx.identity, { kind: w.kind, name, project }),
    slug: slugOf(project, w.kind, name),
    details: {
      ...commonDetails(project, w.kind, w.apiVersion, w.obj),
      ...(w.kind === "DeploymentConfig" ? { deprecated: true } : {}),
      ...(bom || topology?.marker
        ? {
            capabilities: {
              ...(bom ? { bomInventory: bom.marker } : {}),
              ...(topology?.marker ? { observedTopology: topology.marker } : {}),
            },
          }
        : {}),
    },
    instances: [instance],
  };
  if (bom?.entries) asset.bomEntries = bom.entries;
  if (topology?.entries) instance.observedTopology = topology.entries;
  return asset;
}

function routeUrl(host: string | null, tls: boolean): string | null {
  if (!host) return null;
  const url = `${tls ? "https" : "http"}://${host}`;
  try {
    new URL(url);
    return url;
  } catch {
    return null;
  }
}

export function routeAsset(
  ctx: MapContext,
  project: string,
  projectLabels: Labels,
  route: K8sObject,
  // Spec 100 — present only while Route certificate tracking is on.
  certificateMarker?: BomCapabilityMarker,
): DiscoveredAsset {
  const name = nameOf(route);
  const host = str(route.spec?.host, 253);
  const termination = str(route.spec?.tls?.termination, 32);
  const status = routeStatus(route);
  const instance: DiscoveredAssetInstance = {
    environment: environmentOf(ctx, projectLabels, route),
    externalId: `${project}:Route/${name}:0`,
    url: routeUrl(host, termination !== null),
    status,
    version: null,
    deployedAt: null,
    rawConfig: { host, path: str(route.spec?.path, 256), tlsTermination: termination },
  };
  return {
    category: "NETWORK",
    provider: "OPENSHIFT",
    resourceType: "Route",
    name: nsName(project, name),
    externalId: buildExternalId(ctx.identity, { kind: "Route", name, project }),
    slug: slugOf(project, "route", name),
    details: {
      ...commonDetails(project, "Route", "route.openshift.io/v1", route),
      host,
      path: str(route.spec?.path, 256),
      tlsTermination: termination,
      targetService: str(route.spec?.to?.name, 253),
      admitted: status === null ? null : status === "RUNNING",
      ...(certificateMarker ? { capabilities: { routeCertificates: certificateMarker } } : {}),
    },
    instances: [instance],
  };
}

export function claimAsset(ctx: MapContext, project: string, claim: K8sObject): DiscoveredAsset {
  const name = nameOf(claim);
  const accessModes = Array.isArray(claim.spec?.accessModes)
    ? (claim.spec?.accessModes as unknown[]).filter((m): m is string => typeof m === "string").slice(0, 4)
    : [];
  return {
    category: "STORAGE",
    provider: "OPENSHIFT",
    resourceType: "PersistentVolumeClaim",
    name: nsName(project, name),
    externalId: buildExternalId(ctx.identity, { kind: "PersistentVolumeClaim", name, project }),
    slug: slugOf(project, "pvc", name),
    details: {
      ...commonDetails(project, "PersistentVolumeClaim", "v1", claim),
      storageClass: str(claim.spec?.storageClassName, 253),
      accessModes,
      requestedStorage: str(claim.spec?.resources?.requests?.storage, 64),
      phase: str(claim.status?.phase, 32),
      volumeMode: str(claim.spec?.volumeMode, 32),
    },
    instances: [],
  };
}
