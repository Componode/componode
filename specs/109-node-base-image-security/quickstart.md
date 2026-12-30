# Quickstart: Verifying the Base-Image Remediation & Detection Hardening

**Spec**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md)

## 1. Static verification — pins

```bash
# Expect: node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 (x2)
grep '^FROM' Dockerfile Dockerfile.agent

# Expect: node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
grep '^FROM' playwright/Dockerfile.mocks
```

No reference to `26.13.1` or `24.22.2` may remain anywhere in the repo:

```bash
grep -rn '26\.13\.1\|24\.22\.2' --exclude-dir=.git --exclude-dir=specs .
# expect: no output (specs/ may mention them historically)
```

## 2. Runtime verification — the digest carries the patched Node

```bash
docker run --rm node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 node --version
# expect: v26.15.1

docker run --rm node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f node --version
# expect: v24.24.0
```

This is US1 acceptance scenario 2: the digest resolves, and the bundled
runtime is genuinely the patched version — the tag is not cosmetic.

## 3. Detection-layer verification — dependabot.yml

```bash
cat .github/dependabot.yml
```

Expect:

- two docker entries — `directory: "/"` and `directory: "/playwright"`;
- both docker entries at `interval: "daily"` with
  `labels: ["dependencies", "base-image"]`;
- an `ignore` entry for `mcr.microsoft.com/playwright` on the
  `/playwright` entry with a lockstep-coupling comment;
- no comment claiming the images track node 24.

```bash
gh label list --search base-image
# expect: the base-image label exists
```

## 4. Policy verification — AGENTS.md

The § Dependency & supply chain section contains the new rule: docker
base-image update PRs are security-relevant by default (platform
limitation explained), triage and merge promptly.

## 5. Repository gate

No `packages/**` changes → minimal path:

```bash
pnpm build
pnpm --filter @componode/backend docs:api:check
pnpm --filter @componode/backend docs:importers:check
pnpm --filter @componode/backend docs:schema:check
pnpm --filter @componode/backend docs:sidebar:check
pnpm --filter @componode/backend docs:oracle:check
```

## 6. GitHub-side closure

- Dependabot PR #378 closed as superseded with a pointer comment.
- Post-merge watch items: dependabot's next run validates the updated
  config (check the dependency-graph/dependabot UI for config errors);
  the next node patch release should produce a `base-image`-labeled PR
  covering all four Dockerfiles' directories.
