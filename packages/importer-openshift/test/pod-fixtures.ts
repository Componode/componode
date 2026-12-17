import { vi } from "vitest";
import {
  NOOP_LOGGER,
  type DiscoveredAsset,
  type DiscoveredBomEntry,
  type ImageBomResult,
  type ImporterContext,
} from "@componode/core";
import { ClusterRequestError } from "../src/client.js";
import type { ApiReader } from "../src/discovery.js";
import { OpenshiftImporter } from "../src/importer.js";

// Shared fixtures for the spec 098 pod-image SBOM tests: a fake cluster that
// records request paths, a one-Project baseline with a Deployment and a
// StatefulSet, and a runner with an injected registry resolver.

export const ENDPOINT = "https://api.ocp.example.com:6443";
export const SECRETS = { token: "sha256~tok" };
export const dg = (c: string) => `sha256:${c.repeat(64)}`;
export const WEB_REF = `quay.io/acme/web@${dg("a")}`;
export const DB_REF = `quay.io/acme/db@${dg("b")}`;

export const entry = (purl: string): DiscoveredBomEntry => ({
  purl,
  name: purl.split("/").pop()!.split("@")[0]!,
  version: purl.split("@")[1] ?? null,
  evidenceSource: "IMAGE_LAYER",
  evidenceDetail: "referrers:x",
});

export function pod(name: string, kind: string, owner: string, image: string, imageID: string) {
  return {
    metadata: { name, ownerReferences: [{ kind, name: owner, controller: true }] },
    spec: { containers: [{ name: "c", image }] },
    status: { containerStatuses: [{ name: "c", imageID }] },
  };
}

export type Reply = unknown | Error;
export function fakeCluster(replies: Record<string, Reply>): ApiReader & { paths: string[] } {
  const paths: string[] = [];
  const find = (path: string, kind: string) => {
    paths.push(path);
    const clean = path.split("?")[0] as string;
    for (const [needle, r] of Object.entries(replies)) {
      if (clean.endsWith(needle)) {
        if (r instanceof Error) throw r;
        return r;
      }
    }
    if (clean.endsWith("/api/v1/namespaces")) return [];
    throw new ClusterRequestError(404, kind);
  };
  return { paths, get: async (p, k) => find(p, k), list: async (p, k) => find(p, k) as unknown[] };
}

export const baseReplies = (over: Record<string, Reply> = {}): Record<string, Reply> => ({
  "clusterversions/version": { spec: { clusterID: "cid-1" }, status: { desired: { version: "4.18.3" } } },
  "infrastructures/cluster": { status: { infrastructureName: "prod-abc" } },
  "/project.openshift.io/v1/projects": [{ metadata: { name: "shop" } }],
  "/namespaces/shop/deployments": [{ metadata: { name: "web" }, spec: { replicas: 1 }, status: { readyReplicas: 1 } }],
  "/namespaces/shop/statefulsets": [{ metadata: { name: "db" }, spec: { replicas: 1 }, status: { readyReplicas: 1 } }],
  "/namespaces/shop/daemonsets": [],
  "/namespaces/shop/deploymentconfigs": [],
  "/namespaces/shop/cronjobs": [],
  "/namespaces/shop/routes": [],
  "/namespaces/shop/persistentvolumeclaims": [],
  "/api/v1/namespaces/shop/pods": [
    pod("web-1", "ReplicaSet", "web-5d", "quay.io/acme/web:1", WEB_REF),
    pod("db-0", "StatefulSet", "db", "quay.io/acme/db:1", DB_REF),
  ],
  "/apis/apps/v1/namespaces/shop/replicasets": [{ metadata: { name: "web-5d", ownerReferences: [{ kind: "Deployment", name: "web" }] } }],
  "/api/v1/namespaces/shop/replicationcontrollers": [],
  "/apis/batch/v1/namespaces/shop/jobs": [],
  ...over,
});

export function context(): ImporterContext {
  return {
    runId: "run-1",
    logger: NOOP_LOGGER,
    signal: new AbortController().signal,
    reportPhase: vi.fn(),
    reportSourceIdentity: vi.fn(async () => undefined),
    resolveTarget: vi.fn(),
  };
}

export async function run(
  replies: Record<string, Reply>,
  config: Record<string, unknown>,
  images: Record<string, ImageBomResult>,
) {
  const importer = new OpenshiftImporter(
    () => fakeCluster(replies),
    async (ref) => images[ref] ?? { marker: { status: "UNAVAILABLE", message: "no SBOM attestation in registry referrers" } },
  );
  const out: DiscoveredAsset[] = [];
  for await (const a of importer.run({ endpoint: ENDPOINT, ...config }, SECRETS, context())) out.push(a);
  return out;
}


export interface RunResult {
  assets: DiscoveredAsset[];
  reader: ReturnType<typeof fakeCluster>;
  fetched: string[];
  logs: unknown[][];
}

/** Like `run`, but exposes the recorded request paths, registry calls and log calls. */
export async function runDetailed(
  replies: Record<string, Reply>,
  config: Record<string, unknown>,
  images: Record<string, ImageBomResult | Error>,
  overrides: Partial<ImporterContext> = {},
): Promise<RunResult> {
  const reader = fakeCluster(replies);
  const fetched: string[] = [];
  const logs: unknown[][] = [];
  const ctx = context();
  const logger = {
    ...NOOP_LOGGER,
    info: (...a: unknown[]) => void logs.push(a),
    warn: (...a: unknown[]) => void logs.push(a),
    error: (...a: unknown[]) => void logs.push(a),
    debug: (...a: unknown[]) => void logs.push(a),
  } as unknown as ImporterContext["logger"];
  const importer = new OpenshiftImporter(
    () => reader,
    async (ref) => {
      fetched.push(ref);
      const r = images[ref];
      if (r instanceof Error) throw r;
      return r ?? { marker: { status: "UNAVAILABLE", message: "no SBOM attestation in registry referrers" } };
    },
  );
  const assets: DiscoveredAsset[] = [];
  for await (const a of importer.run({ endpoint: ENDPOINT, ...config }, SECRETS, { ...ctx, logger, ...overrides })) assets.push(a);
  return { assets, reader, fetched, logs };
}
