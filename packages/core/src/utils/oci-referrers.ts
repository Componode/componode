import type { DiscoveredBomEntry } from "../contracts/discovered-asset.js";
import { parseCycloneDxDocument } from "./cyclonedx.js";
import {
  parseSpdxDocument,
  type BomParseResult,
  type SpdxEdge,
} from "./spdx.js";

// OCI Referrers SBOM resolution (spec 073 / ADR-131). Shared by
// importer-docker (image attestations) and importer-kubernetes (pod image
// attestations) — importer packages may only depend on core (ADR-065), so
// the registry client lives here. Pure fetch — the node-only Syft
// subprocess fallback stays inside importer-docker.

export interface BomCapabilityMarker {
  status: "OK" | "FORBIDDEN" | "ERROR" | "UNAVAILABLE";
  message?: string;
}

export interface ImageBomResult {
  entries?: DiscoveredBomEntry[];
  /** ADR-133 / spec 078 — the document's dependency graph, projected to
   *  version-free purl identities with the SUBJECT sentinel intact for
   *  the carrier to substitute. Present iff `entries` is present. */
  edges?: SpdxEdge[];
  marker: BomCapabilityMarker;
}

export interface ParsedImageRef {
  registry: string;
  repository: string;
  digest: string;
}

const DOCKER_HUB_API = "registry-1.docker.io";
const DOCKER_HUB_AUTH_REALM = "https://auth.docker.io/token";
const DOCKER_HUB_AUTH_SERVICE = "registry.docker.io";

/**
 * Parses `repo@sha256:digest` (RepoDigests/pod-image digest form) into
 * registry coordinates. Docker Hub is the default registry; bare
 * single-segment repos get `library/`.
 */
export function parseRepoDigest(ref: string): ParsedImageRef | null {
  const at = ref.lastIndexOf("@");
  if (at <= 0) return null;
  const digest = ref.slice(at + 1);
  if (!/^sha[0-9a-f]+:[0-9a-f]+$/i.test(digest)) return null;
  const repoPath = ref.slice(0, at);
  const first = repoPath.split("/")[0] ?? "";
  const hasRegistry =
    first.includes(".") || first.includes(":") || first === "localhost";
  const registry = hasRegistry ? first : DOCKER_HUB_API;
  const repository = hasRegistry ? repoPath.slice(first.length + 1) : repoPath;
  if (!repository) return null;
  return {
    registry,
    repository:
      hasRegistry || repository.includes("/")
        ? repository
        : `library/${repository}`,
    digest,
  };
}

export interface RegistryClient {
  getJson(url: string, accept?: string): Promise<unknown>;
}

// Spec 098 / FR-013 — the registry host and the token realm both come from
// image references and registry responses that a workload author controls,
// so every request is bounded (time, size), never follows a redirect, and
// only ever sends the bearer token to the registry host that issued the
// challenge.
export const REGISTRY_TIMEOUT_MS = 15_000;
export const REGISTRY_MAX_BYTES = 8 * 1024 * 1024;

/**
 * Spec 103 / ADR-138 Amendment 8 — an explicit, user-supplied registry
 * credential. It is presented only to a registry whose host is listed in
 * `hosts` (exact match), and for Bearer challenges only to the https token
 * realm that listed registry named. It is never logged or returned.
 */
export interface RegistryCredential {
  username: string;
  secret: string;
  hosts: readonly string[];
}

export interface RegistryFetchOptions {
  /** Run-level abort signal; combined with the per-request timeout. */
  signal?: AbortSignal;
  /** Optional credential for the listed registry hosts; anonymous otherwise. */
  credential?: RegistryCredential;
}

/**
 * `host` or `host:port` → the canonical `URL.host` form (lowercase, default
 * port dropped), or null when it carries a scheme, userinfo, path, query,
 * fragment or wildcard.
 */
