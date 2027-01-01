#!/usr/bin/env bash
# Static validation for the trunk-based release model (spec 085).
set -euo pipefail

failures=0
fail() { echo "FAIL: $1"; failures=$((failures + 1)); }
pass() { echo "PASS: $1"; }
has() { grep -qE "$2" "$1" 2>/dev/null; }

for f in release.yml release-publish.yml ci.yml codeql.yml scorecard.yml docs.yml; do
  [ -f ".github/workflows/$f" ] && pass "workflow $f exists" || fail "workflow $f missing"
done
for f in promote.yml backmerge.yml tag.yml publish.yml; do
  [ ! -f ".github/workflows/$f" ] && pass "legacy workflow $f absent" || fail "legacy workflow $f still exists"
done

if [ -f .github/workflows/ci.yml ]; then
  has .github/workflows/ci.yml 'main-guard' && fail "ci.yml still contains main-guard" || pass "ci.yml has no main-guard"
  has .github/workflows/ci.yml 'develop' && fail "ci.yml still references develop" || pass "ci.yml does not reference develop"
  has .github/workflows/ci.yml 'release/[*][*]' || fail "ci.yml missing release/** trigger" || pass "ci.yml covers release/**"
fi
for f in codeql.yml scorecard.yml; do
  if [ -f ".github/workflows/$f" ]; then
    has ".github/workflows/$f" 'develop' && fail "$f still references develop" || pass "$f does not reference develop"
  fi
done
if [ -f .github/workflows/codeql.yml ]; then
  has .github/workflows/codeql.yml 'release/[*][*]' || fail "codeql.yml missing release/** coverage" || pass "codeql.yml covers release/**"
fi
if [ -f .github/workflows/scorecard.yml ]; then
  has .github/workflows/scorecard.yml 'release/[*][*]' && fail "scorecard.yml still runs on unsupported release/** pushes" || pass "scorecard.yml does not run on unsupported release/** pushes"
  has .github/workflows/scorecard.yml "startsWith(github.ref_name, 'release/')" && fail "scorecard.yml job condition still includes release branches" || pass "scorecard.yml job condition excludes release branches"
fi

if grep -q 'target-branch: "develop"' .github/dependabot.yml 2>/dev/null; then
  fail "dependabot still targets develop"
else
  pass "dependabot does not target develop"
fi
if grep -q '"baseBranch": "main"' .changeset/config.json 2>/dev/null; then
  pass "changesets baseBranch is main"
else
  fail "changesets baseBranch is not main"
fi

if [ -f .github/workflows/release.yml ]; then
  has .github/workflows/release.yml 'RELEASE_PREP_APP_ID' || fail "release.yml missing prep app id"
  has .github/workflows/release.yml 'RELEASE_PREP_APP_PRIVATE_KEY' || fail "release.yml missing prep app secret name"
  has .github/workflows/release.yml 'sleep ' && fail "release.yml contains polling sleep" || pass "release.yml has no polling sleep"
  has .github/workflows/release.yml 'promotion' && fail "release.yml still mentions promotion" || pass "release.yml has no promotion flow"
  has .github/workflows/release.yml 'persist-credentials: false' || fail "release.yml must not persist the default GITHUB_TOKEN git credential before pushing with the release-prep app token" || pass "release.yml disables persisted checkout credentials for app-token push"
fi
if [ -f .github/workflows/release-publish.yml ]; then
  has .github/workflows/release-publish.yml 'environment:' || fail "release-publish.yml missing environment"
  has .github/workflows/release-publish.yml 'production' || fail "release-publish.yml missing production environment"
  has .github/workflows/release-publish.yml 'RELEASE_APP_ID' || fail "release-publish.yml missing release app id"
  has .github/workflows/release-publish.yml 'RELEASE_APP_PRIVATE_KEY' || fail "release-publish.yml missing release app secret name"
  has .github/workflows/release-publish.yml 'attest-build-provenance' || fail "release-publish.yml missing provenance attestation"
else
  fail "release-publish.yml missing"
fi

if grep -R 'RELEASE_TOKEN' .github/workflows 2>/dev/null; then
  fail "workflows still reference RELEASE_TOKEN"
else
  pass "workflows do not reference RELEASE_TOKEN"
fi


