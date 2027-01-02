import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import {
  buildDiffArgs,
  buildLaneDecisions,
  classifyChangedFiles,
  classifyPath,
  createClassificationDocument,
  parseCliArgs,
} from "../classify-change.mjs";
import { createBootstrapClassificationDocument } from "../write-change-classification-bootstrap.mjs";

const REQUIRED_DOCUMENT_FIELDS = [
  "schema_version",
  "kind",
  "enforcement_mode",
  "event_name",
  "workflow",
  "run_id",
  "run_attempt",
  "repository",
  "pr_number",
  "base_ref",
  "head_ref",
  "base_sha",
  "head_sha",
  "classifier_source",
  "diff_status",
  "overall_class",
  "reason",
  "files",
  "lane_decisions",
  "generated_at",
];

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "change-classification-test-"));
}

test("classifyPath recognizes every inert directory prefix", () => {
  for (const file of [
    "researches/ci-path-aware-and-speed_research.md",
    "specs/113-change-based-skipping/spec.md",
    ".specify/memory/constitution.md",
    ".agents/skills/speckit-auto/SKILL.md",
    ".claude/skills/speckit-plan/SKILL.md",
    ".devin/skills/speckit-plan/SKILL.md",
    ".changeset/calm-pandas-run.md",
  ]) {
    assert.deepEqual(classifyPath(file), {
      path: file,
      class: "inert",
      rule: "inert-prefix",
    });
  }
});

test("classifyPath recognizes every exact inert file", () => {
  for (const file of ["AGENTS.md", "CLAUDE.md", "LICENSE", ".gitignore"]) {
    assert.deepEqual(classifyPath(file), {
      path: file,
      class: "inert",
      rule: "inert-file",
    });
  }
});

test("inert files win over root Markdown documentation classification", () => {
  assert.equal(classifyPath("AGENTS.md").class, "inert");
  assert.equal(classifyPath("CLAUDE.md").class, "inert");
});

test("classifyPath recognizes docs prefixes and exact docs files", () => {
  for (const file of [
    "docs/roadmap.md",
    "docs-site/.vitepress/config.ts",
    ".env.example",
    "docker-compose.yml",
  ]) {
    const result = classifyPath(file);
    assert.equal(result.class, "docs", file);
    assert.equal(result.path, file);
  }
});

test("classifyPath recognizes root Markdown as docs but not nested Markdown as root Markdown", () => {
  for (const file of ["README.md", "CONTEXT.md", "CONTRIBUTING.md", "SECURITY.md"]) {
    assert.deepEqual(classifyPath(file), {
      path: file,
      class: "docs",
      rule: "root-markdown",
    });
  }

  assert.equal(classifyPath("docs/README.md").rule, "docs-prefix");
  assert.equal(classifyPath("packages/backend/README.md").class, "full");
});

test("unmatched product automation dependency and unknown paths are full validation", () => {
  for (const file of [
    "packages/backend/src/server.ts",
    "packages/frontend/src/App.tsx",
    "packages/core/package.json",
    "pnpm-lock.yaml",
    ".github/workflows/ci.yml",
    ".github/dependabot.yml",
    "scripts/ci/validate-ci-speed-config.mjs",
    "playwright/tests/journeys/catalog.spec.ts",
    "Dockerfile",
    "init-db.sql",
    "unknown.bin",
    "Docs/roadmap.md",
    "SPECS/example.md",
  ]) {
    assert.equal(classifyPath(file).class, "full", file);
    assert.equal(classifyPath(file).rule, "unmatched-full", file);
  }
});

test("path normalization handles Windows separators and leading dot slash without case folding", () => {
  assert.equal(classifyPath(".\\docs\\roadmap.md").path, "docs/roadmap.md");
  assert.equal(classifyPath("./docs/roadmap.md").class, "docs");
  assert.equal(classifyPath("researches\\adrs\\ADR-141-change-aware-validation.md").class, "inert");
  assert.equal(classifyPath("Docs/roadmap.md").class, "full");
});

test("empty and non-string paths are full invalid input rather than inert or docs", () => {
  for (const file of ["", null, undefined, 42]) {
    const result = classifyPath(file);
    assert.equal(result.class, "full");
    assert.equal(result.rule, "invalid-path");
  }
});