export function normalizeRegistryHost(host: string): string | null {
  if (typeof host !== "string" || host === "" || /[/?#@*\\\s]/.test(host)) return null;
  try {
    const url = new URL(`https://${host}`);
    return url.host === "" ? null : url.host;
  } catch {
    return null;
  }
}

// Docker Hub is addressed as `registry-1.docker.io` by the resolver; the
// names people write for it are accepted as aliases of that one host.
function canonicalRegistryHost(host: string): string | null {
  const normalized = normalizeRegistryHost(host);
  if (normalized === "docker.io" || normalized === "index.docker.io") return DOCKER_HUB_API;
  return normalized;
}

/** True when `registry` (as parsed from an image reference) is one of the credential's listed hosts. */
export function credentialAppliesTo(
  credential: RegistryCredential | undefined,
  registry: string,
): boolean {
  if (!credential) return false;
  const target = canonicalRegistryHost(registry);
  if (!target) return false;
  return credential.hosts.some((h) => canonicalRegistryHost(h) === target);
}

type StatusError = Error & { status?: number };

function statusError(message: string, status?: number): StatusError {
  const err = new Error(message) as StatusError;
  if (status !== undefined) err.status = status;
  return err;
}

/** `fetch` with a per-request timeout, the caller's signal, and no redirects. */
async function boundedFetch(
  url: string,
  init: RequestInit,
  options: RegistryFetchOptions | undefined,
): Promise<Response> {
  const caller = options?.signal;
  if (caller?.aborted) throw statusError("registry request aborted");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REGISTRY_TIMEOUT_MS);
  const onCallerAbort = () => controller.abort();
  caller?.addEventListener("abort", onCallerAbort, { once: true });
  try {
    const resp = await fetch(url, {
      ...init,
      redirect: "manual",
      signal: controller.signal,
    });
    if (resp.status >= 300 && resp.status < 400) {
      void resp.body?.cancel().catch(() => undefined);
      throw statusError(`registry request was redirected (${resp.status})`, resp.status);
    }
    return resp;
  } finally {
    clearTimeout(timer);
    caller?.removeEventListener("abort", onCallerAbort);
  }
}

/** Reads a JSON body, refusing anything larger than `REGISTRY_MAX_BYTES`. */
async function readJsonBounded(resp: Response, options?: RegistryFetchOptions): Promise<unknown> {
  const declared = Number(resp.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > REGISTRY_MAX_BYTES) {
    void resp.body?.cancel().catch(() => undefined);
    throw statusError("registry response exceeds the size limit");
  }
  if (!resp.body) return JSON.parse(await resp.text());
  const reader = resp.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  // The request timeout and the caller's abort must also bound the body read:
  // a registry may send headers and then drip bytes.
  let interrupted = false;
  const interrupt = () => {
    interrupted = true;
    void reader.cancel().catch(() => undefined);
  };
  const timer = setTimeout(interrupt, REGISTRY_TIMEOUT_MS);
  const caller = options?.signal;
  if (caller?.aborted) interrupt();
  caller?.addEventListener("abort", interrupt, { once: true });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > REGISTRY_MAX_BYTES) {
        void reader.cancel().catch(() => undefined);
        throw statusError("registry response exceeds the size limit");
      }
      chunks.push(value);
    }
  } finally {
    clearTimeout(timer);
    caller?.removeEventListener("abort", interrupt);
  }
  if (interrupted) throw statusError("registry response timed out or was aborted");
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

/** A token realm must be a plain https URL — no userinfo, no other scheme. */
function isSafeRealm(realm: string): boolean {
  try {
    const url = new URL(realm);
    return url.protocol === "https:" && url.username === "" && url.password === "";
  } catch {
    return false;
  }
}

