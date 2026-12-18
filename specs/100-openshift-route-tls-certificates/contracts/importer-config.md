# Contract: importer-openshift scope

New optional field, additive, default off:

| Field | Type | Default | Description |
|---|---|---|---|
| `trackRouteCertificates` | boolean | `false` | Record the public certificate each Route declares as a Certificate Component, detect changes, and show them in Needs attention. Reads only the Route resource already listed; needs no extra permission and never reads private keys or Secrets. |

The scope schema stays `.strict()`; existing scopes parse unchanged. Manifest `version` → `1.3.0`.

No API endpoint changes: the existing certificate acknowledge endpoint (`POST /components/{id}/certificate/acknowledge`) and attention kind `CERTIFICATE_CHANGED` are reused. The `classification` values documented in the OpenAPI/guide gain `CERTIFICATE_NOT_DECLARED`.

`importDeclaredEdges` validity changes from "requires `includePodImageSbom`" to "requires `includePodImageSbom` or `trackRouteCertificates`" (spec 100 FR-013).
