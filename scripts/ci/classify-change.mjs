#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const INERT_PREFIXES = [
  "researches/",
  "specs/",
  ".specify/",
  ".agents/",
  ".claude/",
  ".devin/",
  ".changeset/",
];

const INERT_FILES = new Set(["AGENTS.md", "CLAUDE.md", "LICENSE", ".gitignore"]);
const DOCS_PREFIXES = ["docs/", "docs-site/"];
const DOCS_FILES = new Set([".env.example", "docker-compose.yml"]);
const CLASSES = new Set(["inert", "docs", "full"]);

function controlLane(lane, jobLane, reason) {
  return {
    lane,
    scope: "control",
    job_lane: jobLane,
    reason,
    decisions: { inert: "always-run", docs: "always-run", full: "always-run" },
  };
}

function validationLane(lane, jobLane, docsDecision, reason) {
  return {
    lane,
    scope: "validation",
    job_lane: jobLane,
    reason,
    decisions: { inert: "skip", docs: docsDecision, full: "run" },
  };
}

const LANE_DEFINITIONS = [
  controlLane("ci-config", "ci-config", "required workflow control plane"),
  controlLane("release-version-guard", "release-version-guard", "required release-version control"),
  controlLane("dependency-review", "dependency-review", "required dependency-review reporting"),
  controlLane("aggregate-checks", null, "required aggregate check reporting"),
  {
    lane: "dependency-audit",
    scope: "independent",
    job_lane: "static-build-docs",
    reason: "owned by the independent dependency-metadata audit policy",
    decisions: { inert: "independent", docs: "independent", full: "independent" },
  },
  validationLane("ci-topology-validation", "static-build-docs", "skip", "workflow topology is not docs output"),
  validationLane("ci-script-tests", "static-build-docs", "skip", "CI script tests are not docs output"),
  validationLane("static-lint", "static-build-docs", "skip", "docs class does not require lint"),
  validationLane("static-typecheck", "static-build-docs", "skip", "docs class does not require typecheck"),
  validationLane("dependency-build", "static-build-docs", "run", "docs checks import workspace build output"),
  validationLane("docs-validation", "static-build-docs", "run", "docs class must run generated docs checks"),
  validationLane("docs-build", "static-build-docs", "run", "docs class must build the docs site"),
  validationLane("unit-tests-docs-readers", "unit-tests", "run", "docs class keeps tests that read docs"),
  validationLane("unit-tests-other", "unit-tests", "skip", "other unit tests do not read docs surfaces"),
  validationLane("backend-integration", "backend-integration", "skip", "docs class cannot affect backend integration behavior"),
  validationLane("e2e-desktop", "e2e-desktop", "skip", "docs class cannot affect browser behavior"),
  validationLane("e2e-browser-smoke", "e2e-browser-smoke", "skip", "docs class cannot affect browser behavior"),
  validationLane("codeql-javascript-typescript", "codeql-javascript-typescript", "skip", "docs class has no JavaScript or TypeScript code change"),
  validationLane("codeql-actions", "codeql-actions", "skip", "docs class has no GitHub Actions change"),
];

export function normalizePath(file) {
  let normalized = String(file ?? "").replace(/\\/g, "/");
  while (normalized.startsWith("./")) {
    normalized = normalized.slice(2);
  }
  return normalized;
}

export function classifyPath(file) {
  if (typeof file !== "string" || file.length === 0) {
    return {
      path: typeof file === "string" ? file : String(file ?? ""),
      class: "full",
      rule: "invalid-path",
    };
  }

  const normalized = normalizePath(file);
  if (INERT_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return { path: normalized, class: "inert", rule: "inert-prefix" };
  }
  if (INERT_FILES.has(normalized)) {
    return { path: normalized, class: "inert", rule: "inert-file" };
  }
  if (DOCS_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return { path: normalized, class: "docs", rule: "docs-prefix" };
  }
  if (DOCS_FILES.has(normalized)) {
    return { path: normalized, class: "docs", rule: "docs-file" };
  }
  if (/^[^/]+\.md$/.test(normalized)) {
    return { path: normalized, class: "docs", rule: "root-markdown" };
  }
  return { path: normalized, class: "full", rule: "unmatched-full" };
}

export function classifyChangedFiles(changedFiles) {
  if (!Array.isArray(changedFiles)) {
    return {
      overallClass: "full",
      reason: "diff-unavailable",
      files: [],
    };
  }
  if (changedFiles.length === 0) {
    return {
      overallClass: "full",
      reason: "empty-diff-unavailable",
      files: [],
    };
  }

  const files = changedFiles.map(classifyPath);
  if (files.some((file) => file.class === "full")) {
    return { overallClass: "full", reason: "full-validation-path", files };
  }
  if (files.some((file) => file.class === "docs")) {
    return { overallClass: "docs", reason: "docs-surface-changed", files };
  }
  return { overallClass: "inert", reason: "inert-only", files };
}

export function buildLaneDecisions(overallClass) {
  const classification = CLASSES.has(overallClass) ? overallClass : "full";
  return LANE_DEFINITIONS.map((definition) => ({
    lane: definition.lane,
    decision: definition.decisions[classification],
    scope: definition.scope,
    job_lane: definition.job_lane,
    reason: definition.reason,
  }));
}

