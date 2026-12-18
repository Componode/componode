# Quickstart: validating spec 102

1. `pnpm --filter @componode/importer-openshift test` — unit/integration (platform-objects, discovery failure policy, redaction canaries, RBAC coverage with opt-in on).
2. `pnpm --filter @componode/importer-openshift lint && pnpm --filter @componode/importer-openshift typecheck`
3. Docs: `pnpm --filter @componode/backend docs:importers` then the `docs:*:check` and `docs:oracle:check` scripts.
4. E2E: from `playwright/`, `pnpm e2e --grep "openshift platform"` — mock cluster serves OLM, image and build groups; enable `importPlatformObjects` (+ `importDeclaredEdges`), run, then verify: Operator, ImageStream, BuildConfig components appear; a workload shows its Operator and ImageStream on the Relationships tab; with the option off none appear.
5. Failure drills (unit): OLM group 404 → marker, run succeeds; ImageStreams 403 → run fails, nothing retired.

Expected: option-off run output identical to 1.4.0 fixtures.
