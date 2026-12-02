#!/usr/bin/env bash
# Owner-run, idempotent repository settings for the trunk-based release model.
# Requires: gh authenticated as a repository admin and RELEASE_APP_ID set to the
# numeric GitHub App ID of componode-release. This script never handles private
# keys or tokens beyond the caller's existing gh authentication.
set -euo pipefail

REPO="${1:-Componode/componode}"
RELEASE_APP_ID="${RELEASE_APP_ID:-}"
if [ -z "$RELEASE_APP_ID" ]; then
  echo "ERROR: set RELEASE_APP_ID to the numeric app ID of componode-release" >&2
  exit 1
fi

tmpdir=$(mktemp -d)
trap 'rm -rf "$tmpdir"' EXIT

echo "Applying repository merge settings for ${REPO}..."
gh api -X PATCH "repos/${REPO}" \
  -f default_branch=main \
  -F allow_squash_merge=true \
  -F allow_merge_commit=false \
  -F allow_rebase_merge=false \
  -F allow_auto_merge=false >/dev/null


upsert_ruleset() {
  local name="$1" file="$2"
  local id
  id=$(gh api "repos/${REPO}/rulesets?per_page=100" --jq ".[] | select(.name == \"${name}\") | .id" | head -n 1 || true)
  if [ -n "$id" ]; then
    gh api -X PUT "repos/${REPO}/rulesets/${id}" --input "$file" >/dev/null
    echo "updated ruleset: ${name} (${id})"
  else
    gh api -X POST "repos/${REPO}/rulesets" --input "$file" >/dev/null
    echo "created ruleset: ${name}"
  fi
}

ensure_environment_deployment_policy() {
  local environment="$1" policy_name="$2" policy_type="$3"
  local existing
  existing=$(gh api "repos/${REPO}/environments/${environment}/deployment-branch-policies" \
    --jq ".branch_policies[] | select(.name == \"${policy_name}\" and .type == \"${policy_type}\") | .id" 2>/dev/null | head -n 1 || true)
  if [ -n "$existing" ]; then
    echo "deployment policy exists: ${environment} ${policy_type}:${policy_name}"
    return 0
  fi
  gh api -X POST "repos/${REPO}/environments/${environment}/deployment-branch-policies" \
    -f name="$policy_name" -f type="$policy_type" >/dev/null
  echo "created deployment policy: ${environment} ${policy_type}:${policy_name}"
}

branch_rules_json() {
  local include="$1" file="$2"
  cat > "$file" <<EOF_JSON
{
  "name": "__NAME__",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [],
  "conditions": {
    "ref_name": {
      "include": ["${include}"],
      "exclude": []
    }
  },
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    {
      "type": "pull_request",
      "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": false,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": false,
        "allowed_merge_methods": ["squash"]
      }
    },
    {
      "type": "required_status_checks",
      "parameters": {
        "strict_required_status_checks_policy": true,
        "required_status_checks": [
          { "context": "check" },
          { "context": "e2e" },
          { "context": "dependency-review" },
          { "context": "Analyze (javascript-typescript)" },
          { "context": "Analyze (actions)" }
        ]
      }
    }
  ]
}
EOF_JSON
}

delete_legacy_ruleset() {
  local legacy_name="$1"
  local id
  id=$(gh api "repos/${REPO}/rulesets?per_page=100" --jq ".[] | select(.name == \"${legacy_name}\") | .id" | head -n 1 || true)
  if [ -n "$id" ]; then
    gh api -X DELETE "repos/${REPO}/rulesets/${id}" >/dev/null
    echo "deleted obsolete ruleset: ${legacy_name} (${id})"
  fi
}

# Replace, rather than layer over, rulesets from the retired two-branch model.
# They are disabled in the pre-migration repository, so deleting them creates
# no additional protection gap before the trunk rulesets are upserted below.
delete_legacy_ruleset 'Main'
delete_legacy_ruleset 'develop protection'
delete_legacy_ruleset 'main protection'

branch_rules_json 'refs/heads/main' "$tmpdir/main.json"
sed -i 's/__NAME__/main trunk protection/' "$tmpdir/main.json"
upsert_ruleset 'main trunk protection' "$tmpdir/main.json"

branch_rules_json 'refs/heads/release/*' "$tmpdir/release.json"
sed -i 's/__NAME__/release patch-line protection/' "$tmpdir/release.json"
upsert_ruleset 'release patch-line protection' "$tmpdir/release.json"

cat > "$tmpdir/tags.json" <<EOF_JSON
{
  "name": "release tag protection",
  "target": "tag",
  "enforcement": "active",
  "bypass_actors": [
    {
      "actor_id": ${RELEASE_APP_ID},
      "actor_type": "Integration",
      "bypass_mode": "always"
    }
  ],
  "conditions": {
    "ref_name": {
      "include": ["refs/tags/v*"],
      "exclude": []
    }
  },
  "rules": [
    { "type": "creation" },
    { "type": "update" },
    { "type": "deletion" }
  ]
}
EOF_JSON
upsert_ruleset 'release tag protection' "$tmpdir/tags.json"

# GitHub Pages is a pre-existing environment outside the release credential
# boundary. The dual-track docs workflow deploys from main and release tags,
# so both ref types must be allowed or tag-triggered deployments fail before
# their first step.
ensure_environment_deployment_policy github-pages main branch
ensure_environment_deployment_policy github-pages 'v*' tag

# Remove legacy branch-protection API settings after moving enforcement into
# rulesets. If left in place, stale required contexts can conflict with the
# trunk ruleset even though the old repository rulesets themselves are disabled.
if gh api "repos/${REPO}/branches/main/protection" >/dev/null 2>&1; then
  gh api -X DELETE "repos/${REPO}/branches/main/protection" >/dev/null
  echo "removed legacy branch protection: main"
else
  echo "no legacy branch protection present: main"
fi

cat <<EOF_NOTE

Trunk repository settings applied to ${REPO}.

Verify in repository settings that:
  - default branch is main
  - squash is the only merge method
  - auto-merge is disabled
  - main trunk protection is active
  - release patch-line protection is active
  - release tag protection is active
  - only the componode-release app (${RELEASE_APP_ID}) bypasses tag protection
  - github-pages accepts deployments from branch main and tags matching v*

This script intentionally does not create GitHub Apps, install apps, store
private keys, configure the production environment, close Dependabot PRs,
delete develop, or revoke legacy tokens. Those owner actions are documented in
specs/085-trunk-based-releases/quickstart.md.
EOF_NOTE
