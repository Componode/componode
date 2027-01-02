#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

function controlLane(lane, jobLane, reason) {
  return {
    lane,
    decision: "always-run",
    scope: "control",
    job_lane: jobLane,
    reason,
  };
}

function validationLane(lane, jobLane, reason) {
  return {
    lane,
    decision: "run",
    scope: "validation",
    job_lane: jobLane,
    reason,
  };
}

const FULL_LANE_DECISIONS = [
  controlLane("ci-config", "ci-config", "required workflow control plane"),
  controlLane("release-version-guard", "release-version-guard", "required release-version control"),
  controlLane("dependency-review", "dependency-review", "required dependency-review reporting"),
  controlLane("aggregate-checks", null, "required aggregate check reporting"),
  {
    lane: "dependency-audit",
    decision: "independent",
    scope: "independent",
    job_lane: "static-build-docs",
    reason: "owned by the independent dependency-metadata audit policy",
  },
  validationLane("ci-topology-validation", "static-build-docs", "workflow topology is not docs output"),
  validationLane("ci-script-tests", "static-build-docs", "CI script tests are not docs output"),
  validationLane("static-lint", "static-build-docs", "docs class does not require lint"),
  validationLane("static-typecheck", "static-build-docs", "docs class does not require typecheck"),
  validationLane("dependency-build", "static-build-docs", "docs checks import workspace build output"),
  validationLane("docs-validation", "static-build-docs", "docs class must run generated docs checks"),
  validationLane("docs-build", "static-build-docs", "docs class must build the docs site"),
  validationLane("unit-tests-docs-readers", "unit-tests", "docs class keeps tests that read docs"),
  validationLane("unit-tests-other", "unit-tests", "other unit tests do not read docs surfaces"),
  validationLane("backend-integration", "backend-integration", "docs class cannot affect backend integration behavior"),
  validationLane("e2e-desktop", "e2e-desktop", "docs class cannot affect browser behavior"),
  validationLane("e2e-browser-smoke", "e2e-browser-smoke", "docs class cannot affect browser behavior"),
  validationLane("codeql-javascript-typescript", "codeql-javascript-typescript", "docs class has no JavaScript or TypeScript code change"),
  validationLane("codeql-actions", "codeql-actions", "docs class has no GitHub Actions change"),
];

function usage() {
  return "usage: node scripts/ci/write-change-classification-bootstrap.mjs --event-name <event> [--output <path>]";
}

export function parseBootstrapCliArgs(argv) {
  const values = {};
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    const value = argv[index + 1];
    if (!["--event-name", "--output"].includes(key) || !value || value.startsWith("--")) {
      throw new Error(usage());
    }
    values[key.slice(2).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = value;
  }
  if (!values.eventName) throw new Error(usage());
  return values;
}

function stringOrNull(value) {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function parsePrNumber(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}

export function createBootstrapClassificationDocument({ eventName, env = {} }) {
  if (!eventName) {
    throw new Error("eventName is required");
  }
  const isPullRequest = eventName === "pull_request";
  return {
    schema_version: 1,
    kind: "change-classification",
    enforcement_mode: "report-only",
    event_name: eventName,
    workflow: env.GITHUB_WORKFLOW ?? "local",
    run_id: env.GITHUB_RUN_ID ?? "local",
    run_attempt: env.GITHUB_RUN_ATTEMPT ?? "local",
    repository: env.GITHUB_REPOSITORY ?? "local",
    pr_number: parsePrNumber(env.CHANGE_PR_NUMBER),
    base_ref: stringOrNull(env.CHANGE_BASE_REF),
    head_ref: stringOrNull(env.CHANGE_HEAD_REF),
    base_sha: stringOrNull(env.CHANGE_BASE_SHA),
    head_sha: stringOrNull(env.CHANGE_HEAD_SHA),
    classifier_source: isPullRequest ? "base-unavailable" : "not-pull-request",
    diff_status: isPullRequest ? "unavailable" : "not-applicable",
    overall_class: "full",
    reason: isPullRequest ? "base-classifier-unavailable" : "non-pull-request-event",
    files: [],
    lane_decisions: FULL_LANE_DECISIONS.map((decision) => ({ ...decision })),
    generated_at: new Date().toISOString(),
  };
}

export function writeJsonDocument(document, outputPath) {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(document, null, 2)}\n`, "utf8");
}

function countBy(values) {
  const counts = new Map();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts.entries()].sort(([left], [right]) => left.localeCompare(right));
}

export function appendClassificationSummary(document, summaryPath) {
  const decisionCounts = countBy(document.lane_decisions.map((decision) => decision.decision));
  const decisionRows = decisionCounts.map(([name, count]) => `| ${name} | ${count} |`).join("\n");
  fs.appendFileSync(
    summaryPath,
    `\n## Change classification (report-only)\n\n` +
      `**Overall class:** \`${document.overall_class}\`  \n` +
      `**Reason:** \`${document.reason}\`  \n` +
      `**Classifier source:** \`${document.classifier_source}\`  \n\n` +
      `| File class | Count |\n| --- | ---: |\n| unavailable | 0 |\n\n` +
      `| Predicted lane decision | Count |\n| --- | ---: |\n${decisionRows}\n\n` +
      `No validation was skipped by this report. Report-only evidence is being collected before any enforcement decision.\n`,
    "utf8",
  );
}

export function runBootstrapCli(argv = process.argv.slice(2), env = process.env) {
  const args = parseBootstrapCliArgs(argv);
  const document = createBootstrapClassificationDocument({ eventName: args.eventName, env });
  if (args.output) {
    writeJsonDocument(document, args.output);
  } else {
    console.log(JSON.stringify(document, null, 2));
  }
  if (env.GITHUB_STEP_SUMMARY) {
    appendClassificationSummary(document, env.GITHUB_STEP_SUMMARY);
  }
  return document;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    runBootstrapCli();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
