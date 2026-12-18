import {
  SPDX_EDGE_SUBJECT,
  type BomCapabilityMarker,
  type DiscoveredBomEntry,
  type ImageBomResult,
  type RegistryCredential,
  type SpdxEdge,
} from "@componode/core";
import { prefetchOrdered } from "./discovery.js";
import type { WorkloadImages } from "./pod-images.js";

// Pod-image SBOM assembly (spec 098, research R6/R8). Ported from the
// importer-kubernetes `collectPodImageBoms` semantics — importers must not
// import each other (ADR-065). Registry traffic goes through the injected
// `fetchImageBom` (core's hardened OCI-referrers resolver): anonymous pull unless
// the spec 103 registry credential applies, bounded, no redirects. Credentials
// are never read from the cluster.

/** Distinct image digests fetched per run; the rest degrade with a marker. */
export const MAX_DISTINCT_IMAGES = 500;
export const IMAGE_CONCURRENCY = 4;

export type FetchImageBom = (
  digestRef: string,
  options: { signal: AbortSignal; credential?: RegistryCredential },
) => Promise<ImageBomResult>;

/** Per-workload result — same shape as the Kubernetes importer's `PodImageBom`. */
export interface PodImageBom {
  entries?: DiscoveredBomEntry[];
  /** Union of resolved images' dependency graphs; present ⇔ `entries` present.
   *  Source-side `SPDX_EDGE_SUBJECT` stays (the carrier substitutes its own
   *  externalId); target-side is resolved to `docker-image:{digestRef}`. */
  edges?: SpdxEdge[];
  marker: BomCapabilityMarker;
}

const RANK = { OK: 0, UNAVAILABLE: 1, FORBIDDEN: 2, ERROR: 3 } as const;

export function worstMarker(a: BomCapabilityMarker, b: BomCapabilityMarker): BomCapabilityMarker {
  return RANK[b.status] > RANK[a.status] ? b : a;
}

function restamp(entries: DiscoveredBomEntry[], detail: string): DiscoveredBomEntry[] {
  return entries.map((e) => ({
    ...e,
    evidenceDetail: detail,
    ...(e.children ? { children: restamp(e.children, detail) } : {}),
  }));
}

const BUDGET_MARKER: BomCapabilityMarker = {
  status: "UNAVAILABLE",
  message: "image budget exhausted for this run",
};

export interface PodSbomResolver {
  /** Resolves one Project's images. The digest cache and image budget are run-wide. */
  resolve(images: WorkloadImages): Promise<Map<string, PodImageBom>>;
}

export function createPodSbomResolver(opts: {
  fetchImageBom: FetchImageBom;
  signal: AbortSignal;
  /** Spec 103 - optional registry credential, presented only to its listed hosts. */
  credential?: RegistryCredential;
}): PodSbomResolver {
  const cache = new Map<string, ImageBomResult>();
  let distinct = 0;

  async function fetchOne(digestRef: string): Promise<void> {
    if (cache.has(digestRef)) return;
    if (distinct >= MAX_DISTINCT_IMAGES) {
      cache.set(digestRef, { marker: BUDGET_MARKER });
      return;
    }
    distinct += 1;
    // Reserve the slot before the await so concurrent callers see it.
    cache.set(digestRef, { marker: { status: "ERROR", message: "pending" } });
    try {
      cache.set(digestRef, await opts.fetchImageBom(digestRef, {
          signal: opts.signal,
          ...(opts.credential ? { credential: opts.credential } : {}),
        }));
    } catch {
      // Whatever the error text holds (URLs, hosts, tokens), it is not reported.
      cache.set(digestRef, { marker: { status: "ERROR", message: "registry request failed" } });
    }
  }

  return {
    async resolve(images) {
      const unseen: string[] = [];
      const queued = new Set<string>();
      for (const perImage of images.values()) {
        for (const digestRef of perImage.values()) {
          if (digestRef && !cache.has(digestRef) && !queued.has(digestRef)) {
            queued.add(digestRef);
            unseen.push(digestRef);
          }
        }
      }
      // Budget decisions are made in first-seen order before any fetch starts.
      const toFetch = unseen.slice(0, Math.max(0, MAX_DISTINCT_IMAGES - distinct));
      for (const over of unseen.slice(toFetch.length)) cache.set(over, { marker: BUDGET_MARKER });
      for await (const _ of prefetchOrdered(toFetch, fetchOne, IMAGE_CONCURRENCY)) void _;

      const out = new Map<string, PodImageBom>();
      for (const [workload, perImage] of images) {
        const entries: DiscoveredBomEntry[] = [];
        const edges = new Map<string, SpdxEdge>();
        let marker: BomCapabilityMarker = { status: "OK" };
        let resolved = 0;
        for (const [image, digestRef] of perImage) {
          if (!digestRef) {
            marker = worstMarker(marker, {
              status: "UNAVAILABLE",
              message: "a pod image has no resolvable digest",
            });
            continue;
          }
          const result = cache.get(digestRef);
          if (!result?.entries) {
            marker = worstMarker(marker, result?.marker ?? { status: "ERROR", message: "image SBOM unavailable" });
            continue;
          }
          resolved += 1;
          entries.push(...restamp(result.entries, `openshift:pod-spec:image:${image}`));
          for (const edge of result.edges ?? []) {
            const to = edge.to === SPDX_EDGE_SUBJECT ? `docker-image:${digestRef}` : edge.to;
            const key = `${edge.from} ${to}`;
            if (!edges.has(key)) edges.set(key, { from: edge.from, to });
          }
        }
        // OK whenever ≥1 image resolved; otherwise the worst reason none did.
        const finalMarker: BomCapabilityMarker = resolved > 0 ? { status: "OK" } : marker;
        out.set(
          workload,
          resolved > 0 && entries.length > 0
            ? { entries, edges: [...edges.values()], marker: finalMarker }
            : { marker: finalMarker.status === "OK" ? { status: "UNAVAILABLE", message: "no SBOM entries" } : finalMarker },
        );
      }
      return out;
    },
  };
}
