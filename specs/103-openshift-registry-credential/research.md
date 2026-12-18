# Research: OpenShift Registry Credential

## R1 Credential shape
**Decision**: two optional secrets `registryUsername`, `registryPassword` + config `registryCredentialHosts: string[]`.
**Rationale**: matches how OCI registries authenticate (Basic to a token service / registry); the OpenShift internal registry accepts any username with a ServiceAccount token as password. Secrets are write-only via the credentials table (ADR-107); the host list is non-secret config the user can audit.
**Alternatives**: a single `dockerconfigjson` secret (parsing/size, multiple hosts hidden in a secret); per-host map (v1 over-scope); reuse the importer's own SA token (explicitly rejected by ADR-138 A3).

## R2 Where a credential may be sent
Registry hosts and token realms come from image refs and responses a workload author controls. **Decision**: credential only to (a) a listed registry host over https, and (b) the https token realm (no userinfo) named in a challenge from a listed host. Exact host match, no wildcards. Redirects still refused. Docker Hub's hard-coded realm is only credentialed when Hub is listed.
**Alternatives**: credential to any realm (SSRF/exfiltration path); allowlist realm hosts separately (extra config; the listed registry already vouches for its realm).

## R3 Shared resolver
**Decision**: additive optional `credential` on `RegistryFetchOptions`; no change without it. Docker/Kubernetes importers pass none.
**Alternatives**: importer-local resolver (duplicates hardened code; ADR-065 forbids importer→importer imports).

## R4 Failure and markers
Auth failures degrade (enrichment, ADR-138 A3 item 4): never fail the run; message `registry authentication failed for {registry}`; credential/username never in text. Misconfiguration is a marker, not a run failure.

## R5 Encoding hazard
`importer.ts` contains non-UTF-8 bytes; edit byte-safely (surrogateescape, preserve CRLF) as in spec 102.

## R6 Existing assertions
`test/config.test.ts` asserts the config has no registry-ish key; update it to allow exactly `registryCredentialHosts`, and keep forbidding TLS-skip, registryAuth/registryToken/pullSecret fields.

## R7 Test helper
The resolver tests use `mockRegistry`/`sbomRoutes` over a spied `fetch`; the credential tests add a `fakeRegistry` helper in the same file that records each request's `Authorization` header.

## R8 Integration form
`packages/frontend/src/ux/components/importers/scope-schema.ts` renders a `string[]` config property as a string list and optional manifest secrets generically; `credential-service.ts` is manifest-driven. No frontend or backend change is needed (FR-014).
