# Contract: importer → core certificate asset

Yielded by `web-url` / `api-url` per tracked instance, validated by `validateDiscoveredAsset`:

```text
category: CERTIFICATE, provider: WEB_URL | API_URL
resourceType: "tls:certificate"
externalId: "<instanceKey>:tls", name: "<profile> — <env> certificate"
instances: []
details: { endpoint: {instanceKey, url}, observation: <see data-model> }
```
The profile asset adds `relationships: [{ type: "DEPENDS_ON", targetExternalId: "<instanceKey>:tls" }]` per tracked instance (ADR-133 gate; `declaredEdgesDefault`).

Rules: yield the certificate asset even when `UNAVAILABLE` (so reconciliation keeps it); do not yield for `http://` or `trackTlsCertificate:false`. Importers never write the DB.