test("all-inert input aggregates to inert", () => {
  const result = classifyChangedFiles([
    "researches/new-research.md",
    "specs/113-change-based-skipping/spec.md",
    "AGENTS.md",
  ]);

  assert.equal(result.overallClass, "inert");
  assert.equal(result.reason, "inert-only");
  assert.equal(result.files.length, 3);
  assert.ok(result.files.every((file) => file.class === "inert"));
});

test("inert plus docs input aggregates to docs", () => {
  const result = classifyChangedFiles([
    "specs/113-change-based-skipping/spec.md",
    "docs/branching-and-releasing.md",
  ]);

  assert.equal(result.overallClass, "docs");
  assert.equal(result.reason, "docs-surface-changed");
});

test("any full input aggregates to full even with inert and docs input", () => {
  const result = classifyChangedFiles([
    "researches/new-research.md",
    "docs/roadmap.md",
    "packages/backend/src/server.ts",
  ]);

  assert.equal(result.overallClass, "full");
  assert.equal(result.reason, "full-validation-path");
});

test("empty missing and malformed changed-file input fails closed to full", () => {
  for (const input of [[], null, undefined, "docs/roadmap.md"]) {
    const result = classifyChangedFiles(input);
    assert.equal(result.overallClass, "full");
    assert.match(result.reason, /diff-unavailable|empty-diff-unavailable/);
    assert.deepEqual(result.files, []);
  }
});

test("invalid file entries force full aggregation", () => {
  const result = classifyChangedFiles(["docs/roadmap.md", ""]);
  assert.equal(result.overallClass, "full");
  assert.equal(result.reason, "full-validation-path");
  assert.equal(result.files[1].rule, "invalid-path");
});

test("diff arguments disable rename detection so old and new paths remain visible", () => {
  const base = "a".repeat(40);
  const head = "b".repeat(40);
  const args = buildDiffArgs(base, head);

  assert.deepEqual(args, [
    "diff",
    "--no-renames",
    "--name-only",
    `${base}...${head}`,
  ]);
});

test("lane decision matrix is complete and ordered for full validation", () => {
  const decisions = buildLaneDecisions("full");
  assert.equal(decisions.length, 19);
  assert.deepEqual(
    decisions.map((decision) => decision.lane),
    [
      "ci-config",
      "release-version-guard",
      "dependency-review",
      "aggregate-checks",
      "dependency-audit",
      "ci-topology-validation",
      "ci-script-tests",
      "static-lint",
      "static-typecheck",
      "dependency-build",
      "docs-validation",
      "docs-build",
      "unit-tests-docs-readers",
      "unit-tests-other",
      "backend-integration",
      "e2e-desktop",
      "e2e-browser-smoke",
      "codeql-javascript-typescript",
      "codeql-actions",
    ],
  );

  for (const decision of decisions) {
    if (decision.scope === "control") assert.equal(decision.decision, "always-run", decision.lane);
    else if (decision.scope === "independent") assert.equal(decision.decision, "independent", decision.lane);
    else assert.equal(decision.decision, "run", decision.lane);
  }
});

test("lane decision matrix matches the inert and docs report-only contract", () => {
  const inert = Object.fromEntries(buildLaneDecisions("inert").map((decision) => [decision.lane, decision.decision]));
  const docs = Object.fromEntries(buildLaneDecisions("docs").map((decision) => [decision.lane, decision.decision]));

  for (const lane of [
    "ci-topology-validation",
    "ci-script-tests",
    "static-lint",
    "static-typecheck",
    "dependency-build",
    "docs-validation",
    "docs-build",
    "unit-tests-docs-readers",
    "unit-tests-other",
    "backend-integration",
    "e2e-desktop",
    "e2e-browser-smoke",
    "codeql-javascript-typescript",
    "codeql-actions",
  ]) {
    assert.equal(inert[lane], "skip", lane);
  }

  for (const lane of ["dependency-build", "docs-validation", "docs-build", "unit-tests-docs-readers"]) {
    assert.equal(docs[lane], "run", lane);
  }
  for (const lane of [
    "ci-topology-validation",
    "ci-script-tests",
    "static-lint",
    "static-typecheck",
    "unit-tests-other",
    "backend-integration",
    "e2e-desktop",
    "e2e-browser-smoke",
    "codeql-javascript-typescript",
    "codeql-actions",
  ]) {
    assert.equal(docs[lane], "skip", lane);
  }

  for (const decisions of [inert, docs]) {
    assert.equal(decisions["ci-config"], "always-run");
    assert.equal(decisions["release-version-guard"], "always-run");
    assert.equal(decisions["dependency-review"], "always-run");
    assert.equal(decisions["aggregate-checks"], "always-run");
    assert.equal(decisions["dependency-audit"], "independent");
  }
});

