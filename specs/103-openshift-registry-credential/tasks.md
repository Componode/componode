# Tasks: OpenShift Registry Credential for Private-Registry SBOMs

**Input**: `/specs/103-openshift-registry-credential/` (plan, spec, research R1–R6, data-model, quickstart)

**Tests**: Included — test-first (constitution VI). Importer tests exercise `validateDiscoveredAsset`.

**Organization**: US1 = private registry SBOMs, US2 = internal registry (docs + fixture), US3 = safety, US4 = no regression.

## Format: `[ID] [P?] [Story] Description`

Paths: core under `packages/core/`, importer under `packages/importer-openshift/`. **Encoding warning**: `packages/importer-openshift/src/importer.ts` has non-UTF-8 bytes — edit with a byte-safe Python read/replace/write (`errors="surrogateescape"`, preserve CRLF); check `git diff --stat`.

---

## Phase 1: Setup

- [x] T001 Read `packages/core/test/utils/oci-referrers.test.ts` and note the fake-registry helper used; record in `research.md` R7 which helper the new credential tests extend
- [x] T002 Confirm in `packages/frontend/src` that manifest `secrets` and a `string[]` config field render in the integration form without per-importer code (grep `projectInclude`, `manifest.secrets`); record in `research.md` R8, and flag in `plan.md` if frontend work is required

---

## Phase 2: Foundational — core resolver credential

- [x] T003 [P] `packages/core/test/utils/oci-referrers.test.ts` — failing tests: (a) no credential → requests identical to today (no Authorization on token request); (b) listed host + Bearer challenge → token request carries `Authorization: Basic base64(user:secret)`, registry requests carry the issued Bearer token; (c) listed host + Basic challenge → retry carries Basic to that host over https; (d) unlisted host with 401 → credential never sent; (e) realm `http://…` or with userinfo → credential not sent, request fails closed; (f) redirect → not followed, credential not forwarded; (g) host match is exact (case-insensitive, wrong port ≠ listed, bare host ≠ `:5000`); (h) wrong credential → error message `registry authentication failed for {registry}`, status 401/403, message contains neither username nor secret; (i) Docker Hub pre-auth anonymous unless `docker.io` is listed
- [x] T004 `packages/core/src/utils/oci-referrers.ts` — add `RegistryCredential`, `RegistryFetchOptions.credential`, exported `normalizeRegistryHost(host): string | null` and `credentialAppliesTo(credential, registry)`; implement per plan "Design notes" so T003 passes; export from `packages/core/src/index.ts`

**Checkpoint**: core tests green; Docker/Kubernetes importer suites unchanged.

---

## Phase 3: User Story 1 — Private registry SBOMs (P1) 🎯 MVP

- [x] T005 [P] [US1] `packages/importer-openshift/test/config.test.ts` — failing: `registryCredentialHosts` defaults `[]`; accepts `registry.example.com`, `registry.example.com:5000`; rejects scheme, path, userinfo, wildcard, empty string, >20 entries, >253 chars; update the "no registry key" assertions (lines ~91 and ~147) to permit only `registryCredentialHosts` while still forbidding `registryAuth`, `registryToken`, `pullSecret`, `insecureRegistry`, TLS-skip and target fields
- [x] T006 [US1] `packages/importer-openshift/src/config.ts` — add `registryCredentialHosts: z.array(z.string().trim().min(1).max(253).regex(HOST_RE)).max(20).default([]).describe(...)` (regex per data-model.md; description says the credential is only ever sent to these hosts)
- [x] T007 [P] [US1] `packages/importer-openshift/test/importer-registry-credential.test.ts` (new) — failing: with `includePodImageSbom`, secrets `registryUsername`/`registryPassword` and hosts listing the image's registry, `fetchImageBom` is called with a `credential` whose hosts are normalised; unlisted image registry → credential option still carries only the list (resolver decides); no credential → `fetchImageBom` options have no `credential`; `includePodImageSbom` off → no registry call
- [x] T008 [US1] `packages/importer-openshift/src/pod-sbom.ts` — `FetchImageBom` options gain `credential?: RegistryCredential`; `createPodSbomResolver` accepts and forwards it
- [x] T009 [US1] `packages/importer-openshift/src/manifest.ts` — add secrets `registryUsername` ("Registry username", optional) and `registryPassword` ("Registry password or token", optional); version `1.6.0`; `packages/importer-openshift/test/config.test.ts` manifest expectations (version, secrets list) updated first
- [x] T010 [US1] `packages/importer-openshift/src/importer.ts` (byte-safe) — build the credential when `includePodImageSbom` and secrets are present and complete; pass it to `createPodSbomResolver`; set `readonly version = "1.6.0"`; also update the pinned `version: "1.5.0"` in `packages/agent/test/openshift-executor.test.ts`

