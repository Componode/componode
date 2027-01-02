#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const CHECK_COLLECTED_LANES = [
  "ci-config",
  "release-version-guard",
  "static-build-docs",
  "unit-tests",
  "backend-integration",
];
const CHECK_EXTERNAL_LANES = [
  "dependency-review",
  "codeql-javascript-typescript",
  "codeql-actions",
];
const E2E_LANES = ["ci-config", "e2e-desktop", "e2e-browser-smoke"];
const SCOPES = {
  check: {
    collected: CHECK_COLLECTED_LANES,
    external: CHECK_EXTERNAL_LANES,
  },
  e2e: {
    collected: E2E_LANES,
    external: [],
  },
};
const VALID_CLASSES = new Set(["inert", "docs", "full"]);
const VALID_CLASSIFIER_SOURCES = new Set(["base-branch", "base-unavailable", "not-pull-request", "local"]);
const VALID_DIFF_STATUSES = new Set(["ok", "unavailable", "not-applicable"]);
const VALID_GRANULAR_PREDICTIONS = new Set(["run", "skip", "always-run", "independent"]);
const VALID_DECISION_SCOPES = new Set(["validation", "control", "independent"]);
const REQUIRED_CLASSIFICATION_LANES = new Set([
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
]);
const REQUIRED_CLASSIFICATION_FIELDS = [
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

function usage() {
  return "usage: node scripts/ci/write-change-skipping-evidence.mjs --classification <path> --scope <check|e2e> --output <path> [--outcome <lane>=<result>]...";
}

export function parseEvidenceCliArgs(argv) {
  const values = { outcomes: {} };
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    const value = argv[index + 1];
    if (!["--classification", "--scope", "--output", "--outcome"].includes(key) || !value || value.startsWith("--")) {
      throw new Error(usage());
    }
    if (key === "--outcome") {
      const separator = value.indexOf("=");
      if (separator <= 0 || separator === value.length - 1) {
        throw new Error(usage());
      }
      values.outcomes[value.slice(0, separator)] = value.slice(separator + 1);
    } else {
      values[key.slice(2)] = value;
    }
  }
  if (!values.classification || !values.output || !SCOPES[values.scope]) {
    throw new Error(usage());
  }
  return values;
}

export function rollUpJobLane(classification, jobLane) {
  const rows = (classification?.lane_decisions ?? []).filter((decision) => decision.job_lane === jobLane);
  if (rows.length === 0) return "unknown";

  const validation = rows.filter((decision) => decision.scope === "validation");
  if (validation.length === 0) {
    if (rows.some((decision) => decision.decision === "independent")) return "independent";
    if (rows.some((decision) => decision.decision === "always-run")) return "always-run";
    return rows[0]?.decision ?? "unknown";
  }
  if (validation.every((decision) => decision.decision === "run")) return "run";
  if (validation.every((decision) => decision.decision === "skip")) return "skip";
  return "partial";
}

export function compareOutcome({ predicted, actual }) {
  if (!predicted || predicted === "unknown") {
    return { comparison: "not-collected", reason: "predicted-decision-unknown" };
  }
  if (["run", "always-run", "independent"].includes(predicted)) {
    return { comparison: "not-applicable", reason: `${predicted}-not-skippable` };
  }
  if (actual == null || actual === "") {
    return { comparison: "not-collected", reason: "actual-result-missing" };
  }

  const result = String(actual).toLowerCase();
  if (predicted === "skip") {
    if (result === "success") return { comparison: "safe", reason: "skip-success" };
    if (result === "failure") return { comparison: "unsafe", reason: "skip-failure" };
    if (result === "cancelled") return { comparison: "indeterminate", reason: "skip-cancelled" };
    return { comparison: "not-collected", reason: `skip-${result}-unattributable` };
  }
  if (predicted === "partial") {
    if (result === "success") return { comparison: "safe", reason: "partial-success-weak-job-level" };
    if (result === "failure") return { comparison: "indeterminate", reason: "partial-failure-unattributable" };
    if (result === "cancelled") return { comparison: "indeterminate", reason: "partial-cancelled" };
    return { comparison: "not-collected", reason: `partial-${result}-unattributable` };
  }
  return { comparison: "not-collected", reason: "predicted-decision-unrecognized" };
}

