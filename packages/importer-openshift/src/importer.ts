import {
  validateDiscoveredAsset,
  type CredentialTestResult,
  type DiscoveredAsset,
  type Importer,
  type ImporterContext,
} from "@componode/core";
import { isClusterRequestError, OpenshiftClient } from "./client.js";
import { openshiftConfigSchema, type OpenshiftConfig } from "./config.js";
import { Discovery, prefetchOrdered, type ApiReader, type K8sObject } from "./discovery.js";
import { selectProjects } from "./filter.js";
import { resolveIdentity } from "./identity.js";
import {
  claimAsset,
  clusterAsset,
  projectAsset,
  routeAsset,
  workloadAsset,
  type MapContext,
} from "./mapping.js";

const PROJECT_CONCURRENCY = 4;

export type ApiReaderWithClose = ApiReader & { close?(): void };

/** Builds the cluster reader for a run â€” replaceable in unit tests. */
export type ApiFactory = (
  config: OpenshiftConfig,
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

export class OpenshiftImporter implements Importer {
  readonly name = "openshift";
  readonly version = "1.0.0";

  constructor(private readonly makeApi: ApiFactory = defaultFactory) {}

  async *run(
    config: Record<string, unknown>,
    secrets: Record<string, string>,
    context: ImporterContext,
  ): AsyncGenerator<DiscoveredAsset> {
    if (context.signal.aborted) return;

    context.reportPhase("Initializing");
    const parsed = openshiftConfigSchema.parse(config);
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

      const perProject = prefetchOrdered(
        selected,
        async (name) => ({ name, res: await discovery.listProjectResources(name) }),
        PROJECT_CONCURRENCY,
      );
      for await (const { name, res } of perProject) {
        if (context.signal.aborted) return;
        context.reportPhase(`Processing ${name}`);
        const project = projects.get(name) as K8sObject;
        const labels = project.metadata?.labels;
        yield emit(projectAsset(mapCtx, project), `Project ${name}`);
        for (const w of res.workloads) {
          yield emit(workloadAsset(mapCtx, name, labels, w), `${w.kind} in ${name}`);
        }
        for (const r of res.routes) {
          yield emit(routeAsset(mapCtx, name, labels, r), `Route in ${name}`);
        }
        for (const c of res.claims) {
          yield emit(claimAsset(mapCtx, name, c), `PersistentVolumeClaim in ${name}`);
        }
      }

      if (context.signal.aborted) return;
      // Last, so its capability markers cover every list the run attempted.
      yield emit(clusterAsset(mapCtx, facts, discovery.capabilities), "Cluster");
      context.reportPhase("Completed");
    } finally {
      api.close?.();
    }
  }

  /**
   * Credential probe: one authenticated `GET /version`. Every message is
   * built from a status class, host or error code — never the token, a
   * response body or the request path (ADR-138 Amendment 1).
   */
  async testSecrets(
    secrets: Record<string, string>,
    config?: Record<string, unknown>,
  ): Promise<CredentialTestResult> {
    const parsed = openshiftConfigSchema.partial().safeParse(config ?? {});
    if (!parsed.success || !parsed.data.endpoint) {
      return { ok: false, error: "A valid https endpoint is required to test the credential" };
    }
    if (!secrets.token) {
      return { ok: false, error: "A token credential is required" };
    }
    const api = this.makeApi(
      parsed.data as OpenshiftConfig,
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
