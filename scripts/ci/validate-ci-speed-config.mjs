#!/usr/bin/env node
import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const root = process.cwd();
const failures = [];
const passes = [];
const warnings = [];

function pass(message) {
  passes.push(message);
}

function fail(message) {
  failures.push(message);
}

function check(condition, message) {
  if (condition) {
    pass(message);
  } else {
    fail(message);
  }
}

function readText(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function asArray(value) {
  return Array.isArray(value) ? value : value == null ? [] : [value];
}

function stepTexts(job) {
  return asArray(job?.steps).map((step) => ({
    name: String(step?.name ?? ""),
    run: String(step?.run ?? ""),
    uses: String(step?.uses ?? ""),
    if: String(step?.if ?? ""),
    with: step?.with ?? {},
  }));
}

function allRunText(job) {
  return stepTexts(job)
    .map((step) => step.run)
    .join("\n");
}

function loadYaml() {
  try {
    const backendRequire = createRequire(path.join(root, "packages/backend/package.json"));
    return backendRequire("yaml");
  } catch (error) {
    fail(`backend yaml dependency is unavailable; run pnpm install first (${error.message})`);
    return null;
  }
}

function validateTriggers(workflow) {
  const on = workflow?.on ?? {};
  for (const event of ["push", "pull_request"]) {
    const branches = asArray(on[event]?.branches);
    check(
      branches.includes("main") && branches.includes("release/**") && !branches.includes("develop"),
      `CI ${event} trigger covers main and release/** without develop`,
    );
  }
}

function validateConcurrency(workflow) {
  const concurrency = workflow?.concurrency;
  check(Boolean(concurrency), "workflow-level concurrency block exists");
  if (!concurrency) return;

  const group = String(concurrency.group ?? "");
  const cancel = String(concurrency["cancel-in-progress"] ?? "").trim();
  check(
    group.includes("github.event_name == 'pull_request'") &&
      group.includes("github.event.pull_request.number") &&
      group.includes("github.run_id"),
    "concurrency group separates pull requests by PR number and other events by unique run id",
  );
  check(
    cancel === "${{ github.event_name == 'pull_request' }}",
    "cancel-in-progress is true only for pull_request events",
  );
  check(concurrency["cancel-in-progress"] !== true, "cancel-in-progress is not unconditional true");
}

function validateTimingJob(jobId, jobs, expectedLane) {
  const job = jobs?.[jobId];
  check(Boolean(job), `${jobId} job exists`);
  if (!job) return;

  const lane = String(job.env?.CI_TIMING_LANE ?? "");
  check(lane === expectedLane, `${jobId} uses stable timing lane ${expectedLane}`);

  const steps = stepTexts(job);
  const start = steps.find((step) => step.name === "Start CI timing");
  check(Boolean(start), `${jobId} captures CI timing start before validation work`);
  if (start) {
    check(
      start.run.includes("CI_TIMING_STARTED_AT") && start.run.includes("CI_TIMING_STARTED_EPOCH_MS"),
      `${jobId} start timing records ISO and epoch timestamps`,
    );
  }

  const write = steps.find((step) => step.run.includes("write-ci-timing.mjs"));
  check(Boolean(write), `${jobId} writes machine-readable CI timing JSON`);
  if (write) {
    check(write.if.includes("!cancelled()"), `${jobId} timing write runs after failure but not cancellation`);
    check(write.run.includes("${{ job.status }}"), `${jobId} timing write records job.status`);
  }

  const upload = steps.find((step) => step.uses.startsWith("actions/upload-artifact@"));
  check(Boolean(upload), `${jobId} uploads CI timing artifact`);
  if (upload) {
    check(
      upload.uses === "actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9",
      `${jobId} uses the SHA-pinned actions/upload-artifact v7.0.2`,
    );
    check(String(upload.with?.path ?? "").includes("ci-timing"), `${jobId} artifact path includes ci-timing`);
    check(upload.with?.["if-no-files-found"] === "error", `${jobId} missing timing artifact files fail the job`);
    check(upload.if.includes("!cancelled()"), `${jobId} timing upload runs after failure but not cancellation`);
  }
}

function validateWorkflow(workflow) {
  validateTriggers(workflow);
  validateConcurrency(workflow);

  const jobs = workflow?.jobs ?? {};
  const requiredJobs = ["ci-config", "static-build-docs", "unit-tests", "backend-integration", "check"];
  for (const jobId of requiredJobs) {
    check(Boolean(jobs[jobId]), `${jobId} job exists`);
  }

  const ciConfig = jobs["ci-config"];
  if (ciConfig) {
    check(
      ciConfig.outputs?.["backend-integration-matrix"] === "${{ steps.matrix.outputs.backend-integration-matrix }}",
      "ci-config exposes backend-integration-matrix output",
    );
    check(
      allRunText(ciConfig).includes("backend-integration-matrix.mjs"),
      "ci-config generates the matrix with scripts/ci/backend-integration-matrix.mjs",
    );
  }

  const staticJob = jobs["static-build-docs"];
  if (staticJob) {
    const runText = allRunText(staticJob);
    for (const expected of [
      "pnpm audit --prod --audit-level=high",
      "pnpm lint",
      "pnpm typecheck",
      "pnpm build",
      "docs:api:check",
      "docs:importers:check",
      "docs:schema:check",
      "docs:sidebar:check",
      "docs:oracle:check",
      "pnpm docs:build",
      "validate-ci-speed-config.mjs",
    ]) {
      check(runText.includes(expected), `static-build-docs retains ${expected}`);
    }
  }

  const unitJob = jobs["unit-tests"];
  if (unitJob) {
    check(allRunText(unitJob).includes("pnpm test:unit"), "unit-tests runs the root pnpm test:unit workload");
    check(!allRunText(unitJob).includes("vitest.integration.config.ts"), "unit-tests does not execute backend integration tests");
  }

  const backend = jobs["backend-integration"];
  if (backend) {
    check(asArray(backend.needs).includes("ci-config"), "backend-integration depends on ci-config");
    check(backend.strategy?.["fail-fast"] === false, "backend-integration matrix uses fail-fast: false");
    check(
      String(backend.strategy?.matrix ?? "").includes("fromJSON(needs.ci-config.outputs.backend-integration-matrix)"),
      "backend-integration matrix is generated from ci-config output",
    );
    const runText = allRunText(backend);
    check(runText.includes("vitest.integration.config.ts"), "backend-integration uses the integration Vitest config");
    check(
      runText.includes('--shard="${{ matrix.index }}/${{ matrix.count }}"'),
      "backend-integration passes matrix index/count to Vitest built-in sharding",
    );
    for (const forbidden of ["--changed", "--related", "--sinceLastRun"]) {
      check(!runText.includes(forbidden), `backend-integration does not use selective-test flag ${forbidden}`);
    }
  }

  const checkJob = jobs.check;
  if (checkJob) {
    check(String(checkJob.if ?? "").includes("always()"), "aggregate check runs with if: always()");
    const needs = asArray(checkJob.needs);
    for (const needed of ["ci-config", "static-build-docs", "unit-tests", "backend-integration"]) {
      check(needs.includes(needed), `aggregate check needs ${needed}`);
      check(
        allRunText(checkJob).includes(`needs.${needed}.result`),
        `aggregate check evaluates needs.${needed}.result`,
      );
    }
    check(allRunText(checkJob).includes("evaluate-check.mjs"), "aggregate check uses evaluate-check.mjs");
  }

  validateTimingJob("static-build-docs", jobs, "static-build-docs");
  validateTimingJob("unit-tests", jobs, "unit-tests");
  validateTimingJob("backend-integration", jobs, "backend-integration-shard-${{ matrix.index }}");
  validateTimingJob("check", jobs, "aggregate-check");

  const workflowText = JSON.stringify(workflow);
  check(
    !workflowText.includes("WALL_CLOCK") && !workflowText.includes("duration budget"),
    "workflow contains no wall-clock budget gate",
  );

  const e2e = jobs.e2e;
  check(Boolean(e2e), "e2e job remains present");
  if (e2e) {
    check(!e2e.strategy?.matrix, "e2e topology has no matrix in this slice");
    check(!allRunText(e2e).includes("--shard"), "e2e topology has no sharding in this slice");
  }
}

function readShardConfig() {
  const configPath = path.join(root, ".github/ci/backend-integration-shards.json");
  if (!fs.existsSync(configPath)) {
    fail(".github/ci/backend-integration-shards.json exists");
    return null;
  }
  pass(".github/ci/backend-integration-shards.json exists");
  try {
    const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
    const count = config.backendIntegrationShardCount;
    check(Number.isInteger(count) && count >= 6 && count <= 8, "backendIntegrationShardCount is an integer in the ADR-135 6..8 tuning boundary");
    if (count !== 6) {
      warnings.push(`backendIntegrationShardCount is ${count}; initial ADR-135 implementation expects 6`);
    }
    return Number.isInteger(count) ? count : null;
  } catch (error) {
    fail(`.github/ci/backend-integration-shards.json parses as JSON (${error.message})`);
    return null;
  }
}

function validateMatrixGenerator(expectedCount) {
  const scriptPath = path.join(root, "scripts/ci/backend-integration-matrix.mjs");
  check(fs.existsSync(scriptPath), "scripts/ci/backend-integration-matrix.mjs exists");
  if (!fs.existsSync(scriptPath) || expectedCount == null) return null;

  try {
    const output = execFileSync(process.execPath, [scriptPath], { cwd: root, encoding: "utf8" }).trim();
    const matrix = JSON.parse(output);
    const include = matrix.include;
    check(Array.isArray(include), "matrix generator emits an include array");
    if (!Array.isArray(include)) return null;
    check(include.length === expectedCount, `matrix generator emits exactly ${expectedCount} lanes`);
    const validEntries = include.every(
      (entry, offset) => entry.index === offset + 1 && entry.count === expectedCount,
    );
    check(validEntries, "matrix generator emits one-based indexes sharing the configured count");
    return include;
  } catch (error) {
    fail(`matrix generator executes and emits valid JSON (${error.message})`);
    return null;
  }
}

function collectIntegrationInventory() {
  const base = path.join(root, "packages/backend/test/integration");
  const files = [];
  function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(absolute);
      } else if (entry.isFile() && entry.name.endsWith(".test.ts")) {
        files.push(path.relative(path.join(root, "packages/backend"), absolute).split(path.sep).join("/"));
      }
    }
  }
  walk(base);
  return files.sort();
}