function stringOrNull(value) {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function parsePrNumber(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}

function identityValue(classification, field, envValue) {
  if (classification && Object.prototype.hasOwnProperty.call(classification, field)) {
    return classification[field];
  }
  if (field === "pr_number") return parsePrNumber(envValue);
  if (field === "event_name") return envValue ?? "local";
  if (["workflow", "run_id", "run_attempt", "repository"].includes(field)) return envValue ?? "local";
  return stringOrNull(envValue);
}

function nonEmptyString(value) {
  return typeof value === "string" && value.length > 0;
}

function nullableNonEmptyString(value) {
  return value === null || nonEmptyString(value);
}

function validNullablePrNumber(value) {
  return value === null || (Number.isInteger(value) && value > 0);
}

function validNullableSha(value) {
  return value === null || (typeof value === "string" && /^[0-9a-f]{40}$/i.test(value));
}

function validIsoTimestamp(value) {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    !Number.isNaN(Date.parse(value))
  );
}

function validateClassificationShape(value) {
  return Boolean(
    value &&
      REQUIRED_CLASSIFICATION_FIELDS.every((field) => Object.prototype.hasOwnProperty.call(value, field)) &&
      value.schema_version === 1 &&
      value.kind === "change-classification" &&
      value.enforcement_mode === "report-only" &&
      nonEmptyString(value.event_name) &&
      nonEmptyString(value.workflow) &&
      nonEmptyString(value.run_id) &&
      nonEmptyString(value.run_attempt) &&
      nonEmptyString(value.repository) &&
      validNullablePrNumber(value.pr_number) &&
      nullableNonEmptyString(value.base_ref) &&
      nullableNonEmptyString(value.head_ref) &&
      validNullableSha(value.base_sha) &&
      validNullableSha(value.head_sha) &&
      validIsoTimestamp(value.generated_at) &&
      VALID_CLASSES.has(value.overall_class) &&
      VALID_CLASSIFIER_SOURCES.has(value.classifier_source) &&
      VALID_DIFF_STATUSES.has(value.diff_status) &&
      typeof value.reason === "string" &&
      value.reason.length > 0 &&
      Array.isArray(value.files) &&
      value.files.every(
        (file) =>
          file &&
          typeof file.path === "string" &&
          file.path.length > 0 &&
          VALID_CLASSES.has(file.class) &&
          typeof file.rule === "string" &&
          file.rule.length > 0,
      ) &&
      Array.isArray(value.lane_decisions) &&
      value.lane_decisions.length === REQUIRED_CLASSIFICATION_LANES.size &&
      new Set(value.lane_decisions.map((decision) => decision?.lane)).size === REQUIRED_CLASSIFICATION_LANES.size &&
      value.lane_decisions.every((decision) => REQUIRED_CLASSIFICATION_LANES.has(decision?.lane)) &&
      value.lane_decisions.every(
        (decision) =>
          decision &&
          typeof decision.lane === "string" &&
          decision.lane.length > 0 &&
          VALID_GRANULAR_PREDICTIONS.has(decision.decision) &&
          VALID_DECISION_SCOPES.has(decision.scope) &&
          Object.prototype.hasOwnProperty.call(decision, "job_lane") &&
          (decision.job_lane === null || typeof decision.job_lane === "string") &&
          typeof decision.reason === "string" &&
          decision.reason.length > 0,
      ),
  );
}

export function loadClassification(filePath) {
  if (!fs.existsSync(filePath)) {
    return { classification: null, status: "missing" };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (!validateClassificationShape(parsed)) {
      return { classification: null, status: "invalid" };
    }
    return { classification: parsed, status: "available" };
  } catch {
    return { classification: null, status: "invalid" };
  }
}

function lanesForScope(scope) {
  const definition = SCOPES[scope];
  if (!definition) throw new Error(`unsupported evidence scope: ${scope}`);
  return [
    ...definition.collected.map((lane) => ({ lane, external: false })),
    ...definition.external.map((lane) => ({ lane, external: true })),
  ];
}

