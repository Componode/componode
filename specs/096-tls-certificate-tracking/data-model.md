# Data Model: TLS certificate tracking

No schema migration. `docs:schema:check` must stay green (no `DB` type changes).

## Config (scope) additions
`managedInstanceDefinitionSchema` (core): `trackTlsCertificate: boolean` — optional; absent = default (true for `https:`, ignored for `http:`). Collection scope: optional `importDeclaredEdges: boolean` (opt-out of the certificate dependency edge).

## CERTIFICATE Component (`components` row)
| Field | Value |
|---|---|
| category / provider / resourceType | `CERTIFICATE` / `WEB_URL` or `API_URL` / `tls:certificate` |
| externalId | `<instanceKey>:tls` (stable) |
| lifecycle | ACTIVE/RETIRED via normal reconciliation |
| details (JSONB) | see below |

### `details` shape
```text
certificate: {
  fingerprintSha256, subject, issuer, sans[], serialNumber,
  notBefore, notAfter, keyType, keyBits, signatureAlgorithm,
  trusted: boolean, authorizationError: string|null,
  issuerChain: [{ subject, fingerprintSha256 }]   // issuers only
} | null                                           // null = TLS removed
endpoint: { instanceKey, url }
observedAt                                        // importer-reported; NOT rewritten when unchanged
changedAt?: ISO, acknowledgedAt?: ISO
previous?: { fingerprintSha256, issuer, notAfter, classification }
```

## Importer-reported observation (asset.details, pre-merge)
`observation: { state: "OBSERVED", certificate } | { state: "TLS_ABSENT" } | { state: "UNAVAILABLE", reason }`

## Audit (`entity_changes`)
- `certificate.changed` — `{classification, before, after}` (fingerprint, issuer, subject, sans, notAfter)
- `certificate.acknowledged` — `{changedAt}`

## Edge
`components` → `component_dependencies`-style junction row type `DEPENDS_ON`, provenance `IMPORTER` (ADR-133); profile Component → each certificate Component.

## Derived: attention item
`CERTIFICATE_CHANGED` = ACTIVE CERTIFICATE Component with `changedAt` set and (`acknowledgedAt` null or `acknowledgedAt < changedAt`).

## State transitions
```text
(absent) --first OBSERVED--> baseline (no changedAt)
baseline --same fp--> unchanged (no write)
baseline --new fp--> changed (changedAt set, attention) --ack--> acknowledged --new fp--> changed
any --UNAVAILABLE--> unchanged
cert --TLS_ABSENT--> changed(TLS_REMOVED, certificate:null)
```