function validateShardCoverage(count) {
  if (count == null) return;
  const backendDir = path.join(root, "packages/backend");
  const inventory = collectIntegrationInventory();
  check(inventory.length > 0, "backend integration inventory is discoverable");

  const assigned = [];
  let executionFailed = false;
  const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
  for (let index = 1; index <= count; index += 1) {
    try {
      const output = execSync(
        `${pnpm} exec vitest list --config vitest.integration.config.ts --shard=${index}/${count} --filesOnly`,
        { cwd: backendDir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      );
      const files = output
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.endsWith(".test.ts"));
      assigned.push(...files);
    } catch (error) {
      executionFailed = true;
      fail(`vitest list succeeds for backend integration shard ${index}/${count} (${error.message})`);
    }
  }
  if (executionFailed) return;

  const unique = new Set(assigned);
  check(assigned.length === unique.size, "backend integration shards contain no duplicate test-file assignments");
  const missing = inventory.filter((file) => !unique.has(file));
  const extra = [...unique].filter((file) => !inventory.includes(file));
  check(missing.length === 0, `backend integration shards cover every inventoried test file (${missing.length} missing)`);
  check(extra.length === 0, `backend integration shards contain no files outside the inventory (${extra.length} extra)`);
  check(unique.size === inventory.length, "backend integration shard union exactly matches the integration inventory");
}

const yaml = loadYaml();
if (yaml) {
  try {
    const workflow = yaml.parse(readText(".github/workflows/ci.yml"));
    validateWorkflow(workflow);
  } catch (error) {
    fail(`.github/workflows/ci.yml parses as YAML (${error.message})`);
  }
}

const count = readShardConfig();
validateMatrixGenerator(count);
validateShardCoverage(count);

for (const message of passes) {
  console.log(`PASS: ${message}`);
}
for (const message of warnings) {
  console.log(`WARN: ${message}`);
}
if (failures.length > 0) {
  for (const message of failures) {
    console.error(`FAIL: ${message}`);
  }
  console.error(`ci speed validation failed: ${failures.length} problem(s)`);
  process.exit(1);
}
console.log(`ci speed validation passed (${passes.length} checks)`);
