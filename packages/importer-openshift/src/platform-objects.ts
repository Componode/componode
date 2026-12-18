import type {
  DiscoveredAsset,
  DiscoveredAssetInstance,
  DiscoveredAssetRelationship,
  InstanceStatus,
} from "@componode/core";
import type { K8sObject } from "./discovery.js";
import { resolveEnvironment } from "./environment.js";
import { globMatch } from "./filter.js";
import { buildExternalId } from "./identity.js";
import { boundedLabels, slugOf, str, type Labels, type MapContext } from "./mapping.js";
import type { ProjectPod } from "./pod-images.js";

// Spec 102 / ADR-138 Amendment 7 — Operators, ImageStreams and BuildConfigs.
//
// Pure mappers and resolvers. Everything copied out of a cluster object is on
// an explicit allowlist and bounded: webhook secrets, `*Secret` references,
// strategy env vars and build logs are never read into an asset. Relationships
// are reported only when the cluster's own objects state them.

const MAX_TAGS = 50;
const MAX_TRIGGERS = 20;
const MAX_URL = 512;

const nameOf = (obj: K8sObject): string => obj.metadata?.name ?? "";
const SHA256 = /sha256:[a-f0-9]{64}/;

/** `{ns}/{csvName}` — key of an installed ClusterServiceVersion. */
export const csvKey = (namespace: string, name: string) => `${namespace}/${name}`;

// ---------------------------------------------------------------- Operators

export interface OperatorInputs {
  ctx: MapContext;
  subscriptions: K8sObject[];
  /** Installed ClusterServiceVersions keyed by `csvKey` (absent = not found). */
  installed: Map<string, K8sObject>;
  projectLabels: (namespace: string) => Labels;
  include: readonly string[];
  exclude: readonly string[];
}

export interface OperatorResult {
  assets: DiscoveredAsset[];
  /** `csvKey` of the installed CSV → Operator externalId. */
  byCsv: Map<string, string>;
}

/** Succeeded is healthy; any other phase (or a CSV that cannot be read) is an error; no installed version is stopped. */
function operatorStatus(installedCsv: string | null, csv: K8sObject | undefined): InstanceStatus {
  if (!installedCsv) return "STOPPED";
  return str(csv?.status?.phase, 32) === "Succeeded" ? "RUNNING" : "ERROR";
}

/** False when the Subscription reports an unhealthy catalog source; null when it says nothing. */
function catalogHealthy(sub: K8sObject): boolean | null {
  const conditions = Array.isArray(sub.status?.conditions) ? (sub.status?.conditions as { type?: unknown; status?: unknown }[]) : [];
  const c = conditions.find((x) => x.type === "CatalogSourcesUnhealthy");
  if (!c) return null;
  return c.status !== "True";
}

export function operatorExternalId(identity: string, pkg: string, namespace: string): string {
  return buildExternalId(identity, { kind: "Operator", name: `${pkg}@${namespace}` });
}