---

## Phase 4: User Story 3 — Safe by construction (P1)

- [x] T011 [P] [US3] `packages/importer-openshift/test/importer-registry-credential.test.ts` — failing: username only / password only / credential without hosts / hosts without credential → credential not passed, run completes, `podImageSbom` marker `UNAVAILABLE` "registry credential configuration is incomplete"; auth failure result (`FORBIDDEN`, "registry authentication failed for …") → workload omits `bomEntries`, carries `bomInventory` marker, Cluster carries worst marker, run completes
- [x] T012 [US3] `packages/importer-openshift/src/importer.ts` (byte-safe) — misconfiguration marker merged into `podMarker`; never log credential material
- [x] T013 [P] [US3] `packages/importer-openshift/test/platform-redaction.test.ts` or new `test/registry-credential-redaction.test.ts` — canary username/secret scanned across all yielded assets, markers, log lines and `testSecrets` results
- [x] T014 [P] [US3] `packages/importer-openshift/test/test-secrets.test.ts` — failing: exactly one of username/password → `{ ok: false }` with a message naming neither value; both → normal probe; neither → unchanged
- [x] T015 [US3] `packages/importer-openshift/src/importer.ts` (byte-safe) `testSecrets` — implement the pair check from T014 (before any network call)

---

## Phase 5: User Story 4 — No regression (P2)

- [x] T016 [P] [US4] Run and keep unchanged: `packages/importer-docker` and `packages/importer-kubernetes` SBOM suites, `packages/importer-openshift` pod-sbom/declared-edges suites; add one importer test asserting no-credential requests and output equal the pre-change fixture (`test/importer-registry-credential.test.ts`)

---

## Phase 6: User Story 2 + docs + e2e

- [x] T017 [US2] `docs/importers/openshift.md` — new "Optional: private registries" subsection under the pod-image SBOM section: what the credential is, the two secrets and `registryCredentialHosts`, exact-host rule, that the importer's own token and cluster Secrets are never used, step-by-step creation of a dedicated read-only registry ServiceAccount in OpenShift (grant `system:image-puller` on the needed Projects, create a token, use any username and the token as password, list `image-registry.openshift-image-registry.svc:5000`), config/secret tables, common failures (`registry authentication failed`, incomplete configuration); fix the "Registries are reached anonymously" bullet; run `pnpm --filter @componode/backend docs:importers` (the config table is generated)
- [x] T018 [P] [US2] `playwright/mocks/openshift/server.ts` (+ `playwright/mocks/docker-engine/**` registry listener if it serves the attestation) — `registry-credential` scenario: pods' registry requires Basic credentials; `playwright/tests/importers/openshift-registry-credential.spec.ts` — without credential the workload carries a `FORBIDDEN` `bomInventory` marker, with credential + host it has a bill of materials, with an unlisted host the credential is never presented (mock request log), credential never returned by the API; `playwright/coverage-matrix.md`
- [x] T019 `researches/adrs/ADR-138-openshift-importer.md` — append `## Amendment 8 - Registry credential (2026-12-18, spec 103)` (secrets, host list, resolver option, host/realm rules, failure markers, version 1.6.0; amends Amendment 3 items 1, 5, 7); add "Amended by Amendment 8" note on Amendment 3; update `researches/architecture-decisions.md`
- [x] T020 `.changeset/openshift-registry-credential.md` (minor, `@componode/core`, `@componode/importer-openshift`); `docs/roadmap.md` — add `103-openshift-registry-credential` to Shipped, trim Next item 3 to Hub-managed targets; spec Status `Draft` → `Shipped` in the ship commit

