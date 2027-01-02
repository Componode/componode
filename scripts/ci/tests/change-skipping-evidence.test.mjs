import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import {
  buildLaneDecisions,
  createClassificationDocument,
} from "../classify-change.mjs";
import {
  compareOutcome,
  createEvidenceDocument,
  loadClassification,
  parseEvidenceCliArgs,
  rollUpJobLane,
} from "../write-change-skipping-evidence.mjs";

const REQUIRED_EVIDENCE_FIELDS = [
  "schema_version",
  "kind",
  "enforcement_mode",
  "evidence_scope",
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
  "classification_status",
  "overall_class",
  "outcomes",
  "unsafe_count",
  "indeterminate_count",
  "generated_at",
];

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "change-evidence-test-"));
}

function classificationFor(files, overrides = {}) {
  return createClassificationDocument({
    eventName: "pull_request",
    changedFiles: files,
    classifierSource: "base-branch",
    diffStatus: "ok",
    env: {
      GITHUB_WORKFLOW: "CI",
      GITHUB_RUN_ID: "777",
      GITHUB_RUN_ATTEMPT: "2",
      GITHUB_REPOSITORY: "Componode/componode",
      CHANGE_PR_NUMBER: "113",
      CHANGE_BASE_REF: "main",
      CHANGE_HEAD_REF: "113-change-based-skipping",
      CHANGE_BASE_SHA: "a".repeat(40),
      CHANGE_HEAD_SHA: "b".repeat(40),
    },
    ...overrides,
  });
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  return filePath;
}

