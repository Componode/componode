# Quickstart: validating spec 098

Prerequisites: pnpm workspace installed; Docker for the Playwright stack.

## Unit level (fast loop)

```bash
pnpm --filter @componode/core test            # resolver hardening + helpers
pnpm --filter @componode/importer-openshift test
pnpm --filter @componode/importer-openshift typecheck
```

Expect: config refine rejects edges-without-SBOM; pod→workload resolution for all five kinds; partial coverage; degradation (pods 403/404, registry failure, scale-to-zero) emits no `bomEntries`/`relationships`; the request-path recorder asserts every request is covered by the documented ClusterRole and none touches `secrets`/`configmaps`; every emitted asset passes `validateDiscoveredAsset`.

## Docs gates

```bash
pnpm --filter @componode/backend docs:importers      # regenerate, then :check
pnpm --filter @componode/backend docs:importers:check
pnpm --filter @componode/backend docs:oracle:check
pnpm --filter @componode/backend docs:sidebar:check
```

## End to end

```bash
cd playwright
pnpm e2e --grep "openshift"                     # inventory/failures (097) + sbom-declared-edges (098)
```

Manual: create an OpenShift config with both switches ON against the mock (`MOCK_OCP_TOKEN`), run it, open workload `web` → Packages tab shows entries evidenced by `openshift:pod-spec:image:`; Relationships tab shows **Added by importer** edges to LIBRARY components. Switch the mock to `pods-forbidden`, re-run: run succeeds, rows and edges unchanged, Cluster `podImageSbom` marker is `FORBIDDEN`.