---

## Phase 7: Polish

- [x] T021 Run `pnpm lint`, `pnpm --filter @componode/core test`, `pnpm --filter @componode/importer-openshift lint? typecheck test build`, importer-docker/kubernetes tests, agent `test:unit`, root `pnpm build`, and all `docs:*:check` scripts; run `quickstart.md`

---

## Dependencies & Execution Order

Phase 1 → 2 (core) → US1 → US3 → US4 → docs/e2e → polish. `importer.ts` edits (T010, T012, T015) are sequential. MVP = Phases 1–3.

---

## Phase 8: Convergence

- [x] T022 Accept `docker.io` (and `index.docker.io`) as an alias of `registry-1.docker.io` in `credentialAppliesTo` (`packages/core/src/utils/oci-referrers.ts`) with a failing test first in `packages/core/test/utils/oci-referrers.test.ts`, and state the alias in `docs/importers/openshift.md` per spec Edge Cases ("docker.io must be listed explicitly") and FR-007 (partial)
- [x] T023 Record the T001/T002 findings in `research.md` as R7 (resolver test helper `mockRegistry`/`sbomRoutes` in `packages/core/test/utils/oci-referrers.test.ts`) and R8 (frontend renders `string[]` config as `string-list` via `scope-schema.ts` and optional manifest secrets generically; backend `credential-service.ts` is manifest-driven, so no frontend/backend change) per FR-014 and plan T001/T002 (partial)

---

## Phase 9: Review

- [x] T024 [P] MEDIUM code-review: spec - keep the "registry credential configuration is incomplete" message on the Cluster `podImageSbom` marker even when image reads add a worse marker (`packages/importer-openshift/src/importer.ts`, test first in `test/importer-registry-credential.test.ts`) per spec FR-009
- [x] T025 [P] MEDIUM code-review: standards - remove stale "anonymous pull only" wording (`packages/importer-openshift/src/config.ts` comment and `includePodImageSbom` description, `src/pod-sbom.ts` header, `docs/importers/openshift.md` troubleshooting row) and regenerate with `docs:importers` per AGENTS.md one-source-of-truth
- [x] T026 [P] MEDIUM code-review: standards - ADR-138 Amendment 8 states the `docker.io`/`index.docker.io` aliases and the residual risk that a listed registry names its own token realm
- [x] T027 [P] MEDIUM code-review: standards - report "registry authentication failed" only when the failing request/token exchange carried the credential, not from a sticky per-client flag (`packages/core/src/utils/oci-referrers.ts`, test first); rename `basic`/`presented` to `basicAuthHeader`/`credentialSent`
- [x] T028 [P] LOW code-review: spec - `registryCredentialHosts` accepts bracketed IPv6 literals and rejects ports above 65535 (`config.ts`, test first in `test/config.test.ts`) per spec Edge Cases (IP literals only if listed)
- [x] T029 [P] LOW code-review: spec - FR-002 pairing is enforced by Test and degrades at run time; record that in `spec.md` FR-002 (manifest secrets cannot express co-requirement)
- [x] T030 [P] LOW code-review: standards - simplify the options ternary in `pod-sbom.ts`, drop the dead `dg` import and the stale test title "still has no registry-credential..." in `test/importer-registry-credential.test.ts` / `test/config.test.ts`