// Minimal registry GET with the Docker v2 Bearer dance: a 401 carrying
// `WWW-Authenticate: Bearer realm=…,service=…,scope=…` is answered by a token
// fetch and one retry — anonymous unless the registry host is listed on the
// optional credential (spec 103), in which case the token request carries
// Basic credentials; a `Basic` challenge from a listed host is answered with
// Basic over https. A failed auth surfaces as a degraded marker.
export function makeRegistryClient(
  registry: string,
  options?: RegistryFetchOptions,
): RegistryClient {
  let token: string | null = null;
  let basicDirect = false;
  // True when the request in flight (or the token it carries) used the credential.
  let credentialSent = false;
  let tokenFromCredential = false;
  const credential = options?.credential;
  const basicAuthHeader = credentialAppliesTo(credential, registry) && credential
    ? `Basic ${Buffer.from(`${credential.username}:${credential.secret}`).toString("base64")}`
    : null;
  let registryHost: string | null = null;
  try {
    registryHost = new URL(`https://${registry}`).host;
  } catch {
    registryHost = null;
  }

  const request = async (url: string, accept?: string): Promise<Response> => {
    const headers: Record<string, string> = {};
    if (accept) headers.Accept = accept;
    // The token is only ever sent to the registry host it was issued for.
    const sameHost = registryHost !== null && new URL(url).host === registryHost;
    if (token && sameHost) {
      headers.Authorization = `Bearer ${token}`;
      if (tokenFromCredential) credentialSent = true;
    } else if (basicDirect && basicAuthHeader && sameHost) {
      headers.Authorization = basicAuthHeader;
      credentialSent = true;
    }
    return boundedFetch(url, { headers }, options);
  };

  const authenticate = async (challenge: string): Promise<boolean> => {
    if (basicAuthHeader && /^\s*Basic\b/i.test(challenge)) {
      basicDirect = true;
      return true;
    }
    const m =
      /Bearer\s+realm="([^"]+)"(?:\s*,\s*service="([^"]*)")?(?:\s*,\s*scope="([^"]*)")?/i.exec(
        challenge,
      );
    if (!m?.[1] || !isSafeRealm(m[1])) return false;
    const params = new URLSearchParams();
    if (m[2]) params.set("service", m[2]);
    if (m[3]) params.set("scope", m[3]);
    const tokenHeaders: Record<string, string> = {};
    if (basicAuthHeader) {
      tokenHeaders.Authorization = basicAuthHeader;
      credentialSent = true;
    }
    const resp = await boundedFetch(`${m[1]}?${params}`, { headers: tokenHeaders }, options);
    if (!resp.ok) return false;
    const body = (await readJsonBounded(resp, options)) as {
      token?: string;
      access_token?: string;
    };
    token = body.token ?? body.access_token ?? null;
    tokenFromCredential = basicAuthHeader !== null && token !== null;
    return token !== null;
  };

  // Docker Hub hardcodes its own auth realm/service rather than relying on
  // the challenge round-trip.
  const hubPreAuth = async () => {
    if (registry !== DOCKER_HUB_API || token) return;
    await authenticate(
      `Bearer realm="${DOCKER_HUB_AUTH_REALM}",service="${DOCKER_HUB_AUTH_SERVICE}"`,
    );
  };

  return {
    async getJson(url, accept) {
      credentialSent = false;
      await hubPreAuth();
      let resp = await request(url, accept);
      if (resp.status === 401) {
        const challenge = resp.headers.get("www-authenticate") ?? "";
        if (await authenticate(challenge)) {
          resp = await request(url, accept);
        }
      }
      if (!resp.ok) {
        if (credentialSent && (resp.status === 401 || resp.status === 403)) {
          throw statusError(`registry authentication failed for ${registry}`, resp.status);
        }
        throw statusError(`registry GET ${url} → ${resp.status}`, resp.status);
      }
      return readJsonBounded(resp, options);
    },
  };
}

const SBOM_ARTIFACT_TYPES = [
  "application/vnd.cyclonedx+json",
  "application/vnd.spdx+json",
  "application/vnd.in-toto+json",
  "application/vnd.dev.sigstore.bundle+json",
];

function detectSbomDoc(
  doc: Record<string, unknown>,
): Record<string, unknown> | null {
  // in-toto attestation wrapper — the SBOM lives in `predicate`.
  const predicate = doc.predicate as Record<string, unknown> | undefined;
  const target = doc.bomFormat || doc.spdxVersion ? doc : predicate;
  if (!target) return null;
  if (target.bomFormat === "CycloneDX" || target.spdxVersion) return target;
  return null;
}