function runWriter(args, env = {}) {
  return execFileSync(
    process.execPath,
    ["scripts/ci/write-change-skipping-evidence.mjs", ...args],
    { cwd: process.cwd(), env: { ...process.env, ...env }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
}

function outcomeMap(document) {
  return new Map(document.outcomes.map((outcome) => [outcome.lane, outcome]));
}

test("parseEvidenceCliArgs accepts repeated outcomes and a valid scope", () => {
  assert.deepEqual(
    parseEvidenceCliArgs([
      "--classification",
      "classification.json",
      "--scope",
      "check",
      "--output",
      "evidence.json",
      "--outcome",
      "ci-config=success",
      "--outcome",
      "unit-tests=failure",
    ]),
    {
      classification: "classification.json",
      scope: "check",
      output: "evidence.json",
      outcomes: {
        "ci-config": "success",
        "unit-tests": "failure",
      },
    },
  );
});

test("parseEvidenceCliArgs rejects malformed CLI input", () => {
  for (const argv of [
    [],
    ["--classification", "classification.json"],
    ["--classification", "classification.json", "--scope", "other", "--output", "evidence.json"],
    ["--classification", "classification.json", "--scope", "check", "--output", "evidence.json", "--outcome", "missing-equals"],
  ]) {
    assert.throws(() => parseEvidenceCliArgs(argv), /usage:/);
  }
});

test("rollUpJobLane maps granular capability decisions to current job lanes", () => {
  const docs = classificationFor(["docs/guide.md"]);
  const inert = classificationFor(["specs/113-change-based-skipping/spec.md"]);
  const full = classificationFor(["packages/backend/src/index.ts"]);

  assert.equal(rollUpJobLane(docs, "static-build-docs"), "partial");
  assert.equal(rollUpJobLane(docs, "unit-tests"), "partial");
  assert.equal(rollUpJobLane(docs, "backend-integration"), "skip");
  assert.equal(rollUpJobLane(docs, "ci-config"), "always-run");
  assert.equal(rollUpJobLane(inert, "static-build-docs"), "skip");
  assert.equal(rollUpJobLane(inert, "unit-tests"), "skip");
  assert.equal(rollUpJobLane(full, "backend-integration"), "run");
  assert.equal(rollUpJobLane(full, "missing-lane"), "unknown");
});

test("compareOutcome implements the report-only comparison matrix", () => {
  assert.deepEqual(compareOutcome({ predicted: "skip", actual: "success" }), {
    comparison: "safe",
    reason: "skip-success",
  });
  assert.deepEqual(compareOutcome({ predicted: "skip", actual: "failure" }), {
    comparison: "unsafe",
    reason: "skip-failure",
  });
  assert.deepEqual(compareOutcome({ predicted: "skip", actual: "cancelled" }), {
    comparison: "indeterminate",
    reason: "skip-cancelled",
  });
  assert.deepEqual(compareOutcome({ predicted: "skip", actual: null }), {
    comparison: "not-collected",
    reason: "actual-result-missing",
  });
  assert.deepEqual(compareOutcome({ predicted: "partial", actual: "failure" }), {
    comparison: "indeterminate",
    reason: "partial-failure-unattributable",
  });
  assert.deepEqual(compareOutcome({ predicted: "partial", actual: "success" }), {
    comparison: "safe",
    reason: "partial-success-weak-job-level",
  });
  assert.equal(compareOutcome({ predicted: "run", actual: "failure" }).comparison, "not-applicable");
  assert.equal(compareOutcome({ predicted: "always-run", actual: "failure" }).comparison, "not-applicable");
  assert.equal(compareOutcome({ predicted: "independent", actual: "success" }).comparison, "not-applicable");
  assert.equal(compareOutcome({ predicted: "unknown", actual: "success" }).comparison, "not-collected");
});

test("check evidence rolls docs predictions into partial static/unit lanes and preserves identity", () => {
  const classification = classificationFor(["docs/guide.md"]);
  const document = createEvidenceDocument({
    classification,
    classificationStatus: "available",
    scope: "check",
    outcomes: {
      "ci-config": "success",
      "release-version-guard": "success",
      "static-build-docs": "failure",
      "unit-tests": "success",
      "backend-integration": "success",
    },
    env: {},
  });

  for (const field of REQUIRED_EVIDENCE_FIELDS) {
    assert.ok(Object.hasOwn(document, field), `missing ${field}`);
  }
  assert.equal(document.schema_version, 1);
  assert.equal(document.kind, "change-skipping-evidence");
  assert.equal(document.enforcement_mode, "report-only");
  assert.equal(document.evidence_scope, "check");
  assert.equal(document.classification_status, "available");
  assert.equal(document.overall_class, "docs");
  assert.equal(document.workflow, "CI");
  assert.equal(document.run_id, "777");
  assert.equal(document.pr_number, 113);
  assert.equal(document.base_ref, "main");
  assert.equal(document.head_sha, "b".repeat(40));

  const outcomes = outcomeMap(document);
  assert.equal(outcomes.get("ci-config").predicted_decision, "always-run");
  assert.equal(outcomes.get("ci-config").comparison, "not-applicable");
  assert.equal(outcomes.get("release-version-guard").comparison, "not-applicable");
  assert.equal(outcomes.get("static-build-docs").predicted_decision, "partial");
  assert.equal(outcomes.get("static-build-docs").comparison, "indeterminate");
  assert.equal(outcomes.get("static-build-docs").reason, "partial-failure-unattributable");
  assert.equal(outcomes.get("unit-tests").predicted_decision, "partial");
  assert.equal(outcomes.get("unit-tests").comparison, "safe");
  assert.equal(outcomes.get("backend-integration").predicted_decision, "skip");
  assert.equal(outcomes.get("backend-integration").comparison, "safe");
  assert.equal(outcomes.get("dependency-review").outcome_source, "external-required-check");
  assert.equal(outcomes.get("dependency-review").comparison, "not-applicable");
  assert.equal(outcomes.get("codeql-javascript-typescript").predicted_decision, "skip");
  assert.equal(outcomes.get("codeql-javascript-typescript").comparison, "not-collected");
  assert.equal(document.unsafe_count, 0);
  assert.equal(document.indeterminate_count, 1);
});

test("unsafe skip predictions are distinguishable from safe and indeterminate outcomes", () => {
  const classification = classificationFor(["specs/113-change-based-skipping/spec.md"]);
  const document = createEvidenceDocument({
    classification,
    classificationStatus: "available",
    scope: "check",
    outcomes: {
      "ci-config": "success",
      "release-version-guard": "success",
      "static-build-docs": "failure",
      "unit-tests": "cancelled",
      "backend-integration": "success",
    },
    env: {},
  });

  const outcomes = outcomeMap(document);
  assert.equal(outcomes.get("static-build-docs").comparison, "unsafe");
  assert.equal(outcomes.get("unit-tests").comparison, "indeterminate");
  assert.equal(outcomes.get("backend-integration").comparison, "safe");
  assert.equal(document.unsafe_count, 1);
  assert.equal(document.indeterminate_count, 1);
});

test("e2e evidence contains exactly the e2e aggregate scope lanes", () => {
  const classification = classificationFor(["docs/guide.md"]);
  const document = createEvidenceDocument({
    classification,
    classificationStatus: "available",
    scope: "e2e",
    outcomes: {
      "ci-config": "success",
      "e2e-desktop": "failure",
      "e2e-browser-smoke": "success",
    },
    env: {},
  });

  assert.deepEqual(
    document.outcomes.map((outcome) => outcome.lane),
    ["ci-config", "e2e-desktop", "e2e-browser-smoke"],
  );
  const outcomes = outcomeMap(document);
  assert.equal(outcomes.get("e2e-desktop").predicted_decision, "skip");
  assert.equal(outcomes.get("e2e-desktop").comparison, "unsafe");
  assert.equal(outcomes.get("e2e-browser-smoke").comparison, "safe");
  assert.equal(document.unsafe_count, 1);
});

test("missing classification produces explicit fallback evidence rather than failing", () => {
  const directory = tempDir();
  const outputPath = path.join(directory, "missing.json");
  runWriter(
    [
      "--classification",
      path.join(directory, "does-not-exist.json"),
      "--scope",
      "check",
      "--output",
      outputPath,
      "--outcome",
      "ci-config=success",
    ],
    {
      GITHUB_EVENT_NAME: "pull_request",
      GITHUB_WORKFLOW: "CI",
      GITHUB_RUN_ID: "881",
      GITHUB_RUN_ATTEMPT: "1",
      GITHUB_REPOSITORY: "Componode/componode",
    },
  );

  const document = JSON.parse(fs.readFileSync(outputPath, "utf8"));
  assert.equal(document.classification_status, "missing");
  assert.equal(document.overall_class, null);
  assert.equal(document.event_name, "pull_request");
  assert.equal(document.workflow, "CI");
  assert.equal(document.run_id, "881");
  assert.ok(document.outcomes.length > 0);
  assert.ok(document.outcomes.every((outcome) => outcome.predicted_decision === "unknown"));
  assert.ok(document.outcomes.every((outcome) => outcome.outcome_source === "classification-missing"));
  assert.ok(document.outcomes.every((outcome) => outcome.comparison === "not-collected"));
});

test("invalid classification JSON produces explicit invalid evidence", () => {
  const directory = tempDir();
  const classificationPath = path.join(directory, "classification.json");
  fs.writeFileSync(classificationPath, "{not-json", "utf8");
  const outputPath = path.join(directory, "invalid.json");
  runWriter([
    "--classification",
    classificationPath,
    "--scope",
    "e2e",
    "--output",
    outputPath,
  ]);

  const document = JSON.parse(fs.readFileSync(outputPath, "utf8"));
  assert.equal(document.classification_status, "invalid");
  assert.equal(document.overall_class, null);
  assert.equal(document.evidence_scope, "e2e");
  assert.equal(document.unsafe_count, 0);
  assert.equal(document.indeterminate_count, 0);
});

test("CLI writes schema-versioned JSON and a human summary without claiming saved time", () => {
  const directory = tempDir();
  const classificationPath = writeJson(
    path.join(directory, "classification.json"),
    classificationFor(["docs/guide.md"]),
  );
  const outputPath = path.join(directory, "nested", "evidence.json");
  const summaryPath = path.join(directory, "summary.md");
  runWriter(
    [
      "--classification",
      classificationPath,
      "--scope",
      "check",
      "--output",
      outputPath,
      "--outcome",
      "ci-config=success",
      "--outcome",
      "release-version-guard=success",
      "--outcome",
      "static-build-docs=success",
      "--outcome",
      "unit-tests=success",
      "--outcome",
      "backend-integration=failure",
    ],
    { GITHUB_STEP_SUMMARY: summaryPath },
  );

  const document = JSON.parse(fs.readFileSync(outputPath, "utf8"));
  assert.equal(document.schema_version, 1);
  assert.equal(document.unsafe_count, 1);
  const summary = fs.readFileSync(summaryPath, "utf8");
  assert.match(summary, /Change-skipping evidence \(report-only\)/);
  assert.match(summary, /unsafe predictions.*1/i);
  assert.match(summary, /No validation was skipped/);
  assert.doesNotMatch(summary, /saved runner|saved .*minutes|wall-clock savings/i);
});

test("malformed writer CLI invocation exits nonzero", () => {
  assert.throws(
    () => runWriter(["--classification", "classification.json", "--scope", "check"]),
    /Command failed/,
  );
});

test("syntactically valid but incomplete classification JSON is invalid evidence input", () => {
  const directory = tempDir();
  const classificationPath = writeJson(path.join(directory, "classification.json"), {
    schema_version: 1,
    kind: "change-classification",
    enforcement_mode: "report-only",
    overall_class: "inert",
    files: [],
    lane_decisions: [],
  });
  const outputPath = path.join(directory, "evidence.json");
  runWriter([
    "--classification",
    classificationPath,
    "--scope",
    "check",
    "--output",
    outputPath,
  ]);

  const document = JSON.parse(fs.readFileSync(outputPath, "utf8"));
  assert.equal(document.classification_status, "invalid");
  assert.equal(document.overall_class, null);
  assert.ok(document.outcomes.every((outcome) => outcome.outcome_source === "classification-missing"));
});

test("classification lane decisions outside the schema enums are invalid evidence input", () => {
  const directory = tempDir();
  const classification = classificationFor(["specs/example.md"]);
  classification.lane_decisions[0].decision = "skip-hard";
  const classificationPath = writeJson(path.join(directory, "classification.json"), classification);
  const outputPath = path.join(directory, "evidence.json");
  runWriter([
    "--classification",
    classificationPath,
    "--scope",
    "check",
    "--output",
    outputPath,
  ]);

  const document = JSON.parse(fs.readFileSync(outputPath, "utf8"));
  assert.equal(document.classification_status, "invalid");
  assert.equal(document.overall_class, null);
});

test("classification input with an incomplete lane matrix is invalid evidence input", () => {
  const directory = tempDir();
  const classification = classificationFor(["specs/example.md"]);
  classification.lane_decisions = classification.lane_decisions.filter(
    (decision) => decision.lane !== "backend-integration",
  );
  const classificationPath = writeJson(path.join(directory, "classification.json"), classification);
  const outputPath = path.join(directory, "evidence.json");
  runWriter([
    "--classification",
    classificationPath,
    "--scope",
    "check",
    "--output",
    outputPath,
  ]);

  const document = JSON.parse(fs.readFileSync(outputPath, "utf8"));
  assert.equal(document.classification_status, "invalid");
  assert.equal(document.overall_class, null);
  assert.ok(document.outcomes.every((outcome) => outcome.comparison === "not-collected"));
});

test("classification input with invalid typed identity fields is invalid evidence input", () => {
  const directory = tempDir();
  const invalidCases = [
    ["event_name", 42],
    ["workflow", null],
    ["run_id", 777],
    ["run_attempt", 2],
    ["repository", null],
    ["pr_number", "113"],
    ["pr_number", 0],
    ["base_ref", 42],
    ["head_ref", ""],
    ["base_sha", 123],
    ["base_sha", "abc"],
    ["head_sha", "z".repeat(40)],
    ["generated_at", "not-a-date"],
  ];

  for (const [field, value] of invalidCases) {
    const classification = classificationFor(["specs/example.md"]);
    classification[field] = value;
    const classificationPath = writeJson(
      path.join(directory, `${field}-invalid.json`),
      classification,
    );
    assert.equal(loadClassification(classificationPath).status, "invalid", `${field}=${String(value)}`);
  }
});

test("classification input rejects partial as a granular lane decision", () => {
  const directory = tempDir();
  const classification = classificationFor(["docs/guide.md"]);
  classification.lane_decisions.find((decision) => decision.scope === "validation").decision = "partial";
  const classificationPath = writeJson(path.join(directory, "partial-granular.json"), classification);

  assert.equal(loadClassification(classificationPath).status, "invalid");
});

