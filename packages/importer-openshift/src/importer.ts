import {
  SPDX_EDGE_SUBJECT,
  buildLibraryAsset,
  dependsOnRels,
  fetchImageBom as coreFetchImageBom,
  indexBomEntries,
  normalizeRegistryHost,
  validateDiscoveredAsset,
  type BomCapabilityMarker,
  type DiscoveredBomEntry,
  type SpdxEdge,
  type CredentialTestResult,
  type DiscoveredAsset,
  type RegistryCredential,
  type Importer,
  type ImporterContext,
} from "@componode/core";
import { isClusterRequestError, OpenshiftClient } from "./client.js";
import { openshiftConfigBase, openshiftConfigSchema, type ResolvedOpenshiftConfig } from "./config.js";
import { openshiftTargetProfileSchema } from "./target-profile.js";
import { Discovery, prefetchOrdered, type ApiReader, type K8sObject } from "./discovery.js";
import { selectProjects } from "./filter.js";
import { resolveIdentity } from "./identity.js";
import { imagesFromPods, readProjectPods, workloadKey, type PodImageOutcome } from "./pod-images.js";
import { createPodSbomResolver, worstMarker, type FetchImageBom, type PodImageBom } from "./pod-sbom.js";
import {
  claimAsset,
  clusterAsset,
  projectAsset,
  routeAsset,
  workloadAsset,
  type MapContext,
  type WorkloadTopology,
} from "./mapping.js";
import { normalizeTopology, resolveWorkloadStorage } from "./storage-topology.js";
import { listProjectServices, resolveRouteExposure } from "./route-exposure.js";
import { routeCertificateAsset, routeCertificateRelationships } from "./route-certificate.js";
import {
  buildConfigAsset,
  buildEdges,
  imageStreamAsset,
  imageStreamDigests,
  imageStreamExternalId,
  matchWorkloadImageStreams,
  matchWorkloadOperator,
  operatorAssets,
} from "./platform-objects.js";

const PROJECT_CONCURRENCY = 4;

export type ApiReaderWithClose = ApiReader & { close?(): void };

/** Builds the cluster reader for a run — replaceable in unit tests. */
export type ApiFactory = (
  config: ResolvedOpenshiftConfig,
  secrets: Record<string, string>,
  signal: AbortSignal,
) => ApiReaderWithClose;

const defaultFactory: ApiFactory = (config, secrets, signal) =>
  new OpenshiftClient({
    endpoint: config.endpoint,
    token: secrets.token as string,
    caCert: secrets.caCert || undefined,
    signal,
  });

function emit(asset: DiscoveredAsset, what: string): DiscoveredAsset {
  if (!validateDiscoveredAsset(asset)) {
    throw new Error(`Invalid discovered asset for ${what}`);
  }
  return asset;
}

/** Keeps an incomplete-credential note visible when image reads add a worse marker. */
function withConfigNote(marker: BomCapabilityMarker, note: BomCapabilityMarker | undefined): BomCapabilityMarker {
  if (!note || marker === note) return marker;
  return { status: marker.status, message: `${note.message}; ${marker.message ?? marker.status}` };
}

/**
 * Spec 103: builds the registry credential from the two secrets and the host
 * list. Returns a marker (never throws) when the configuration is partial, so
 * a misconfiguration leaves registries anonymous instead of failing the run.
 */
function resolveRegistryCredential(
  hosts: readonly string[],
  secrets: Record<string, string>,
): { credential?: RegistryCredential; marker?: BomCapabilityMarker } {
  const username = secrets.registryUsername;
  const secret = secrets.registryPassword;
  if (!username && !secret && hosts.length === 0) return {};
  const normalized = hosts.map(normalizeRegistryHost).filter((h): h is string => h !== null);
  if (!username || !secret || normalized.length === 0) {
    return { marker: { status: "UNAVAILABLE", message: "registry credential configuration is incomplete" } };
  }
  return { credential: { username, secret, hosts: [...new Set(normalized)] } };
}