export function buildDiffArgs(baseSha, headSha) {
  return ["diff", "--no-renames", "--name-only", `${baseSha}...${headSha}`];
}

function stringOrNull(value) {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function parsePrNumber(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}

function resolveOverallClassification({ eventName, changedFiles, diffStatus, reason }) {
  if (eventName !== "pull_request") {
    return {
      overallClass: "full",
      reason: "non-pull-request-event",
      files: [],
    };
  }
  if (diffStatus !== "ok") {
    return {
      overallClass: "full",
      reason: reason ?? "diff-unavailable",
      files: [],
    };
  }
  return classifyChangedFiles(changedFiles);
}

export function createClassificationDocument({
  eventName,
  changedFiles = null,
  classifierSource,
  diffStatus,
  reason,
  env = {},
  baseSha,
  headSha,
  baseRef,
  headRef,
} = {}) {
  if (!eventName) {
    throw new Error("eventName is required");
  }
  const isPullRequest = eventName === "pull_request";
  const effectiveDiffStatus = isPullRequest
    ? diffStatus ?? (Array.isArray(changedFiles) ? "ok" : "unavailable")
    : "not-applicable";
  const aggregate = resolveOverallClassification({
    eventName,
    changedFiles,
    diffStatus: effectiveDiffStatus,
    reason,
  });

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
    base_ref: stringOrNull(baseRef ?? env.CHANGE_BASE_REF),
    head_ref: stringOrNull(headRef ?? env.CHANGE_HEAD_REF),
    base_sha: stringOrNull(baseSha ?? env.CHANGE_BASE_SHA),
    head_sha: stringOrNull(headSha ?? env.CHANGE_HEAD_SHA),
    classifier_source: isPullRequest
      ? classifierSource ?? env.CHANGE_CLASSIFIER_SOURCE ?? "local"
      : "not-pull-request",
    diff_status: effectiveDiffStatus,
    overall_class: aggregate.overallClass,
    reason: aggregate.reason,
    files: aggregate.files,
    lane_decisions: buildLaneDecisions(aggregate.overallClass),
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
  const classCounts = countBy(document.files.map((file) => file.class));
  const decisionCounts = countBy(document.lane_decisions.map((decision) => decision.decision));
  const classRows = classCounts.length > 0
    ? classCounts.map(([name, count]) => `| ${name} | ${count} |`).join("\n")
    : "| unavailable | 0 |";
  const decisionRows = decisionCounts.map(([name, count]) => `| ${name} | ${count} |`).join("\n");
  fs.appendFileSync(
    summaryPath,
    `\n## Change classification (report-only)\n\n` +
      `**Overall class:** \`${document.overall_class}\`  \n` +
      `**Reason:** \`${document.reason}\`  \n` +
      `**Classifier source:** \`${document.classifier_source}\`  \n\n` +
      `| File class | Count |\n| --- | ---: |\n${classRows}\n\n` +
      `| Predicted lane decision | Count |\n| --- | ---: |\n${decisionRows}\n\n` +
      `No validation was skipped by this report. Report-only evidence is being collected before any enforcement decision.\n`,
    "utf8",
  );
}

function usage() {
  return "usage: node scripts/ci/classify-change.mjs --event-name <event> [--base-sha <sha> --head-sha <sha>] [--output <path>]";
}

export function parseCliArgs(argv) {
  const values = {};
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    const value = argv[index + 1];
    if (!["--event-name", "--base-sha", "--head-sha", "--output"].includes(key) || !value || value.startsWith("--")) {
      throw new Error(usage());
    }
    values[key.slice(2).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = value;
  }
  if (!values.eventName) throw new Error(usage());
  if (values.eventName === "pull_request") {
    for (const key of ["baseSha", "headSha"]) {
      if (!/^[0-9a-f]{40}$/i.test(values[key] ?? "")) {
        throw new Error(`${usage()}; pull_request requires full base/head SHAs`);
      }
    }
  }
  return values;
}

function changedFilesForPullRequest(baseSha, headSha) {
  const output = execFileSync("git", buildDiffArgs(baseSha, headSha), {
    cwd: process.cwd(),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return output.split(/\r?\n/).filter((line) => line.length > 0);
}

function classifyChangeFromArgs(args, env) {
  let changedFiles = null;
  let diffStatus = "not-applicable";
  if (args.eventName === "pull_request") {
    diffStatus = "ok";
    try {
      changedFiles = changedFilesForPullRequest(args.baseSha, args.headSha);
    } catch {
      changedFiles = null;
      diffStatus = "unavailable";
    }
  }
  return createClassificationDocument({
    eventName: args.eventName,
    changedFiles,
    diffStatus,
    env,
    baseSha: args.baseSha,
    headSha: args.headSha,
  });
}

export function classifyChange(argv = process.argv.slice(2), env = process.env) {
  return classifyChangeFromArgs(parseCliArgs(argv), env);
}

export function runClassificationCli(argv = process.argv.slice(2), env = process.env) {
  const args = parseCliArgs(argv);
  const document = classifyChangeFromArgs(args, env);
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
    runClassificationCli();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