if [ -f .github/workflows/docs.yml ]; then
  has .github/workflows/docs.yml 'refs/tags/v' || fail "docs.yml does not resolve production docs from v* tags"
  has .github/workflows/docs.yml 'ref: develop' && fail "docs.yml still checks out develop" || pass "docs.yml does not check out develop"
  has .github/workflows/docs.yml 'skip_deploy' || fail "docs.yml missing same-SHA pre-release deployment safeguard"
  has .github/workflows/docs.yml 'needs\.build\.outputs\.skip_deploy' || fail "docs deploy job does not honor the pre-release deployment safeguard"
fi
if [ -f .github/workflows/release-publish.yml ]; then
  has .github/workflows/release-publish.yml 'detect-release\.mjs' || fail "release-publish.yml does not delegate release detection"
  has scripts/ci/detect-release.mjs 'patchLine' || fail "release detection missing patch-line-scoped tag comparison"
  has .github/workflows/release-publish.yml 'verify-release-evidence' || fail "release-publish.yml missing exact-SHA evidence verification job"
  has .github/workflows/release-publish.yml 'wait-for-release-evidence\.mjs' || fail "release-publish.yml does not run exact-SHA evidence helper"
  has .github/workflows/release-publish.yml 'ubuntu-24\.04-arm' || fail "release-publish.yml missing native arm64 runner"
  has .github/workflows/release-publish.yml 'push-by-digest=true' || fail "release-publish.yml does not push candidate images by digest"
  has .github/workflows/release-publish.yml 'imagetools create' || fail "release-publish.yml does not compose final image from digests"
  has .github/workflows/release-publish.yml 'image-amd64\.tar\.gz' || fail "release-publish.yml does not label the image tarball as amd64"
  has .github/workflows/release-publish.yml 'setup-qemu' && fail "release-publish.yml still uses QEMU emulation" || pass "release-publish.yml does not use QEMU emulation"
  if grep -qE '^[[:space:]]+run:.*pnpm (install|build)' .github/workflows/release-publish.yml; then
    fail "release-publish.yml still contains unused host pnpm install/build work"
  else
    pass "release-publish.yml has no unused host pnpm install/build work"
  fi
  manifest_line=$(grep -n 'imagetools create' .github/workflows/release-publish.yml | head -1 | cut -d: -f1)
  smoke_line=$(grep -n 'smoke-test\.sh' .github/workflows/release-publish.yml | head -1 | cut -d: -f1)
  tag_line=$(grep -n 'Verify version and create protected tag' .github/workflows/release-publish.yml | head -1 | cut -d: -f1)
  if [ -n "$manifest_line" ] && [ -n "$smoke_line" ] && [ -n "$tag_line" ] && [ "$manifest_line" -lt "$smoke_line" ] && [ "$smoke_line" -lt "$tag_line" ]; then
    pass "release-publish.yml orders manifest creation, exact-image smoke test, then protected tag creation"
  else
    fail "release-publish.yml does not prove manifest → smoke → protected-tag ordering"
  fi
  has .github/workflows/release-publish.yml 'id-token: write' || fail "release-publish.yml missing id-token permission"
  has .github/workflows/release-publish.yml 'attestations: write' || fail "release-publish.yml missing attestations permission"
fi
if [ -f scripts/trunk-branch-settings.sh ]; then
  has scripts/trunk-branch-settings.sh 'allow_auto_merge=false' || fail "trunk settings script does not disable auto-merge"
  has scripts/trunk-branch-settings.sh 'allowed_merge_methods.*squash' || fail "trunk settings script does not enforce squash-only merges"
  has scripts/trunk-branch-settings.sh 'target": "tag"' || fail "trunk settings script missing tag ruleset"
  has scripts/trunk-branch-settings.sh 'github-pages main branch' || fail "trunk settings script missing github-pages main deployment policy"
  has scripts/trunk-branch-settings.sh "github-pages 'v\*' tag" || fail "trunk settings script missing github-pages tag deployment policy"
fi

for doc in AGENTS.md README.md docs/branching-and-releasing.md docs/release.md docs/contributing.md; do
  if [ -f "$doc" ] && grep -qiE 'PRs? (are|is)? ?(opened )?against `?develop|target(s|ing)? `?develop|base `?develop' "$doc"; then
    fail "$doc still instructs targeting develop"
  fi
done
[ -f scripts/trunk-branch-settings.sh ] && pass "trunk settings script exists" || fail "scripts/trunk-branch-settings.sh missing"

if [ "$failures" -gt 0 ]; then
  echo "trunk release validation failed: $failures problem(s)"
  exit 1
fi
echo "trunk release validation passed"