function outcomeMarker(outcome: PodImageOutcome): BomCapabilityMarker {
  return { status: outcome.status, ...(outcome.message ? { message: outcome.message } : {}) };
}

export class OpenshiftImporter implements Importer {
  readonly name = "openshift";
  readonly version = "1.7.0";

  constructor(
    private readonly makeApi: ApiFactory = defaultFactory,
    // Registry SBOM resolver (core's hardened OCI-referrers client); injectable for tests.
    private readonly fetchImageBom: FetchImageBom = (ref, options) => coreFetchImageBom(ref, options),
  ) {}

  async *run(
    config: Record<string, unknown>,
    secrets: Record<string, string>,
    context: ImporterContext,
  ): AsyncGenerator<DiscoveredAsset> {
    if (context.signal.aborted) return;

    context.reportPhase("Initializing");
    const configured = openshiftConfigSchema.parse(config);
    // Spec 104 / ADR-138 Amendment 9: the connection is either carried by the
    // config or resolved from the Hub-managed target the config selects.
    const endpoint =
      configured.endpoint ??
      openshiftTargetProfileSchema.parse(context.resolveTarget(configured.targetId as string)).endpoint;
    const parsed: ResolvedOpenshiftConfig = { ...configured, endpoint };
    if (!secrets.token) {
      throw new Error("openshift importer requires a token credential");
    }

    const api = this.makeApi(parsed, secrets, context.signal);
    try {
      const discovery = new Discovery(api);

      context.reportPhase("Resolving cluster");
      const facts = await discovery.readCluster();
      const identity = resolveIdentity({
        clusterId: facts.clusterId,
        sourceKey: parsed.sourceKey,
        endpoint: parsed.endpoint,
      });
      // ADR-056 A2: identity is reported before the first yield.
      await context.reportSourceIdentity({
        externalIdentity: identity,
        label: facts.infrastructureName,
      });
      const mapCtx: MapContext = {
        identity,
        endpoint: parsed.endpoint,
        environmentLabel: parsed.environmentLabel,
        environmentMap: parsed.environmentMap,
      };

      context.reportPhase("Listing projects");
      const projects = new Map<string, K8sObject>();
      for (const p of await discovery.listProjects()) {
        const name = p.metadata?.name;
        if (name) projects.set(name, p);
      }
      const selected = selectProjects([...projects.keys()], {
        include: parsed.projectInclude,
        exclude: parsed.projectExclude,
        includeSystem: parsed.includeSystemProjects,
      });
      context.logger.info("openshift projects selected", {
        listed: projects.size,
        selected: selected.length,
      });

      // Spec 098 - pod-image SBOM enrichment. Never constructed when the
      // opt-in is off, so there is no pod or registry traffic at all.
      // Spec 103 - the optional registry credential. Both secrets and at least
      // one listed host are required; anything else leaves registries anonymous
      // and is reported through the Cluster `podImageSbom` marker.
      const registry = resolveRegistryCredential(parsed.registryCredentialHosts, secrets);
      const podSbom = parsed.includePodImageSbom
        ? createPodSbomResolver({
            fetchImageBom: this.fetchImageBom,
            signal: context.signal,
            ...(registry.credential ? { credential: registry.credential } : {}),
          })
        : null;
      let podMarker: BomCapabilityMarker = registry.marker ?? { status: "OK" };
      const podStats = { workloads: 0, degradedProjects: 0 };
      // Spec 099 / ADR-136 Amendment 3 - observed topology carrier 2. The
      // Cluster marker is the worst outcome across Projects; never fails a run.
      let topologyMarker: BomCapabilityMarker = { status: "OK" };
      // Spec 100 — Route certificates (counts only; never certificate text).
      let certificateMarker: BomCapabilityMarker = { status: "OK" };
      const certificateStats = { declared: 0, notDeclared: 0, unreadable: 0 };
      const topologyStats = { attachedWorkloads: 0, degradedProjects: 0, placedWorkloads: 0, mountedClaims: 0, unresolvedWorkloads: 0 };
      // Spec 098 / ADR-133 - declared-edge carrier 5. Run-level library maps
      // are fed per workload and drained after the last Project so each
      // once-per-identity LIBRARY yield carries the run-wide edge union.
      const libraryEntries = new Map<string, DiscoveredBomEntry>();
      const libraryEdges = new Map<string, SpdxEdge>();

      // Spec 102 - Operators. Cluster-scoped Subscriptions are read once up
      // front so every Project's workloads can resolve their managing Operator.
      const platformStats = { operators: 0, imageStreams: 0, buildConfigs: 0, managedWorkloads: 0, imageLinkedWorkloads: 0 };
      let platformPodsDegraded = false;
      const operatorByCsv = new Map<string, string>();
      const operatorNames = new Map<string, string>();
      if (parsed.importPlatformObjects) {
        context.reportPhase("Reading Operators");
        const ops = await discovery.listOperators();
        const result = operatorAssets({
          ctx: mapCtx,
          subscriptions: ops.subscriptions,
          installed: ops.installed,
          projectLabels: (ns) => projects.get(ns)?.metadata?.labels,
          include: parsed.projectInclude,
          exclude: parsed.projectExclude,
        });
        for (const [k, v] of result.byCsv) operatorByCsv.set(k, v);
        for (const a of result.assets) {
          operatorNames.set(a.externalId, a.name);
          platformStats.operators += 1;
          yield emit(a, `Operator ${a.name}`);
        }
      }

      const perProject = prefetchOrdered(
        selected,
        async (name) => ({ name, res: await discovery.listProjectResources(name, parsed.importPlatformObjects) }),
        PROJECT_CONCURRENCY,
      );
      for await (const { name, res } of perProject) {
        if (context.signal.aborted) return;
        context.reportPhase(`Processing ${name}`);
        const project = projects.get(name) as K8sObject;
        const labels = project.metadata?.labels;
        yield emit(projectAsset(mapCtx, project), `Project ${name}`);

        // One pod/controller read per Project, shared by both enrichment
        // passes (spec 099 FR-020); neither opt-in => no pod traffic at all.
        const podRead =
          podSbom || parsed.importObservedTopology || parsed.importPlatformObjects
            ? await readProjectPods(api, name, res.workloads, context.signal)
            : undefined;

        let podBoms: Map<string, PodImageBom> | undefined;
        let degraded: BomCapabilityMarker | undefined;
        if (podSbom && podRead) {
          context.reportPhase(`Collecting pod image SBOMs in ${name}`);
          const outcome = podRead.outcome;
          if (outcome.status === "OK") {
            podBoms = await podSbom.resolve(imagesFromPods(podRead.pods));
            for (const bom of podBoms.values()) podMarker = worstMarker(podMarker, bom.marker);
          } else {
            degraded = outcomeMarker(outcome);
            podMarker = worstMarker(podMarker, degraded);
            podStats.degradedProjects += 1;
          }
        }

        // Specs 099/101 - Route exposure, claim mounts and cluster placement. Present (possibly []) for every workload
        // of a fully-read Project; absent, with a marker, when any read of the
        // chain did not complete - never a partially authoritative set.
        let exposure: Map<string, string[]> | undefined;
        // Spec 101 - cluster placement and claim mounts, from the same pod read.
        let storage: ReturnType<typeof resolveWorkloadStorage> | undefined;
        let topologyDegraded: BomCapabilityMarker | undefined;
        if (parsed.importObservedTopology && podRead) {
          context.reportPhase(`Resolving Route exposure in ${name}`);
          let failure: PodImageOutcome | undefined = podRead.outcome.status === "OK" ? undefined : podRead.outcome;
          let services: K8sObject[] = [];
          if (!failure) {
            const listed = await listProjectServices(api, name, context.signal);
            if (listed.outcome.status === "OK") services = listed.services;
            else failure = listed.outcome;
          }
          if (failure) {
            topologyDegraded = outcomeMarker(failure);
            topologyMarker = worstMarker(topologyMarker, topologyDegraded);
            topologyStats.degradedProjects += 1;
          } else {
            exposure = resolveRouteExposure({
              identity,
              project: name,
              routes: res.routes,
              services,
              pods: podRead.pods,
              workloads: res.workloads,
            });
            storage = resolveWorkloadStorage({
              identity,
              project: name,
              workloads: res.workloads,
              pods: podRead.pods,
              claimNames: new Set(
                res.claims.map((c) => c.metadata?.name).filter((n): n is string => typeof n === "string" && n !== ""),
              ),
            });
          }
        }

        // Spec 102 - ImageStreams and BuildConfigs of this Project, and the
        // workload -> ImageStream matches from the pods already read.
        let imageMatches: Map<string, string[]> | undefined;
        if (parsed.importPlatformObjects) {
          const streams = (res.imageStreams ?? []).filter((s) => s.metadata?.name);
          const buildConfigs = (res.buildConfigs ?? []).filter((b) => b.metadata?.name);
          const edges = parsed.importDeclaredEdges ? buildEdges(identity, name, buildConfigs) : undefined;
          const digests = new Map<string, string[]>();
          for (const is of streams) {
            const streamName = is.metadata?.name as string;
            digests.set(streamName, imageStreamDigests(is));
            platformStats.imageStreams += 1;
            yield emit(imageStreamAsset(mapCtx, name, is), `ImageStream in ${name}`);
          }
          for (const bc of buildConfigs) {
            platformStats.buildConfigs += 1;
            yield emit(
              buildConfigAsset(mapCtx, name, bc, edges ? (edges.get(bc.metadata?.name as string) ?? []) : undefined),
              `BuildConfig in ${name}`,
            );
          }
          if (podRead && podRead.outcome.status === "OK") {
            imageMatches = matchWorkloadImageStreams(podRead.pods, digests);
          } else {
            platformPodsDegraded = true;
          }
        }

        for (const w of res.workloads) {
          const key = workloadKey(w.kind, w.obj.metadata?.name ?? "");
          const found = podBoms?.get(key);
          const bom = found
            ? { entries: found.entries, marker: found.marker }
            : degraded
              ? { marker: degraded }
              : undefined;
          if (found?.entries) podStats.workloads += 1;
          const targets = exposure?.get(key);
          const stored = storage?.get(key);
          let topology: WorkloadTopology | undefined;
          if (exposure && stored && "unresolved" in stored) {
            // A mounted claim this run cannot resolve: only this workload omits
            // its set (prior claims kept); the message never names the claim.
            const marker: BomCapabilityMarker = {
              status: "UNAVAILABLE",
              message: `a mounted volume claim could not be resolved in ${name}`,
            };
            topologyMarker = worstMarker(topologyMarker, marker);
            topologyStats.unresolvedWorkloads += 1;
            topology = { marker };
          } else if (exposure) {
            const entries = normalizeTopology([
              ...(stored && "entries" in stored ? stored.entries : []),
              ...(targets ?? []).map((targetExternalId) => ({ type: "ATTACHED_TO" as const, targetExternalId })),
            ]);
            topologyStats.placedWorkloads += entries.filter((e) => e.type === "RUNS_ON").length;
            topologyStats.mountedClaims += entries.filter((e) => e.type === "MOUNTS").length;
            topology = { entries };
          } else if (topologyDegraded) {
            topology = { marker: topologyDegraded };
          }
          if (targets && targets.length > 0) topologyStats.attachedWorkloads += 1;
          const asset = workloadAsset(mapCtx, name, labels, w, bom, topology);
          if (parsed.importDeclaredEdges && found?.entries) {
            // `relationships` is present (possibly []) exactly when
            // `bomEntries` is: field presence is the edge pass's authority
            // signal. Source-side SUBJECT is this workload; target-side
            // SUBJECT was already resolved to docker-image:{digestRef}.
            asset.relationships = dependsOnRels(
              (found.edges ?? []).map((e) => ({
                from: e.from === SPDX_EDGE_SUBJECT ? asset.externalId : e.from,
                to: e.to,
              })),
              asset.externalId,
            );
            for (const [purlIdentity, entry] of indexBomEntries(found.entries)) {
              if (!libraryEntries.has(purlIdentity)) libraryEntries.set(purlIdentity, entry);
            }
            for (const e of found.edges ?? []) {
              const key = `${e.from} ${e.to}`;
              if (!libraryEdges.has(key)) libraryEdges.set(key, e);
            }
          }
          if (parsed.importPlatformObjects) {
            const operator = matchWorkloadOperator(w.obj, name, operatorByCsv);
            const linked = imageMatches?.get(key) ?? [];
            if (operator) platformStats.managedWorkloads += 1;
            if (linked.length > 0) platformStats.imageLinkedWorkloads += 1;
            if (operator || linked.length > 0) {
              asset.details = {
                ...asset.details,
                ...(operator ? { managedBy: operatorNames.get(operator) ?? null } : {}),
                ...(linked.length > 0 ? { imageStreams: linked.map((s) => `${name}/${s}`) } : {}),
              };
            }
            if (parsed.importDeclaredEdges) {
              const rels = [
                ...(operator ? [{ type: "DEPENDS_ON" as const, targetExternalId: operator }] : []),
                ...linked.map((s) => ({ type: "DEPENDS_ON" as const, targetExternalId: imageStreamExternalId(identity, name, s) })),
              ];
              if (rels.length > 0) asset.relationships = [...(asset.relationships ?? []), ...rels];
            }
          }
          yield emit(asset, `${w.kind} in ${name}`);
        }
        for (const r of res.routes) {
          if (!parsed.trackRouteCertificates) {
            yield emit(routeAsset(mapCtx, name, labels, r), `Route in ${name}`);
            continue;
          }
          const cert = routeCertificateAsset({ identity, project: name, route: r });
          const unreadable = cert.state === "UNREADABLE";
          const marker: BomCapabilityMarker = unreadable
            ? { status: "UNAVAILABLE", message: "A Route's declared certificate could not be read" }
            : { status: "OK" };
          if (cert.state === "DECLARED") certificateStats.declared += 1;
          else if (unreadable) certificateStats.unreadable += 1;
          else certificateStats.notDeclared += 1;
          if (unreadable) certificateMarker = worstMarker(certificateMarker, marker);
          const routeWithCertificate = routeAsset(mapCtx, name, labels, r, marker);
          if (parsed.importDeclaredEdges) {
            routeWithCertificate.relationships = routeCertificateRelationships(cert.state, cert.asset.externalId);
          }
          yield emit(routeWithCertificate, `Route in ${name}`);
          yield emit(cert.asset, `Route certificate in ${name}`);
        }
        for (const c of res.claims) {
          yield emit(claimAsset(mapCtx, name, c), `PersistentVolumeClaim in ${name}`);
        }
      }

      if (context.signal.aborted) return;
      if (parsed.importDeclaredEdges) {
        const allEdges = [...libraryEdges.values()];
        for (const [purlIdentity, entry] of libraryEntries) {
          if (context.signal.aborted) return;
          yield emit(
            buildLibraryAsset(purlIdentity, entry, dependsOnRels(allEdges, purlIdentity)),
            `library ${purlIdentity}`,
          );
        }
      }
      if (podSbom) {
        context.logger.info("openshift pod image sbom", {
          workloadsWithSbom: podStats.workloads,
          degradedProjects: podStats.degradedProjects,
          status: podMarker.status,
        });
      }
      if (parsed.importObservedTopology) {
        context.logger.info("openshift observed topology", {
          workloadsAttached: topologyStats.attachedWorkloads,
          placedWorkloads: topologyStats.placedWorkloads,
          mountedClaims: topologyStats.mountedClaims,
          unresolvedWorkloads: topologyStats.unresolvedWorkloads,
          degradedProjects: topologyStats.degradedProjects,
          status: topologyMarker.status,
        });
      }
      if (parsed.importPlatformObjects) {
        context.logger.info("openshift platform objects", { ...platformStats });
      }
      if (parsed.trackRouteCertificates) {
        context.logger.info("openshift route certificates", {
          declared: certificateStats.declared,
          notDeclared: certificateStats.notDeclared,
          unreadable: certificateStats.unreadable,
          status: certificateMarker.status,
        });
      }
      // Last, so its capability markers cover every list the run attempted.
      const capabilities = {
        ...discovery.capabilities,
        ...(podSbom ? { podImageSbom: withConfigNote(podMarker, registry.marker) } : {}),
        ...(parsed.importObservedTopology ? { observedTopology: topologyMarker } : {}),
        ...(parsed.trackRouteCertificates ? { routeCertificates: certificateMarker } : {}),
        ...(parsed.importPlatformObjects
          ? {
              platformObjects: ["operators", "imageStreams", "buildConfigs"].some((k) => k in discovery.capabilities)
                ? { status: "UNAVAILABLE" as const, message: "one or more API groups are not served by this cluster" }
                : platformPodsDegraded
                  ? { status: "UNAVAILABLE" as const, message: "pods could not be read in one or more Projects; ImageStream links were omitted" }
                  : { status: "OK" as const },
            }
          : {}),
      };
      yield emit(clusterAsset(mapCtx, facts, capabilities), "Cluster");
      context.reportPhase("Completed");
    } finally {
      api.close?.();
    }
  }