function parseDoc(doc: Record<string, unknown>): BomParseResult {
  if (doc.bomFormat === "CycloneDX") {
    return parseCycloneDxDocument(
      doc as Parameters<typeof parseCycloneDxDocument>[0],
    );
  }
  if (doc.spdxVersion) {
    return parseSpdxDocument(doc as Parameters<typeof parseSpdxDocument>[0]);
  }
  return { entries: [], skipped: 0, edges: [] };
}

/** Stamps evidence on a parsed entry tree — IMAGE_LAYER + caller's detail. */
export function stampImageLayerEvidence(
  entries: DiscoveredBomEntry[],
  evidenceDetail: string,
): void {
  for (const e of entries) {
    e.evidenceSource = "IMAGE_LAYER";
    e.evidenceDetail = evidenceDetail;
    if (e.children) stampImageLayerEvidence(e.children, evidenceDetail);
  }
}

/**
 * Queries `{registry}/v2/{repo}/referrers/{digest}` and downloads the first
 * parseable CycloneDX/SPDX attestation. Returns null when the index has no
 * SBOM; throws with `.status` on HTTP failures (the caller maps markers).
 */
export async function fetchReferrersBom(
  ref: ParsedImageRef,
  options?: RegistryFetchOptions,
): Promise<{ entries: DiscoveredBomEntry[]; edges: SpdxEdge[] } | null> {
  const client = makeRegistryClient(ref.registry, options);
  const base = `https://${ref.registry}/v2/${ref.repository}`;
  const index = (await client.getJson(
    `${base}/referrers/${ref.digest}`,
    "application/vnd.oci.image.index.v1+json",
  )) as { manifests?: { digest?: string; artifactType?: string }[] };

  for (const m of index.manifests ?? []) {
    if (!m.digest) continue;
    if (
      m.artifactType &&
      !SBOM_ARTIFACT_TYPES.some(
        (t) => m.artifactType!.includes(t.split("/")[1]!.split("+")[0]!),
      )
    ) {
      continue;
    }
    const manifest = (await client.getJson(
      `${base}/manifests/${m.digest}`,
      "application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json",
    )) as { layers?: { digest?: string }[] };
    for (const layer of manifest.layers ?? []) {
      if (!layer.digest) continue;
      const blob = (await client.getJson(
        `${base}/blobs/${layer.digest}`,
      )) as Record<string, unknown>;
      const doc = detectSbomDoc(blob);
      if (doc) {
        const parsed = parseDoc(doc);
        // Spec 078 — `edges` rides with `entries`: both are absent
        // together so field presence keeps its authority meaning.
        if (parsed.entries.length) {
          return { entries: parsed.entries, edges: parsed.edges };
        }
      }
    }
  }
  return null;
}

/**
 * Resolves the SBOM for one image digest ref (`repo@sha256:…`). Returns
 * `entries` undefined when no attestation exists — the caller omits
 * `bomEntries` and records the marker (FR-004/FR-018).
 */
export async function fetchImageBom(
  repoDigest: string,
  options?: RegistryFetchOptions,
): Promise<ImageBomResult> {
  const ref = parseRepoDigest(repoDigest);
  if (!ref) {
    return {
      marker: {
        status: "UNAVAILABLE",
        message: "image has no resolvable registry digest",
      },
    };
  }
  const evidenceDetail = `referrers:${ref.repository}@${ref.digest}`;
  try {
    const bom = await fetchReferrersBom(ref, options);
    if (bom) {
      stampImageLayerEvidence(bom.entries, evidenceDetail);
      return { entries: bom.entries, edges: bom.edges, marker: { status: "OK" } };
    }
    return {
      marker: {
        status: "UNAVAILABLE",
        message: "no SBOM attestation in registry referrers",
      },
    };
  } catch (err) {
    const status = (err as { status?: number }).status;
    return {
      marker: {
        status:
          status === 401 || status === 403
            ? "FORBIDDEN"
            : status === 404
              ? "UNAVAILABLE"
              : "ERROR",
        message: err instanceof Error ? err.message : String(err),
      },
    };
  }
}