test("job_lane metadata supports job-level evidence rollups", () => {
  const decisions = Object.fromEntries(buildLaneDecisions("docs").map((decision) => [decision.lane, decision]));

  for (const lane of [
    "ci-topology-validation",
    "ci-script-tests",
    "static-lint",
    "static-typecheck",
    "dependency-build",
    "docs-validation",
    "docs-build",
  ]) {
    assert.equal(decisions[lane].job_lane, "static-build-docs", lane);
  }
  assert.equal(decisions["unit-tests-docs-readers"].job_lane, "unit-tests");
  assert.equal(decisions["unit-tests-other"].job_lane, "unit-tests");
  assert.equal(decisions["backend-integration"].job_lane, "backend-integration");
  assert.equal(decisions["e2e-desktop"].job_lane, "e2e-desktop");
  assert.equal(decisions["e2e-browser-smoke"].job_lane, "e2e-browser-smoke");
});

test("createClassificationDocument emits the required schema for pull request input", () => {
  const document = createClassificationDocument({
    eventName: "pull_request",
    changedFiles: ["docs/roadmap.md"],
    classifierSource: "base-branch",
    diffStatus: "ok",
    env: {
      GITHUB_WORKFLOW: "CI",
      GITHUB_RUN_ID: "123",
      GITHUB_RUN_ATTEMPT: "1",
      GITHUB_REPOSITORY: "Componode/componode",
      CHANGE_PR_NUMBER: "114",
      CHANGE_BASE_REF: "main",
      CHANGE_HEAD_REF: "feature",
      CHANGE_BASE_SHA: "a".repeat(40),
      CHANGE_HEAD_SHA: "b".repeat(40),
    },
  });

  for (const field of REQUIRED_DOCUMENT_FIELDS) {
    assert.ok(Object.prototype.hasOwnProperty.call(document, field), field);
  }
  assert.equal(document.schema_version, 1);
  assert.equal(document.kind, "change-classification");
  assert.equal(document.enforcement_mode, "report-only");
  assert.equal(document.pr_number, 114);
  assert.equal(document.classifier_source, "base-branch");
  assert.equal(document.diff_status, "ok");
  assert.equal(document.overall_class, "docs");
  assert.equal(document.files.length, 1);
  assert.equal(document.lane_decisions.length, 19);
  assert.ok(!Number.isNaN(Date.parse(document.generated_at)));
});

test("createClassificationDocument defaults unstated pull-request provenance to local rather than base-branch", () => {
  const document = createClassificationDocument({
    eventName: "pull_request",
    changedFiles: ["docs/guide.md"],
    diffStatus: "ok",
    env: {},
  });

  assert.equal(document.classifier_source, "local");
  assert.equal(document.overall_class, "docs");
});

test("createClassificationDocument represents non-pull-request events as full not applicable", () => {
  for (const eventName of ["push", "schedule", "workflow_dispatch"]) {
    const document = createClassificationDocument({ eventName, changedFiles: [], env: {} });
    assert.equal(document.overall_class, "full");
    assert.equal(document.reason, "non-pull-request-event");
    assert.equal(document.classifier_source, "not-pull-request");
    assert.equal(document.diff_status, "not-applicable");
    assert.deepEqual(document.files, []);
  }
});

test("createClassificationDocument keeps unavailable pull request diffs fail closed", () => {
  const document = createClassificationDocument({
    eventName: "pull_request",
    changedFiles: null,
    classifierSource: "base-branch",
    diffStatus: "unavailable",
    env: {},
  });

  assert.equal(document.overall_class, "full");
  assert.equal(document.reason, "diff-unavailable");
  assert.deepEqual(document.files, []);
});