  /**
   * Credential probe: one authenticated `GET /version`. Every message is
   * built from a status class, host or error code � never the token, a
   * response body or the request path (ADR-138 Amendment 1).
   */
  async testSecrets(
    secrets: Record<string, string>,
    config?: Record<string, unknown>,
    resolvedTarget?: unknown,
  ): Promise<CredentialTestResult> {
    const parsed = openshiftConfigBase.partial().safeParse(config ?? {});
    // Spec 104: the address comes from the config or from the Hub-resolved target.
    const profile = openshiftTargetProfileSchema.safeParse(resolvedTarget);
    const endpoint = parsed.success ? (parsed.data.endpoint ?? (profile.success ? profile.data.endpoint : undefined)) : undefined;
    if (!parsed.success || !endpoint) {
      return { ok: false, error: "A valid https endpoint is required to test the credential" };
    }
    if (!secrets.token) {
      return { ok: false, error: "A token credential is required" };
    }
    if (Boolean(secrets.registryUsername) !== Boolean(secrets.registryPassword)) {
      return { ok: false, error: "Provide both the registry username and password, or neither" };
    }
    const api = this.makeApi(
      { ...parsed.data, endpoint } as ResolvedOpenshiftConfig,
      secrets,
      AbortSignal.timeout(15_000),
    );
    try {
      await api.get("/version", "version");
      return { ok: true };
    } catch (err) {
      if (isClusterRequestError(err)) {
        return {
          ok: false,
          error:
            err.status === 401
              ? "Authentication failed (401): check the token"
              : `OpenShift API request failed (${err.status})`,
        };
      }
      // Client-built messages are non-secret by construction.
      return { ok: false, error: err instanceof Error ? err.message : "Connection test failed" };
    } finally {
      api.close?.();
    }
  }
}
