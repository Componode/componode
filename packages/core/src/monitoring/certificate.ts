import {
  CERTIFICATE_RESOURCE_TYPE,
  type CertificateChangeClassification,
} from "../constants/certificate.js";
import type { Environment } from "../constants/environments.js";
import type { DiscoveredAsset } from "../contracts/discovered-asset.js";

/**
 * TLS certificate model shared by the importer-side fetch helper and the
 * backend change detector (ADR-137). Leaf certificate in full; only the
 * issuers' subject + fingerprint for the rest of the chain.
 */
export interface CertificateSummary {
  fingerprintSha256: string;
  subject: string;
  issuer: string;
  sans: string[];
  serialNumber: string;
  notBefore: string;
  notAfter: string;
  keyType: string;
  keyBits: number | null;
  signatureAlgorithm: string;
  /** `null` = trust was not assessed (provider-declared certificate, no connection). */
  trusted: boolean | null;
  /** `"NOT_ASSESSED"` when `trusted` is `null`. */
  authorizationError: string | null;
  issuerChain: { subject: string; fingerprintSha256: string }[];
}

/** What an importer reports about one tracked endpoint on one run. */
export type CertificateObservation =
  | { state: "OBSERVED"; certificate: CertificateSummary }
  | { state: "TLS_ABSENT" }
  /** Spec 100: the provider's resource no longer declares a certificate. */
  | { state: "NOT_DECLARED" }
  | { state: "UNAVAILABLE"; reason: string };

function sameSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].map((s) => s.toLowerCase()).sort();
  const sb = [...b].map((s) => s.toLowerCase()).sort();
  return sa.every((v, i) => v === sb[i]);
}

/**
 * Classifies a fingerprint change. Precedence: TLS_REMOVED >
 * IDENTITY_CHANGED (subject or SAN set differs) > ISSUER_CHANGED > RENEWED.
 * `next === null` means the endpoint no longer serves TLS.
 */
export function classifyCertificateChange(
  previous: CertificateSummary,
  next: CertificateSummary | null,
): CertificateChangeClassification {
  if (next === null) return "TLS_REMOVED";
  if (previous.subject !== next.subject || !sameSet(previous.sans, next.sans)) {
    return "IDENTITY_CHANGED";
  }
  if (previous.issuer !== next.issuer) return "ISSUER_CHANGED";
  return "RENEWED";
}

/** Shape of `components.details` on a Certificate Component (data-model.md). */
export interface CertificateDetails {
  endpoint: { instanceKey: string; url: string };
  /** Last known leaf certificate; null until one has been observed. */
  certificate: CertificateSummary | null;
  /** True while the endpoint is observed serving no TLS (TLS_REMOVED). */
  tlsAbsent: boolean;
  /** Importer-reported time of the last write; NOT rewritten when unchanged. */
  observedAt: string;
  changedAt?: string;
  acknowledgedAt?: string;
  previous?: {
    fingerprintSha256: string;
    issuer: string;
    notAfter: string;
    classification: CertificateChangeClassification;
  };
}

export type CertificateLite = Pick<
  CertificateSummary,
  "fingerprintSha256" | "subject" | "issuer" | "sans" | "notAfter"
>;

export interface CertificateChange {
  classification: CertificateChangeClassification;
  before: CertificateLite | null;
  after: CertificateLite | null;
}

export interface CertificatePlan {
  /** `skip` = leave the Component row completely untouched. */
  action: "skip" | "write";
  details: CertificateDetails;
  /** Non-null only for a real change after a baseline (drives audit + attention). */
  change: CertificateChange | null;
}

const lite = (c: CertificateSummary): CertificateLite => ({
  fingerprintSha256: c.fingerprintSha256,
  subject: c.subject,
  issuer: c.issuer,
  sans: c.sans,
  notAfter: c.notAfter,
});

/**
 * Decides what the core upsert does with a reported observation against the
 * stored Certificate Component details (ADR-137 items 4-5):
 * unchanged fingerprint or transient failure → `skip` (no write at all);
 * first sighting → silent baseline; otherwise a classified change.
 */