test("parseCliArgs validates pull request SHA requirements", () => {
  const args = parseCliArgs([
    "--event-name",
    "pull_request",
    "--base-sha",
    "a".repeat(40),
    "--head-sha",
    "b".repeat(40),
    "--output",
    "out.json",
  ]);
  assert.equal(args.eventName, "pull_request");
  assert.equal(args.output, "out.json");

  assert.throws(
    () => parseCliArgs(["--event-name", "pull_request", "--base-sha", "abc", "--head-sha", "b".repeat(40)]),
    /base-sha|head-sha|40|usage/i,
  );
  assert.throws(() => parseCliArgs(["--event-name", "pull_request"]), /base-sha|head-sha|usage/i);
});

test("classifier CLI writes schema-valid non-pull-request output", () => {
  const directory = tempDir();
  const output = path.join(directory, "classification.json");
  execFileSync(process.execPath, [
    "scripts/ci/classify-change.mjs",
    "--event-name",
    "push",
    "--output",
    output,
  ], { cwd: process.cwd(), encoding: "utf8" });

  const document = JSON.parse(fs.readFileSync(output, "utf8"));
  for (const field of REQUIRED_DOCUMENT_FIELDS) {
    assert.ok(Object.prototype.hasOwnProperty.call(document, field), field);
  }
  assert.equal(document.overall_class, "full");
  assert.equal(document.reason, "non-pull-request-event");
  assert.equal(document.enforcement_mode, "report-only");
});

test("classifier CLI appends a report-only human summary", () => {
  const directory = tempDir();
  const output = path.join(directory, "classification.json");
  const summary = path.join(directory, "summary.md");
  execFileSync(process.execPath, [
    "scripts/ci/classify-change.mjs",
    "--event-name",
    "push",
    "--output",
    output,
  ], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: { ...process.env, GITHUB_STEP_SUMMARY: summary },
  });

  const text = fs.readFileSync(summary, "utf8");
  assert.match(text, /report-only/i);
  assert.match(text, /full/);
  assert.match(text, /no validation was skipped/i);
});

test("bootstrap writer emits constant full unavailable evidence without reading changed files", () => {
  const directory = tempDir();
  const output = path.join(directory, "bootstrap.json");
  execFileSync(process.execPath, [
    "scripts/ci/write-change-classification-bootstrap.mjs",
    "--event-name",
    "pull_request",
    "--output",
    output,
  ], { cwd: process.cwd(), encoding: "utf8" });

  const document = JSON.parse(fs.readFileSync(output, "utf8"));
  for (const field of REQUIRED_DOCUMENT_FIELDS) {
    assert.ok(Object.prototype.hasOwnProperty.call(document, field), field);
  }
  assert.equal(document.classifier_source, "base-unavailable");
  assert.equal(document.diff_status, "unavailable");
  assert.equal(document.overall_class, "full");
  assert.equal(document.reason, "base-classifier-unavailable");
  assert.equal(document.enforcement_mode, "report-only");
  assert.deepEqual(document.files, []);
  assert.equal(document.lane_decisions.length, 19);
});

test("bootstrap full lane decisions exactly match the classifier full contract", () => {
  const document = createBootstrapClassificationDocument({ eventName: "pull_request", env: {} });
  assert.deepEqual(document.lane_decisions, buildLaneDecisions("full"));
});

test("bootstrap writer executes as a self-contained script without the classifier module", () => {
  const directory = tempDir();
  const scriptPath = path.join(directory, "write-change-classification-bootstrap.mjs");
  const output = path.join(directory, "bootstrap.json");
  fs.copyFileSync("scripts/ci/write-change-classification-bootstrap.mjs", scriptPath);

  execFileSync(process.execPath, [
    scriptPath,
    "--event-name",
    "pull_request",
    "--output",
    output,
  ], { cwd: directory, encoding: "utf8" });

  const document = JSON.parse(fs.readFileSync(output, "utf8"));
  assert.equal(document.classifier_source, "base-unavailable");
  assert.equal(document.diff_status, "unavailable");
  assert.equal(document.overall_class, "full");
  assert.equal(document.reason, "base-classifier-unavailable");
  assert.deepEqual(document.files, []);
  assert.equal(document.lane_decisions.length, 19);
});

test("classifier and bootstrap CLIs reject malformed invocation", () => {
  for (const script of [
    "scripts/ci/classify-change.mjs",
    "scripts/ci/write-change-classification-bootstrap.mjs",
  ]) {
    assert.throws(
      () => execFileSync(process.execPath, [script], {
        cwd: process.cwd(),
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }),
      /Command failed|nonzero|usage|required/i,
    );
  }
});

