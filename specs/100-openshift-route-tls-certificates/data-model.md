# Data Model: OpenShift Route TLS Certificate Tracking

No schema migration. Certificate Components keep using `components.details` (ADR-137).

## CertificateSummary (core, additive)

| Field | Change |
|---|---|
| `trusted` | `boolean` → `boolean \| null` (`null` = not assessed) |
| `authorizationError` | gains the fixed value `"NOT_ASSESSED"` when `trusted` is `null` |
| all other fields | unchanged (subject, issuer, sans, serialNumber, notBefore, notAfter, keyType, keyBits, signatureAlgorithm, fingerprintSha256, issuerChain) |

## CertificateObservation (core, additive)

`{ state: "OBSERVED"; certificate } | { state: "TLS_ABSENT" } | { state: "NOT_DECLARED" } | { state: "UNAVAILABLE"; reason }`

`NOT_DECLARED` is produced only by providers whose evidence is a declaration (OpenShift Routes). Reason codes for `UNAVAILABLE` from this importer: `CERT_UNREADABLE`, `CERT_TOO_LARGE`.

## Classification

`CERTIFICATE_CHANGE_CLASSIFICATIONS` gains `CERTIFICATE_NOT_DECLARED` (label "Certificate no longer declared"). `CertificateDetails.previous.classification` accepts it. `tlsAbsent` is reused as "no certificate currently observed/declared".

## Certificate asset (OpenShift)

- `category: CERTIFICATE`, `provider: OPENSHIFT`, `resourceType: tls:certificate`
- `externalId: <Route externalId>:tls`, `name: "<project/route> certificate"`
- `details.endpoint: { instanceKey: <Route externalId>, url: <route url> }`, `details.observation`
- `reportOnly: true` (new optional `DiscoveredAsset` flag; ignored for non-CERTIFICATE assets)
- The Route asset gains `relationships: [{ type: "DEPENDS_ON", targetExternalId: <cert externalId> }]` only while declared.

## Capability marker

`details.capabilities.routeCertificates` on the Cluster and per Route: `{ status: OK | UNAVAILABLE | ERROR, message? }` with fixed, content-free messages.
