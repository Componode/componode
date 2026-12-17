---
"@componode/core": minor
"@componode/backend": minor
"@componode/frontend": minor
"@componode/importer-web-url": minor
"@componode/importer-api-url": minor
---

TLS certificate tracking in the Web URL and API URL importers (spec
`096-tls-certificate-tracking`, ADR-137):

- Each `https://` instance gets one `CERTIFICATE` Component (identity is the
  endpoint, so renewals update it in place) that the endpoint Component
  depends on. Untrusted certificates are still captured, with the trust
  result recorded. New per-instance `trackTlsCertificate` opt-out and
  collection-level `importDeclaredEdges` opt-out; existing configs need no
  edit.
- Every run compares the leaf fingerprint: unchanged leaves the record
  untouched; a change updates it, writes a classified history entry
  (`RENEWED`, `ISSUER_CHANGED`, `IDENTITY_CHANGED`, `TLS_REMOVED`) and adds a
  **Certificate changed** item to Needs attention until acknowledged
  (`POST /components/{id}/certificate/acknowledge`).
- New manifest field `declaredEdgesDefault` (ADR-133 gate default-on).

The importer manifests keep their current `version` — the bump is deferred and
will be consolidated with other Web/API importer changes.
