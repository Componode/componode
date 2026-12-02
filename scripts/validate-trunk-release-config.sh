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
  has .github/workflows/ci.yml 'release/\*\*' || fail "ci.yml missing release/** trigger" || pass "ci.yml covers release/**"
fi
for f in codeql.yml scorecard.yml; do
  if [ -f ".github/workflows/$f" ]; then
    has ".github/workflows/$f" 'develop' && fail "$f still references develop" || pass "$f does not reference develop"
    has ".github/workflows/$f" 'release/\*\*' || fail "$f missing release/** coverage" || pass "$f covers release/**"
  fi
done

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
  has .github/workflows/release-publish.yml 'LINE_PREFIX' || fail "release-publish.yml missing patch-line-scoped tag comparison"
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
