---
"@componode/core": minor
"@componode/importer-openshift": minor
"@componode/backend": patch
"@componode/frontend": patch
---

OpenShift Route TLS certificate tracking (spec
`100-openshift-route-tls-certificates`, ADR-137 Amendment 1, ADR-138
Amendment 5):

- New opt-in `trackRouteCertificates` (default off): each Route that declares
  its own certificate becomes a Certificate Component with the same stored
  fields, change detection, Needs-attention item and acknowledge flow as Web/API
  certificate tracking. The certificate is read only from the public
  certificate declared in the Route resource already listed — no private key,
  no Secret, no connection to the Route's host, and **no new permission**.
  Routes using the router's default certificate or passthrough have none to
  track and are shown as such; trust is recorded as "not assessed".
- A Route that stops declaring a certificate is classified
  `CERTIFICATE_NOT_DECLARED` ("Certificate no longer declared"), distinct from
  "TLS removed", and the Component is kept.
- An unreadable certificate never fails a run or changes a prior record; a
  `routeCertificates` capability marker reports it.
- `importDeclaredEdges` is now allowed with `trackRouteCertificates` alone; the
  Route's dependency on its certificate uses it.
- Core: `summarizeDeclaredCertificate`, nullable certificate `trusted`,
  `NOT_DECLARED` observation, and report-only `CERTIFICATE` assets
  (`DiscoveredAsset.reportOnly`). Backend and agent runs skip report-only
  certificate assets that have nothing to record. The certificate panel renders
  "Trust not assessed".
