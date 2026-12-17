import {
  CERTIFICATE_RESOURCE_TYPE,
  DeclaredCertificateError,
  slugify,
  summarizeDeclaredCertificate,
  type CertificateObservation,
  type DiscoveredAsset,
  type DiscoveredAssetRelationship,
} from "@componode/core";
import type { K8sObject } from "./discovery.js";
import { buildExternalId } from "./identity.js";

// Spec 100 / ADR-137 Amendment / ADR-138 Amendment 5 — Route TLS certificates.
//
// The evidence is the PUBLIC certificate a Route declares for itself in
// `spec.tls.certificate`, in the Route resource the importer already lists.
// Nothing else is read: not `spec.tls.key` (a private key sits in the same
// object), not `caCertificate` / `destinationCACertificate`, no Secret or
// ConfigMap, and no connection is ever made to the Route's host. Trust is
// therefore not assessed.

export type RouteCertificateState = "DECLARED" | "NOT_DECLARED" | "UNREADABLE";

export interface RouteCertificateResult {
  asset: DiscoveredAsset;
  state: RouteCertificateState;
}

const certificateExternalId = (routeExternalId: string) => `${routeExternalId}:tls`;

function routeEndpointUrl(host: unknown): string | null {
  if (typeof host !== "string" || host === "") return null;
  const url = `https://${host.slice(0, 253)}`;
  try {
    new URL(url);
    return url;
  } catch {
    return null;
  }
}

/**
 * Builds the report-only CERTIFICATE asset for one Route. Identity is the
 * Route (`<routeExternalId>:tls`), so a replacement updates the same
 * Component. The only input read from the Route's TLS block is the
 * `certificate` string.
 */
export function routeCertificateAsset(input: {
  identity: string;
  project: string;
  route: K8sObject;
}): RouteCertificateResult {
  const { identity, project, route } = input;
  const name = route.metadata?.name ?? "";
  const routeExternalId = buildExternalId(identity, { kind: "Route", name, project });

  // Only this one field leaves the Route's TLS block.
  const declared = (route.spec?.tls as { certificate?: unknown } | undefined)?.certificate;
  const text = typeof declared === "string" ? declared.trim() : "";

  let observation: CertificateObservation;
  let state: RouteCertificateState;
  if (text === "") {
    observation = { state: "NOT_DECLARED" };
    state = "NOT_DECLARED";
  } else {
    try {
      observation = { state: "OBSERVED", certificate: summarizeDeclaredCertificate(text) };
      state = "DECLARED";
    } catch (err) {
      // Fixed reason codes only — never the parser's text or the input.
      const reason = err instanceof DeclaredCertificateError ? err.code : "CERT_UNREADABLE";
      observation = { state: "UNAVAILABLE", reason };
      state = "UNREADABLE";
    }
  }

  const asset: DiscoveredAsset = {
    category: "CERTIFICATE",
    provider: "OPENSHIFT",
    resourceType: CERTIFICATE_RESOURCE_TYPE,
    name: `${project}/${name} certificate`.slice(0, 255),
    externalId: certificateExternalId(routeExternalId),
    slug: slugify([project, "route-certificate", name].join("-"), 100),
    instances: [],
    reportOnly: true,
    details: {
      endpoint: { instanceKey: routeExternalId, url: routeEndpointUrl(route.spec?.host) },
      observation,
    },
  };
  return { asset, state };
}

/**
 * The Route's declared `DEPENDS_ON` edge to its certificate. Present (possibly
 * empty) whenever the Route's certificate evidence was inspected.
 *
 * An unreadable certificate keeps declaring the edge on purpose: the backend's
 * edge pass is run-wide, so omitting `relationships` for one Route would not
 * preserve its edge while other Routes declare theirs. The target resolves only
 * when the Certificate Component already exists (the report-only asset is then
 * yielded and kept); otherwise the backend drops the unresolved target.
 */
export function routeCertificateRelationships(
  state: RouteCertificateState,
  targetExternalId: string,
): DiscoveredAssetRelationship[] {
  if (state === "NOT_DECLARED") return [];
  return [{ type: "DEPENDS_ON", targetExternalId }];
}