export function planCertificateUpdate(
  stored: CertificateDetails | null,
  endpoint: { instanceKey: string; url: string },
  observation: CertificateObservation,
  nowIso: string,
): CertificatePlan {
  const fresh = (
    certificate: CertificateSummary | null,
    tlsAbsent: boolean,
  ): CertificateDetails => ({ endpoint, certificate, tlsAbsent, observedAt: nowIso });

  if (observation.state === "UNAVAILABLE") {
    if (stored) return { action: "skip", details: stored, change: null };
    return { action: "write", details: fresh(null, false), change: null };
  }

  // No baseline yet (first sighting, or only failures so far): record silently.
  // A "not declared" report never creates a baseline — there is nothing to track.
  if (observation.state === "NOT_DECLARED" && (!stored || stored.certificate === null)) {
    return { action: "skip", details: stored ?? fresh(null, false), change: null };
  }
  if (!stored || stored.certificate === null) {
    if (observation.state === "OBSERVED") {
      return { action: "write", details: fresh(observation.certificate, false), change: null };
    }
    if (stored?.tlsAbsent) return { action: "skip", details: stored, change: null };
    return { action: "write", details: fresh(null, true), change: null };
  }

  const last = stored.certificate;
  if (observation.state === "NOT_DECLARED") {
    if (stored.tlsAbsent) return { action: "skip", details: stored, change: null };
    return {
      action: "write",
      change: { classification: "CERTIFICATE_NOT_DECLARED", before: lite(last), after: null },
      details: {
        ...stored,
        endpoint,
        tlsAbsent: true,
        observedAt: nowIso,
        changedAt: nowIso,
        previous: {
          fingerprintSha256: last.fingerprintSha256,
          issuer: last.issuer,
          notAfter: last.notAfter,
          classification: "CERTIFICATE_NOT_DECLARED",
        },
      },
    };
  }
  if (observation.state === "TLS_ABSENT") {
    if (stored.tlsAbsent) return { action: "skip", details: stored, change: null };
    return {
      action: "write",
      change: { classification: "TLS_REMOVED", before: lite(last), after: null },
      details: {
        ...stored,
        endpoint,
        tlsAbsent: true,
        observedAt: nowIso,
        changedAt: nowIso,
        previous: {
          fingerprintSha256: last.fingerprintSha256,
          issuer: last.issuer,
          notAfter: last.notAfter,
          classification: "TLS_REMOVED",
        },
      },
    };
  }

  const next = observation.certificate;
  if (!stored.tlsAbsent && next.fingerprintSha256 === last.fingerprintSha256) {
    return { action: "skip", details: stored, change: null };
  }
  const classification = classifyCertificateChange(last, next);
  return {
    action: "write",
    change: { classification, before: lite(last), after: lite(next) },
    details: {
      ...stored,
      endpoint,
      certificate: next,
      tlsAbsent: false,
      observedAt: nowIso,
      changedAt: nowIso,
      previous: {
        fingerprintSha256: last.fingerprintSha256,
        issuer: last.issuer,
        notAfter: last.notAfter,
        classification,
      },
    },
  };
}

/**
 * Extracts the importer-reported endpoint + observation from a certificate
 * asset's `details`. Malformed input degrades to an UNAVAILABLE observation
 * (record untouched) rather than failing the run.
 */
export function readCertificateAssetDetails(details: unknown): {
  endpoint: { instanceKey: string; url: string };
  observation: CertificateObservation;
} {
  const d = (details ?? {}) as {
    endpoint?: { instanceKey?: unknown; url?: unknown };
    observation?: { state?: unknown; certificate?: unknown; reason?: unknown };
  };
  const endpoint = {
    instanceKey: typeof d.endpoint?.instanceKey === "string" ? d.endpoint.instanceKey : "",
    url: typeof d.endpoint?.url === "string" ? d.endpoint.url : "",
  };
  const o = d.observation;
  if (o?.state === "OBSERVED" && o.certificate && typeof o.certificate === "object") {
    const c = o.certificate as Partial<CertificateSummary>;
    if (typeof c.fingerprintSha256 === "string" && c.fingerprintSha256.length > 0) {
      return { endpoint, observation: { state: "OBSERVED", certificate: c as CertificateSummary } };
    }
  }
  if (o?.state === "TLS_ABSENT") return { endpoint, observation: { state: "TLS_ABSENT" } };
  if (o?.state === "NOT_DECLARED") return { endpoint, observation: { state: "NOT_DECLARED" } };
  return {
    endpoint,
    observation: {
      state: "UNAVAILABLE",
      reason: typeof o?.reason === "string" ? o.reason : "MALFORMED",
    },
  };
}

/** Stable externalId for the Certificate Component of one instance. */
export function certificateExternalId(instanceKey: string): string {
  return `${instanceKey}:tls`;
}

/**
 * Builds the `CERTIFICATE` asset an importer yields for one tracked
 * endpoint instance (ADR-137). Identity is the endpoint (`<instanceKey>:tls`),
 * never the certificate, so renewals update the same Component in place.
 * The asset carries no instances; the observation rides in `details` and is
 * merged against the stored record by the core upsert.
 */
export function buildCertificateAsset(input: {
  provider: "WEB_URL" | "API_URL";
  profileName: string;
  environment: Environment;
  instanceKey: string;
  url: string;
  observation: CertificateObservation;
}): DiscoveredAsset {
  return {
    category: "CERTIFICATE",
    provider: input.provider,
    resourceType: CERTIFICATE_RESOURCE_TYPE,
    name: `${input.profileName} — ${input.environment} certificate`.slice(0, 255),
    externalId: certificateExternalId(input.instanceKey),
    instances: [],
    details: {
      endpoint: { instanceKey: input.instanceKey, url: input.url },
      observation: input.observation,
    },
  };
}

/** Whether an instance's certificate is tracked (ADR-137: default on for https). */
export function isCertificateTracked(instance: {
  url: string;
  trackTlsCertificate?: boolean | undefined;
}): boolean {
  if (instance.trackTlsCertificate === false) return false;
  return instance.url.toLowerCase().startsWith("https://");
}

/** ADR-137: a change needs attention while `changedAt` is newer than `acknowledgedAt`. */
export function isCertificateChangePending(d: {
  changedAt?: string | null;
  acknowledgedAt?: string | null;
}): boolean {
  if (!d.changedAt) return false;
  return !d.acknowledgedAt || d.acknowledgedAt < d.changedAt;
}