export function operatorAssets(input: OperatorInputs): OperatorResult {
  const assets: DiscoveredAsset[] = [];
  const byCsv = new Map<string, string>();
  const seen = new Set<string>();
  const { ctx } = input;
  for (const sub of input.subscriptions) {
    const namespace = str(sub.metadata?.namespace, 253);
    const pkg = str(sub.spec?.name, 253);
    if (!namespace || !pkg) continue;
    if (input.exclude.some((g) => globMatch(g, namespace))) continue;
    if (input.include.length > 0 && !input.include.some((g) => globMatch(g, namespace))) continue;
    const externalId = operatorExternalId(ctx.identity, pkg, namespace);
    if (seen.has(externalId)) continue;
    seen.add(externalId);

    const installedCsv = str(sub.status?.installedCSV, 253);
    const csv = installedCsv ? input.installed.get(csvKey(namespace, installedCsv)) : undefined;
    if (installedCsv) byCsv.set(csvKey(namespace, installedCsv), externalId);
    const version = str(csv?.spec?.version, 64);
    const status = operatorStatus(installedCsv, csv);
    const phase = str(csv?.status?.phase, 32);
    const instance: DiscoveredAssetInstance = {
      environment: resolveEnvironment(ctx.environmentLabel, ctx.environmentMap, sub.metadata?.labels, input.projectLabels(namespace)),
      externalId: `Operator/${pkg}@${namespace}:0`.slice(0, 500),
      url: null,
      status,
      version,
      deployedAt: null,
      rawConfig: { phase, installedCsv },
    };
    assets.push({
      category: "CONTAINER_ORCHESTRATION",
      provider: "OPENSHIFT",
      resourceType: "Operator",
      name: `${pkg} (${namespace})`.slice(0, 255),
      externalId,
      slug: slugOf(namespace, "operator", pkg),
      details: {
        kind: "Operator",
        package: pkg,
        namespace,
        channel: str(sub.spec?.channel, 128),
        catalogSource: str(sub.spec?.source, 253),
        catalogSourceNamespace: str(sub.spec?.sourceNamespace, 253),
        installPlanApproval: str(sub.spec?.installPlanApproval, 32),
        catalogSourceHealthy: catalogHealthy(sub),
        installedVersion: version,
        phase,
        labels: boundedLabels(sub.metadata?.labels),
      },
      instances: [instance],
    });
  }
  return { assets, byCsv };
}

/**
 * The Operator that owns a workload, from the workload's own
 * `ownerReferences` (OLM sets one to the ClusterServiceVersion on the
 * Deployments it creates). Never inferred from names or labels.
 */
export function matchWorkloadOperator(
  workload: K8sObject,
  project: string,
  byCsv: ReadonlyMap<string, string>,
): string | undefined {
  const refs = workload.metadata?.ownerReferences;
  if (!Array.isArray(refs)) return undefined;
  for (const ref of refs as { kind?: string; name?: string }[]) {
    if (ref.kind !== "ClusterServiceVersion" || !ref.name) continue;
    const hit = byCsv.get(csvKey(project, ref.name));
    if (hit) return hit;
  }
  return undefined;
}

// -------------------------------------------------------------- ImageStreams

/** Drops `user:pass@` from a scheme-qualified reference; plain image references pass through. */
function redactUserinfo(ref: string | null): string | null {
  return ref === null ? null : ref.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/i, "$1");
}

interface TagFact {
  name: string;
  sourceKind: string | null;
  sourceRef: string | null;
  digest: string | null;
  resolved: boolean;
}

