---
name: speckit-auto
description: "Autonomous spec-kit pipeline: specify → clarify → plan → tasks → implement → converge/review loop → push PR. Use by default when the user wants a feature or bugfix driven end-to-end from a description, including research-to-spec implementation after grilling and ADR ratification."
allowed-tools:
  - read
  - write
  - edit
  - exec
  - grep
  - glob
  - run_subagent
---

Drive the feature or bugfix described in $ARGUMENTS end-to-end through the
spec-kit pipeline. Report a one-line status after each stage. One spec per
run.

## Host profiles

Load the profile for the host you run on; it assigns each stage below an
owner (parent or subagent) and a model:

- Devin → `PROFILES/devin.md`
- Claude Code → `PROFILES/claude.md`
- Codex → `PROFILES/codex.md`

No matching profile → run every stage in the parent session.

## Delegation contract

Applies whenever a profile delegates a stage:

- **Brief** (parent → subagent): feature directory, `tasks.md` path, stage,
  and the task IDs to execute.
- **Result** (subagent → parent): tasks done, tasks blocked, files touched;
  Stage 8 adds the checks run (pass/fail) and the PR URL.
- Stage 8 runs in the foreground where the host distinguishes it (approvals
  for push and PR creation); the parent reports a PR URL only after seeing
  it in the result.
- A blocked task or failed gate → STOP and surface it; never force past it.
- The parent alone owns the cumulative 8-round counters and the `## Phase N:
  Review` injection into `tasks.md`.

## Stage 1 — Specify

Invoke /speckit-specify $ARGUMENTS.

When it reports SPECIFY_FEATURE_DIRECTORY, create and switch to the
designated branch before implementation — no `.specify/extensions.yml` exists
in this repo, so the before_specify hook that normally creates the branch
never runs:

- `specs/<NNN>-bugfix-<short-name>` → branch `bugfix/<NNN>-<short-name>`
  (drop the literal `bugfix-` segment from the branch name; for example,
  `specs/036-bugfix-ux-findings` → `bugfix/036-ux-findings`).
- Any other `specs/<NNN>-<short-name>` → branch `<NNN>-<short-name>`.

Create the new branch from `main`. If the bugfix belongs to an in-flight
feature, stay on that feature branch instead of creating a bugfix branch.

## Stage 2 — Clarify (conditional human gate)

Invoke /speckit-clarify.

- If it asks questions, the session pauses for the user naturally —
  integrate their answers and continue.
- If it reports "No critical ambiguities detected", continue immediately.

Do NOT add an extra approval pause here.

## Stage 3 — Plan & Tasks

Invoke /speckit-plan, then /speckit-tasks.

## Stage 4 — Implement

Invoke /speckit-implement. If it halts on the checklist gate or a failed
task, surface the blocker to the user — do not force past it silently.

## Stage 5 — Converge loop (max 8 rounds total)

Invoke /speckit-converge.

- tasks_appended → invoke /speckit-implement → converge again.
- converged → Stage 6.
- Still findings after 8 rounds → STOP, report the findings table.

## Stage 6 — Review loop (max 8 rounds total)

Invoke the code-review skill, fixed point `main`, spec path
`specs/<NNN>-<short-name>/spec.md`.

- Findings → inject them into tasks.md: append a new `## Phase N: Review`
  section following the converge append contract (next sequential
  zero-padded task IDs T{M+1:03d}…, one item per finding, ordered
  CRITICAL/HIGH first, tagged with its source — `code-review: standards`
  or `code-review: spec`). Then invoke /speckit-implement to execute them,
  and re-run code-review.
- Clean → Stage 7.
- Still findings after 8 rounds → STOP, report both axes' findings.

## Stage 7 — Sanity converge

Invoke /speckit-converge one final time.

- converged → Stage 8.
- tasks_appended → invoke /speckit-implement, then return to Stage 5 —
  the loop re-runs converge and code-review since the code changed.
  The 8-round budgets in Stages 5 and 6 are cumulative across the whole
  run; re-entering the loop does NOT reset them.

## Stage 8 — Ship (authorized: push without asking)

Verify AGENTS.md done-criteria first:

- ADR amendments/back-pointers for any touched contract surface
  (ADR fidelity rule in AGENTS.md).
- `specs/<NNN>-<short-name>/spec.md` — `Status` flipped `Draft` → `Shipped`
  in the ship commit.
- docs/roadmap.md — mark the feature shipped, revise the Next entry.
- docs/openapi.yaml regenerated if endpoints changed (ADR-104).
- docs/importers/<name>.md updated if an importer changed.
- Documentation impact gate (AGENTS.md § Documentation) passes against the
  final diff after the latest branch update or conflict resolution.

Then run intelligent verification that detects changed packages:

```bash
# Detect which packages have source code changes
CHANGED_PACKAGES=$(git diff --name-only main...HEAD | grep -E '^packages/' | cut -d'/' -f2 | sort -u)

if [ -z "$CHANGED_PACKAGES" ]; then
  # No package source changes (docs, ADRs, configs, specs) — minimal verification
  # Docs/ADRs are committed to drive further work; don't block with full suite
  echo "No package source changes detected (docs/ADRs/configs only) — running root build only"
  pnpm build || exit 1
else
  # Run verification only for changed packages
  echo "Changed packages detected: $CHANGED_PACKAGES"
  for pkg in $CHANGED_PACKAGES; do
    echo "=== Verifying $pkg ==="
    (cd "packages/$pkg" && pnpm lint && pnpm typecheck && pnpm test && pnpm build) || exit 1
  done
  # Also run root-level build to ensure workspace integrity
  pnpm build || exit 1
fi

# Documentation consistency checks are cheap compared with CI feedback; run
# all of them even when no package source changed.
pnpm --filter @componode/backend docs:api:check || exit 1
pnpm --filter @componode/backend docs:importers:check || exit 1
pnpm --filter @componode/backend docs:schema:check || exit 1
pnpm --filter @componode/backend docs:sidebar:check || exit 1
pnpm --filter @componode/backend docs:oracle:check || exit 1
```

Commit (write the message to a temp file, `git commit -F <file>` —
per the AGENTS.md Windows rule) → `git push -u origin <branch>` →
open the PR per the pr skill with `gh pr create --body-file`.
Report the PR URL.

## Abort conditions

- Any stage errors twice on the same step → STOP and report.
- The 8/8 budgets in Stages 5 and 6 count total rounds across the run,
  including re-entries via Stage 7 — they never reset.
- If $ARGUMENTS is empty, ask for the feature description instead of
  guessing.