test("classifier unavailability preserves the explicit fail-closed reason", () => {
  const document = createClassificationDocument({
    eventName: "pull_request",
    changedFiles: null,
    diffStatus: "unavailable",
    reason: "base-classifier-unavailable",
    env: {},
  });

  assert.equal(document.overall_class, "full");
  assert.equal(document.reason, "base-classifier-unavailable");
  assert.deepEqual(document.files, []);
});

test("bootstrap artifact preserves workflow identity but never receives a path diff", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "change-bootstrap-identity-"));
  const outputPath = path.join(directory, "nested", "classification.json");
  const env = {
    GITHUB_WORKFLOW: "CI",
    GITHUB_RUN_ID: "991",
    GITHUB_RUN_ATTEMPT: "4",
    GITHUB_REPOSITORY: "Componode/componode",
    CHANGE_PR_NUMBER: "113",
    CHANGE_BASE_REF: "main",
    CHANGE_HEAD_REF: "113-change-based-skipping",
    CHANGE_BASE_SHA: "a".repeat(40),
    CHANGE_HEAD_SHA: "b".repeat(40),
  };
  execFileSync(
    process.execPath,
    [
      "scripts/ci/write-change-classification-bootstrap.mjs",
      "--event-name",
      "pull_request",
      "--output",
      outputPath,
    ],
    { cwd: process.cwd(), env: { ...process.env, ...env }, encoding: "utf8" },
  );

  const document = JSON.parse(fs.readFileSync(outputPath, "utf8"));
  assert.equal(document.workflow, "CI");
  assert.equal(document.run_id, "991");
  assert.equal(document.run_attempt, "4");
  assert.equal(document.repository, "Componode/componode");
  assert.equal(document.pr_number, 113);
  assert.equal(document.base_ref, "main");
  assert.equal(document.head_ref, "113-change-based-skipping");
  assert.equal(document.base_sha, "a".repeat(40));
  assert.equal(document.head_sha, "b".repeat(40));
  assert.equal(document.classifier_source, "base-unavailable");
  assert.equal(document.diff_status, "unavailable");
  assert.deepEqual(document.files, []);
  assert.equal(document.lane_decisions.length, 19);
});

test("classifier CLI keeps the deleted validation-relevant half of a rename visible", () => {
  const repository = tempDir();
  const git = (args) => execFileSync("git", args, { cwd: repository, encoding: "utf8" });
  git(["init", "-q"]);
  git(["config", "user.email", "ci-test@example.invalid"]);
  git(["config", "user.name", "CI Test"]);
  fs.mkdirSync(path.join(repository, "packages/backend/src"), { recursive: true });
  fs.mkdirSync(path.join(repository, "docs"), { recursive: true });
  fs.writeFileSync(path.join(repository, "packages/backend/src/index.ts"), "export const moved = true;\n", "utf8");
  fs.writeFileSync(path.join(repository, "docs/guide.md"), "# Guide\n", "utf8");
  git(["add", "."]);
  git(["commit", "-q", "-m", "base"]);
  const base = git(["rev-parse", "HEAD"]).trim();

  fs.renameSync(
    path.join(repository, "packages/backend/src/index.ts"),
    path.join(repository, "docs/moved-source.md"),
  );
  git(["add", "-A"]);
  git(["commit", "-q", "-m", "move source into docs"]);
  const head = git(["rev-parse", "HEAD"]).trim();

  const output = path.join(repository, "classification.json");
  execFileSync(
    process.execPath,
    [
      path.resolve("scripts/ci/classify-change.mjs"),
      "--event-name",
      "pull_request",
      "--base-sha",
      base,
      "--head-sha",
      head,
      "--output",
      output,
    ],
    { cwd: repository, encoding: "utf8" },
  );

  const document = JSON.parse(fs.readFileSync(output, "utf8"));
  const byPath = new Map(document.files.map((file) => [file.path, file]));
  assert.ok(byPath.has("packages/backend/src/index.ts"), "old validation-relevant path remains visible");
  assert.ok(byPath.has("docs/moved-source.md"), "new documentation path remains visible");
  assert.equal(byPath.get("packages/backend/src/index.ts").class, "full");
  assert.equal(byPath.get("docs/moved-source.md").class, "docs");
  assert.equal(document.overall_class, "full");
  assert.equal(document.reason, "full-validation-path");
});