function tagFacts(is: K8sObject): TagFact[] {
  const byName = new Map<string, TagFact>();
  const specTags = Array.isArray(is.spec?.tags) ? (is.spec?.tags as K8sObject[]) : [];
  for (const t of specTags) {
    const name = str((t as Record<string, unknown>).name, 128);
    if (!name) continue;
    const from = (t as { from?: { kind?: unknown; name?: unknown } }).from;
    byName.set(name, {
      name,
      sourceKind: str(from?.kind, 64),
      sourceRef: redactUserinfo(str(from?.name)),
      digest: null,
      resolved: false,
    });
  }
  const statusTags = Array.isArray(is.status?.tags) ? (is.status?.tags as K8sObject[]) : [];
  for (const t of statusTags) {
    const name = str((t as Record<string, unknown>).tag, 128);
    if (!name) continue;
    const items = Array.isArray((t as { items?: unknown }).items) ? ((t as { items: K8sObject[] }).items) : [];
    const head = items[0] as { image?: unknown } | undefined;
    const digest = typeof head?.image === "string" && SHA256.test(head.image) ? head.image.slice(0, 71) : null;
    const prior = byName.get(name) ?? { name, sourceKind: null, sourceRef: null, digest: null, resolved: false };
    byName.set(name, { ...prior, digest, resolved: items.length > 0 });
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(0, MAX_TAGS);
}

/** Every image digest the stream has recorded (current and history) — the match evidence. */
export function imageStreamDigests(is: K8sObject): string[] {
  const out = new Set<string>();
  const statusTags = Array.isArray(is.status?.tags) ? (is.status?.tags as K8sObject[]) : [];
  for (const t of statusTags) {
    const items = Array.isArray((t as { items?: unknown }).items) ? ((t as { items: unknown[] }).items) : [];
    for (const item of items) {
      const image = (item as { image?: unknown }).image;
      if (typeof image === "string") {
        const m = SHA256.exec(image);
        if (m) out.add(m[0]);
      }
    }
  }
  return [...out];
}

export function imageStreamExternalId(identity: string, project: string, name: string): string {
  return buildExternalId(identity, { kind: "ImageStream", name, project });
}

export function imageStreamAsset(ctx: MapContext, project: string, is: K8sObject): DiscoveredAsset {
  const name = nameOf(is);
  return {
    category: "PACKAGE_REGISTRY",
    provider: "OPENSHIFT",
    resourceType: "ImageStream",
    name: `${project}/${name}`.slice(0, 255),
    externalId: imageStreamExternalId(ctx.identity, project, name),
    slug: slugOf(project, "imagestream", name),
    details: {
      kind: "ImageStream",
      apiVersion: "image.openshift.io/v1",
      project,
      uid: str(is.metadata?.uid),
      labels: boundedLabels(is.metadata?.labels),
      tags: tagFacts(is),
    },
    instances: [],
  };
}

const podDigests = (pod: ProjectPod): string[] => {
  const out = new Set<string>();
  const status = (pod.raw.status ?? {}) as Record<string, unknown>;
  for (const key of ["containerStatuses", "initContainerStatuses"]) {
    const list = Array.isArray(status[key]) ? (status[key] as { imageID?: unknown }[]) : [];
    for (const s of list) {
      if (typeof s.imageID === "string") {
        const m = SHA256.exec(s.imageID);
        if (m) out.add(m[0]);
      }
    }
  }
  return [...out];
};

/**
 * workloadKey → names of the imported ImageStreams whose recorded digests
 * include an image a live pod of that workload reports. A digest recorded by
 * two streams is ambiguous and links to neither.
 */
export function matchWorkloadImageStreams(
  pods: readonly ProjectPod[],
  streams: ReadonlyMap<string, readonly string[]>,
): Map<string, string[]> {
  const byDigest = new Map<string, Set<string>>();
  for (const [stream, digests] of streams) {
    for (const d of digests) {
      const set = byDigest.get(d) ?? new Set<string>();
      set.add(stream);
      byDigest.set(d, set);
    }
  }
  const out = new Map<string, Set<string>>();
  for (const pod of pods) {
    if (!pod.workloadKey || !pod.live) continue;
    for (const digest of podDigests(pod)) {
      const hit = byDigest.get(digest);
      if (!hit || hit.size !== 1) continue;
      const set = out.get(pod.workloadKey) ?? new Set<string>();
      set.add([...hit][0] as string);
      out.set(pod.workloadKey, set);
    }
  }
  return new Map([...out].map(([k, v]) => [k, [...v].sort()]));
}

// -------------------------------------------------------------- BuildConfigs

/** Git URL as declared minus userinfo, query and fragment; null when unusable. */
export function stripGitUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  const value = raw.trim();
  try {
    const url = new URL(value);
    url.username = "";
    url.password = "";
    url.search = "";
    url.hash = "";
    return url.toString().slice(0, MAX_URL);
  } catch {
    // scp-like `git@host:org/repo.git` has no scheme; drop the user part.
    const scp = /^[^@/\s:]+@([^:/\s]+:[^?#\s]+)/.exec(value);
    return scp ? (scp[1] as string).slice(0, MAX_URL) : null;
  }
}

interface StreamRef {
  project: string;
  name: string;
}

function streamTagRef(ref: unknown, defaultProject: string): StreamRef | null {
  if (!ref || typeof ref !== "object") return null;
  const r = ref as { kind?: unknown; name?: unknown; namespace?: unknown };
  if (r.kind !== "ImageStreamTag" || typeof r.name !== "string") return null;
  const stream = r.name.split(":")[0];
  if (!stream) return null;
  const project = typeof r.namespace === "string" && r.namespace !== "" ? r.namespace : defaultProject;
  return { project, name: stream };
}

export interface BuildConfigFacts {
  input: StreamRef | null;
  output: StreamRef | null;
}

const STRATEGY_BLOCK: Record<string, string> = {
  Source: "sourceStrategy",
  Docker: "dockerStrategy",
  Custom: "customStrategy",
  JenkinsPipeline: "jenkinsPipelineStrategy",
};

export function buildConfigFacts(project: string, bc: K8sObject): BuildConfigFacts {
  const type = str(bc.spec?.strategy?.type, 32) ?? "";
  const block = STRATEGY_BLOCK[type];
  const strategy = block ? (bc.spec?.strategy as Record<string, any> | undefined)?.[block] : undefined;
  return {
    input: streamTagRef(strategy?.from, project),
    output: streamTagRef(bc.spec?.output?.to, project),
  };
}

export function buildConfigExternalId(identity: string, project: string, name: string): string {
  return buildExternalId(identity, { kind: "BuildConfig", name, project });
}

export function buildConfigAsset(
  ctx: MapContext,
  project: string,
  bc: K8sObject,
  relationships?: DiscoveredAssetRelationship[],
): DiscoveredAsset {
  const name = nameOf(bc);
  const facts = buildConfigFacts(project, bc);
  const triggers = Array.isArray(bc.spec?.triggers)
    ? [...new Set((bc.spec?.triggers as { type?: unknown }[]).map((t) => str(t.type, 32)).filter((t): t is string => t !== null))].slice(0, MAX_TRIGGERS)
    : [];
  const lastVersion = typeof bc.status?.lastVersion === "number" ? bc.status.lastVersion : null;
  const asset: DiscoveredAsset = {
    category: "JOB",
    provider: "OPENSHIFT",
    resourceType: "BuildConfig",
    name: `${project}/${name}`.slice(0, 255),
    externalId: buildConfigExternalId(ctx.identity, project, name),
    slug: slugOf(project, "buildconfig", name),
    details: {
      kind: "BuildConfig",
      apiVersion: "build.openshift.io/v1",
      project,
      uid: str(bc.metadata?.uid),
      labels: boundedLabels(bc.metadata?.labels),
      strategy: str(bc.spec?.strategy?.type, 32),
      triggers,
      outputKind: str(bc.spec?.output?.to?.kind, 64),
      outputImageStream: facts.output ? `${facts.output.project}/${facts.output.name}` : null,
      inputImageStream: facts.input ? `${facts.input.project}/${facts.input.name}` : null,
      gitSource: stripGitUrl(bc.spec?.source?.git?.uri),
      lastVersion,
    },
    instances: [],
  };
  if (relationships) asset.relationships = relationships;
  return asset;
}

/**
 * Declared edges for one Project's BuildConfigs (only used when the run opted
 * into declared edges): each BuildConfig depends on the ImageStream it builds
 * from and the one it builds into. Targets that are not yielded in the same
 * run are dropped by the backend, so cross-Project references are safe to
 * declare; self edges are dropped there too, and de-duplicated here.
 */
export function buildEdges(
  identity: string,
  project: string,
  buildConfigs: readonly K8sObject[],
): Map<string, DiscoveredAssetRelationship[]> {
  const byBuildConfig = new Map<string, DiscoveredAssetRelationship[]>();
  for (const bc of buildConfigs) {
    const name = nameOf(bc);
    if (!name) continue;
    const facts = buildConfigFacts(project, bc);
    const targets = new Set<string>();
    for (const ref of [facts.input, facts.output]) {
      if (ref) targets.add(imageStreamExternalId(identity, ref.project, ref.name));
    }
    byBuildConfig.set(name, [...targets].map((targetExternalId) => ({ type: "DEPENDS_ON" as const, targetExternalId })));
  }
  return byBuildConfig;
}
