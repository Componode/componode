// ADR-137 — TLS certificate tracking in the Web/API importers.

export const CERTIFICATE_RESOURCE_TYPE = "tls:certificate";

export const CERTIFICATE_CHANGE_CLASSIFICATIONS = [
  "RENEWED",
  "ISSUER_CHANGED",
  "IDENTITY_CHANGED",
  "TLS_REMOVED",
  // Spec 100 / ADR-137 Amendment — a provider-declared certificate (OpenShift
  // Route) that is no longer declared. Distinct from TLS_REMOVED, which means
  // the endpoint stopped serving TLS.
  "CERTIFICATE_NOT_DECLARED",
] as const;

/** One-line, human-readable description per classification (FR-013). */
export const CERTIFICATE_CHANGE_LABELS: Record<
  (typeof CERTIFICATE_CHANGE_CLASSIFICATIONS)[number],
  string
> = {
  RENEWED: "Renewed",
  ISSUER_CHANGED: "Issuer changed",
  IDENTITY_CHANGED: "Identity changed",
  TLS_REMOVED: "TLS removed",
  CERTIFICATE_NOT_DECLARED: "Certificate no longer declared",
};

export const CERTIFICATE_CATEGORY = "CERTIFICATE";

export type CertificateChangeClassification =
  (typeof CERTIFICATE_CHANGE_CLASSIFICATIONS)[number];