export function createEvidenceDocument({
  classification = null,
  classificationStatus,
  scope,
  outcomes = {},
  env = {},
}) {
  if (!SCOPES[scope]) throw new Error(`unsupported evidence scope: ${scope}`);
  const status = classificationStatus ?? (classification ? "available" : "missing");
  const classificationAvailable = status === "available" && classification;

  const rows = lanesForScope(scope).map(({ lane, external }) => {
    const predicted = classificationAvailable ? rollUpJobLane(classification, lane) : "unknown";
    const actual = Object.prototype.hasOwnProperty.call(outcomes, lane) ? outcomes[lane] : null;
    const comparison = compareOutcome({ predicted, actual });
    return {
      lane,
      predicted_decision: predicted,
      actual_result: actual,
      outcome_source: !classificationAvailable
        ? "classification-missing"
        : external
          ? "external-required-check"
          : "aggregate-needs",
      comparison: comparison.comparison,
      reason: comparison.reason,
    };
  });

  return {
    schema_version: 1,
    kind: "change-skipping-evidence",
    enforcement_mode: "report-only",
    evidence_scope: scope,
    event_name: identityValue(classification, "event_name", env.GITHUB_EVENT_NAME),
    workflow: identityValue(classification, "workflow", env.GITHUB_WORKFLOW),
    run_id: identityValue(classification, "run_id", env.GITHUB_RUN_ID),
    run_attempt: identityValue(classification, "run_attempt", env.GITHUB_RUN_ATTEMPT),
    repository: identityValue(classification, "repository", env.GITHUB_REPOSITORY),
    pr_number: identityValue(classification, "pr_number", env.CHANGE_PR_NUMBER),
    base_ref: identityValue(classification, "base_ref", env.CHANGE_BASE_REF),
    head_ref: identityValue(classification, "head_ref", env.CHANGE_HEAD_REF),
    base_sha: identityValue(classification, "base_sha", env.CHANGE_BASE_SHA),
    head_sha: identityValue(classification, "head_sha", env.CHANGE_HEAD_SHA),
    classification_status: status,
    overall_class: classificationAvailable ? classification.overall_class : null,
    outcomes: rows,
    unsafe_count: rows.filter((row) => row.comparison === "unsafe").length,
    indeterminate_count: rows.filter((row) => row.comparison === "indeterminate").length,
    generated_at: new Date().toISOString(),
  };
}

export function writeEvidenceDocument(document, outputPath) {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(document, null, 2)}\n`, "utf8");
}

function countComparison(document, comparison) {
  return document.outcomes.filter((outcome) => outcome.comparison === comparison).length;
}

export function appendEvidenceSummary(document, summaryPath) {
  const safe = countComparison(document, "safe");
  const notApplicable = countComparison(document, "not-applicable");
  const notCollected = countComparison(document, "not-collected");
  fs.appendFileSync(
    summaryPath,
    `\n## Change-skipping evidence (report-only)\n\n` +
      `**Scope:** \`${document.evidence_scope}\`  \n` +
      `**Classification status:** \`${document.classification_status}\`  \n` +
      `**Overall class:** \`${document.overall_class ?? "unavailable"}\`  \n\n` +
      `- Safe comparisons: ${safe}\n` +
      `- Unsafe predictions: ${document.unsafe_count}\n` +
      `- Indeterminate comparisons: ${document.indeterminate_count}\n` +
      `- Not-applicable comparisons: ${notApplicable}\n` +
      `- Not-collected comparisons: ${notCollected}\n\n` +
      `No validation was skipped by this report. These comparisons are evidence for a future enforcement decision only.\n`,
    "utf8",
  );
}

export function runEvidenceWriterCli(argv = process.argv.slice(2), env = process.env) {
  const args = parseEvidenceCliArgs(argv);
  const loaded = loadClassification(args.classification);
  const document = createEvidenceDocument({
    classification: loaded.classification,
    classificationStatus: loaded.status,
    scope: args.scope,
    outcomes: args.outcomes,
    env,
  });
  writeEvidenceDocument(document, args.output);
  if (env.GITHUB_STEP_SUMMARY) {
    appendEvidenceSummary(document, env.GITHUB_STEP_SUMMARY);
  }
  return document;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    runEvidenceWriterCli();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
