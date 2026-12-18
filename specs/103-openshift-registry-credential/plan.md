# Implementation Plan: OpenShift Registry Credential for Private-Registry SBOMs

**Branch**: `103-openshift-registry-credential` | **Date**: 2026-12-18 | **Spec**: [spec.md](spec.md)

## Summary

Add an optional, explicit registry credential to the OpenShift pod-image SBOM path: two integration secrets (`registryUsername`, `registryPassword`) plus a config list `registryCredentialHosts`. The shared core OCI resolver gains an additive `credential` option; it presents the credential only to listed registry hosts (Basic auth on a Bearer token exchange with the https realm the listed host named, or Basic directly to the listed host over https). Anonymous behaviour, other importers and the cluster ClusterRole are unchanged. Ratified as ADR-138 Amendment 8.

## Technical Context

**Language/Version**: TypeScript (Node 22), pnpm workspaces
**Primary Dependencies**: existing only (`@componode/core`, Zod). No new dependency.
**Storage**: none new; secrets live in the existing `credentials` table (ADR-107).
**Testing**: vitest in `core` (resolver with a local fake registry) and `importer-openshift` (config, wiring, markers, redaction canaries, test-secrets); Playwright (mock registry scenario).
**Target Platform**: Hub and Import Agent (shared code)
**Project Type**: monorepo package change + docs/ADRs
**Constraints**: credential never sent to unlisted hosts, http, userinfo realms or redirects; never logged/stored/returned; option-off and no-credential output unchanged; Docker/Kubernetes importers unchanged.
**Scale/Scope**: ≤20 hosts, ≤500 distinct images per run (unchanged).

## Constitution Check

| Principle | Result |
|---|---|
| I Single-organization | pass |
| II Importer-first | pass — importer holds no DB access; secrets arrive via the run contract |
| III Two-level taxonomy | pass — no categories |
| IV Environment-as-Instance | pass — untouched |
| V Factual vs. meaning | pass — only attestations already published are read |
| VI Test-first | pass — failing tests precede each change |
| VII Observability | pass — markers/logs carry host-free status classes; no credential material |

Re-check after design: unchanged.

## Project Structure

```text
specs/103-openshift-registry-credential/  plan.md research.md data-model.md quickstart.md checklists/ tasks.md
packages/core/
├── src/utils/oci-referrers.ts        # RegistryCredential + RegistryFetchOptions.credential; host match; Basic on realm/registry
├── src/index.ts                      # export RegistryCredential, matchesCredentialHost
└── test/utils/oci-referrers.test.ts  # credential scenarios on a local fake registry
packages/importer-openshift/
├── src/config.ts      # registryCredentialHosts
├── src/manifest.ts    # secrets registryUsername/registryPassword; version 1.5.0 -> 1.6.0
├── src/pod-sbom.ts    # FetchImageBom options carry credential; resolver passes it
├── src/importer.ts    # build credential from secrets+config; misconfiguration marker; testSecrets pair check (byte-safe edit)
└── test/              # config, importer-registry-credential (new), redaction, test-secrets
playwright/mocks/openshift/server.ts (+ docker-engine registry listener if needed), tests/importers/openshift-registry-credential.spec.ts, coverage-matrix.md
docs/importers/openshift.md (+ generated), docs/roadmap.md
researches/adrs/ADR-138* (Amendment 8), researches/architecture-decisions.md
.changeset/openshift-registry-credential.md
```

No `contracts/`: no endpoint change; the integration form is manifest-driven.

## Design notes

- **Host matching**: both the listed hosts and the image's registry are normalised with `new URL("https://"+h).host` (lowercase, default 443 dropped); exact comparison.
- **Resolver**: `makeRegistryClient(registry, options)` computes `authorized = hostListed(registry)`. Bearer: token request to the https realm gets `Authorization: Basic …` only when `authorized`. Basic challenge (`WWW-Authenticate: Basic`): when `authorized`, retry once with Basic on that registry host. Docker Hub pre-auth stays anonymous unless `docker.io`/`registry-1.docker.io` is listed. Token reuse stays per registry host.
- **Failure**: if a credential was presented and the final status is 401/403, the error message is `registry authentication failed for {registry}` (no URL, no credential); the existing mapper yields `FORBIDDEN`.
- **Misconfiguration** (username xor password; credential without hosts; hosts without credential): credential not used; `podMarker` = `UNAVAILABLE` "registry credential configuration is incomplete".
- **testSecrets**: also rejects exactly one of username/password (no network call for it).
- **Where secrets enter**: `importer.run(config, secrets, …)` → `createPodSbomResolver({ credential })` → `fetchImageBom(ref, { signal, credential })`.

## ADR fidelity (AGENTS.md)

ADR-138 Amendment 8 amends Amendment 3 item 1 (no registry-credential field) and item 5 (anonymous only), and item 7 (resolver gains a credential option). Back-pointers: ADR-138 Amendment 3 ("Amended by Amendment 8"), `researches/architecture-decisions.md` amends list; ADR-107 pointer (new integration-secret keys under an existing credential model) only if it enumerates importer secrets.

## Post-design Constitution re-check

Pass.
