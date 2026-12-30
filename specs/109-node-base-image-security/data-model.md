# Data Model: Node.js Base-Image Vulnerability Remediation & Security Reporting

**Date**: 2026-12-30 | **Spec**: [spec.md](./spec.md)

No application data model — this change touches configuration and policy
surfaces only. The "entities" are the configuration artifacts themselves,
recorded here for review precision.

## Configuration entities

### Pinned base image reference

`FROM image:tag@sha256:<digest>` — the unit of remediation.

| Instance | File | Line | Before | After |
|---|---|---|---|---|
| production app image | `Dockerfile` | 5 | `node:26.13.1-alpine@sha256:6bd9ab43…` | `node:26.15.1-alpine@sha256:5f34ae84…` |
| production agent image | `Dockerfile.agent` | 15 | same | same |
| test mocks image | `playwright/Dockerfile.mocks` | 5 | `node:24.22.2-alpine@sha256:a34ab6d7…` | `node:24.24.0-alpine@sha256:deb5d667…` |
| test runner image | `playwright/Dockerfile.runner` | 5 | `mcr.microsoft.com/playwright:v1.64.1-noble@sha256:2f05f8a7…` | **unchanged** — lockstep with `@playwright/test` 1.64.1; deferral documented in PR body |

Invariants: digest is always the multi-arch index digest of the exact tag
(spec-082 pattern); the two production files always move together (they
share the runtime); the mocks image stays on the 24.x line (`.nvmrc` line),
the production images on 26.x — the deliberate divergence is untouched.

### Dependabot update configuration

`.github/dependabot.yml` — the detection layer.

| Attribute | Before | After |
|---|---|---|
| docker entries | one (`directory: "/"`) | two (`/`, `/playwright`) |
| docker schedule | weekly (Monday) | **daily** |
| docker labels | `dependencies` | `dependencies`, `base-image` |
| stale comment | claims images track "node:24.x.y" | truthful per-entry description |
| ignore rules | none | `mcr.microsoft.com/playwright` on the `/playwright` entry, with coupling comment |

### Repository label

`base-image` — created outside the tree via `gh label create`; color and
description chosen at creation time (house GitHub defaults for the color
family of `dependencies`). Referenced exactly by the docker entries.

### Policy paragraph

AGENTS.md § Dependency & supply chain, extending the existing dependabot
bullet cluster with:

1. the platform limitation (Advisory Database does not index container
   image contents → security alerts can never fire for base images; the
   version-update PR is the only signal);
2. the rule (docker base-image update PRs are security-relevant by default;
   triage and merge promptly, never defer as routine hygiene; check the
   runtime's security-release notes for the delta when in doubt).

## State transitions

None — no runtime state. The operational state change is entirely in GitHub:
after merge, dependabot's next docker run scans `/playwright` for the first
time and future base-image PRs arrive daily with the `base-image` label.
