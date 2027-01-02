# Centralized CI lane matrices

This directory owns centralized CI fan-out configuration. Workflow jobs must
read these files through the generator scripts in `scripts/ci/` rather than
hard-coding lane counts in multiple places.

- `backend-integration-shards.json` — backend Vitest integration shard count,
  consumed by `scripts/ci/backend-integration-matrix.mjs`.
- `playwright-desktop-shards.json` — Playwright `chromium-desktop` shard count,
  consumed by `scripts/ci/playwright-desktop-matrix.mjs`.

Each generator emits a GitHub Actions matrix object with one-based `index`
values and a shared `count`. Keep counts small enough for the available GitHub
runner pool; changing a count changes CI topology and should be reviewed as a
CI contract change.

## Report-only change evidence

`ci-config` also emits a `change-classification` artifact, and aggregate
`check`/`e2e` emit `change-skipping-evidence-*` artifacts. These artifacts are
measurement evidence for the deferred enforcement decision only; they are not
fan-out configuration and must not be consumed by validation conditions or
matrices. The authoritative artifact and workflow contracts live in
`specs/113-change-based-skipping/contracts/`.
