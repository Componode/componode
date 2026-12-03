# Data Model: CI Speed Docker Build Cache

**Feature**: `087-docker-build-cache`
**Date**: 2026-12-03

This feature does not change application persistence. Its "entities" are the
repository-automation objects whose invariants must hold.

## Entities

### Image build definition

Represents one locally built workload image.

| Field | Rule |
| --- | --- |
| `target` | Compose service/bake target name, such as `app` or `mock-github` |
| `context` | Build context declared in `playwright/compose.test.yml` |
| `dockerfile` | Dockerfile path declared in the compose build section |
| `image` | Explicit local image name in the `componode-pw/` namespace |
| `cacheScope` | Unique `componode-pw-<target>` GitHub Actions cache scope |

Validation rules:

- Every bake target has exactly one explicit local image name.
- Every bake target has a distinct cache scope.
- External-image services (`postgres`, `caddy`, `dex`) are not bake targets.
- No target is pushed to a registry in this slice.

### Monorepo image layering contract

Represents the ordering inside root `Dockerfile` and `Dockerfile.agent`.

| State | Meaning |
| --- | --- |
| Manifest inputs present | Root/workspace/package manifests and lockfile copied into workspace-relative paths |
| Dependencies installed | `pnpm install --frozen-lockfile` executes after manifest inputs and before source |
| Source present | Full source copy occurs after dependency installation |
| Application built | `pnpm build` executes after full source is present |
| Runtime preserved | Existing user, command, environment, port, volume, and health behavior remain |

Validation rules:

- Every package manifest discovered under `packages/*/package.json` appears in
  both Dockerfiles before the install instruction.
- `COPY . .` does not occur before the install instruction.
- Adding a workspace package without updating both Dockerfiles is a validation
  failure.

### Build cache entry

Represents externally stored BuildKit cache data.

| Field | Rule |
| --- | --- |
| `backend` | `gha` only |
| `scope` | Image-specific `componode-pw-<target>` |
| `import` | Configured for every target |
| `export` | Configured for every target with `mode=max` |
| `exportFailure` | Non-blocking (`ignore-error=true`) but visible in build output |

Validation rules:

- Cache data is image-construction input only.
- Cache absence still produces a complete cold build.
- Cached layers never represent test outcomes, database state, seed data,
  runtime secrets, or validation results.

### Prebuilt image handoff

Represents the transition from Bake output to the Playwright orchestrator.

States:

1. `UNVERIFIED` — `PW_PREBUILT_IMAGES=1` is set but local images have not been
   checked.
2. `VERIFIED` — every expected `componode-pw/` image from Compose config exists
   in the runner-local Docker store.
3. `LOCAL_BUILD` — the environment flag is absent and the orchestrator performs
   the historical `docker compose build --quiet` path.
4. `FAILED` — an expected image is missing or image inspection errors.

Transitions:

- CI Bake success → `UNVERIFIED`.
- `UNVERIFIED` + all images inspect successfully → `VERIFIED`; Compose build is
  skipped.
- absent flag → `LOCAL_BUILD`; Compose build runs as before.
- `UNVERIFIED` + any missing image → `FAILED`; the suite does not start.

### Image-build timing artifact

Uses the existing schema-version-1 CI timing shape.

| Field | Rule |
| --- | --- |
| `workflow` | Normally `CI` in GitHub Actions |
| `run_id` / `run_attempt` | GitHub run identifiers |
| `event_name` / `ref` / `sha` | GitHub event context |
| `job` | `e2e` |
| `lane` | Exactly `e2e-image-build` |
| `outcome` | Job status at write time |
| `started_at` / `ended_at` | UTC ISO timestamps |
| `duration_ms` / `duration_seconds` | Non-negative elapsed wall time |

Validation rules:

- Timing is report/review evidence only.
- Missing artifact files fail artifact upload because evidence is required,
  not because a latency budget was exceeded.
- No workflow logic compares duration against a hard budget.

## Relationships

- One Compose file declares many image build definitions.
- One image build definition owns one cache scope.
- One CI `e2e` job produces one `e2e-image-build` timing artifact per run.
- Bake output feeds the prebuilt image handoff on the same runner only.
- The stable `e2e` gate depends on complete suite execution, not on cache hit
  rate or image-build duration.
