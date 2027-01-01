#!/usr/bin/env node
import { execFileSync } from "node:child_process";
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
  if (condition) pass(message);
  else fail(message);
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
    env: step?.env ?? {},
    with: step?.with ?? {},
  }));
}

function allRunText(job) {
  return stepTexts(job).map((step) => step.run).join("\n");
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

function validateShardConfig() {
  const configPath = ".github/ci/playwright-desktop-shards.json";
  if (!fs.existsSync(path.join(root, configPath))) {
    fail(`${configPath} exists`);
    return null;
  }
  pass(`${configPath} exists`);
  try {
    const config = JSON.parse(readText(configPath));
    const count = config.desktopShardCount;
    check(Number.isInteger(count) && count > 0, "desktopShardCount is a positive integer");
    if (count !== 3) {
      warnings.push(`desktopShardCount is ${count}; initial ADR-135 implementation expects 3`);
    }
    return Number.isInteger(count) && count > 0 ? count : null;
  } catch (error) {
    fail(`${configPath} parses as JSON (${error.message})`);
    return null;
  }
}

function validateMatrixGenerator(expectedCount) {
  const scriptPath = "scripts/ci/playwright-desktop-matrix.mjs";
  check(fs.existsSync(path.join(root, scriptPath)), `${scriptPath} exists`);
  if (!fs.existsSync(path.join(root, scriptPath)) || expectedCount == null) return;

  let output;
  try {
    output = execFileSync(process.execPath, [scriptPath], { cwd: root, encoding: "utf8" });
    pass(`${scriptPath} executes successfully`);
  } catch (error) {
    fail(`${scriptPath} executes successfully (${error.message})`);
    return;
  }

  let matrix;
  try {
    matrix = JSON.parse(output);
    pass(`${scriptPath} emits parseable JSON`);
  } catch (error) {
    fail(`${scriptPath} emits parseable JSON (${error.message})`);
    return;
  }

  const include = matrix.include;
  check(Array.isArray(include), "desktop matrix output contains an include array");
  if (!Array.isArray(include)) return;
  check(include.length === expectedCount, `desktop matrix emits ${expectedCount} lanes`);
  check(
    include.every((entry) => Number.isInteger(entry.index) && entry.index >= 1 && entry.index <= expectedCount),
    "desktop matrix lane indexes are one-based and within count",
  );
  check(
    include.every((entry) => entry.count === expectedCount),
    "desktop matrix lanes share the centralized count",
  );
  check(
    new Set(include.map((entry) => entry.index)).size === include.length,
    "desktop matrix lane indexes are unique",
  );
}

function validateCiConfig(jobs) {
  const ciConfig = jobs["ci-config"];
  check(Boolean(ciConfig), "ci-config job exists");
  if (!ciConfig) return;
  check(
    ciConfig.outputs?.["playwright-desktop-matrix"] === "${{ steps.playwright-matrix.outputs.playwright-desktop-matrix }}",
    "ci-config exposes playwright-desktop-matrix output",
  );
  check(
    allRunText(ciConfig).includes("playwright-desktop-matrix.mjs"),
    "ci-config generates the desktop matrix with scripts/ci/playwright-desktop-matrix.mjs",
  );
}

function validateLaneTiming(jobId, jobs, expectedFragments) {
  const job = jobs[jobId];
  if (!job) return;
  const steps = stepTexts(job);
  const laneWrites = steps.filter((step) => step.run.includes("write-ci-timing.mjs"));
  check(laneWrites.length >= 2, `${jobId} writes image-build and total-lane timing JSON`);
  const runText = allRunText(job);
  for (const fragment of expectedFragments) {
    check(runText.includes(fragment), `${jobId} timing includes ${fragment}`);
  }
  const uploads = steps.filter((step) => step.uses.startsWith("actions/upload-artifact@"));
  check(uploads.length >= 2, `${jobId} uploads image-build and total-lane timing artifacts`);
  for (const upload of uploads) {
    check(upload.if.includes("!cancelled()"), `${jobId} timing artifact uploads do not run when cancelled`);
    check(upload.with?.["if-no-files-found"] === "error", `${jobId} missing timing artifact files fail the job`);
  }
}

function validateDesktopLane(jobs) {
  const job = jobs["e2e-desktop"];
  check(Boolean(job), "e2e-desktop job exists");
  if (!job) return;

  check(asArray(job.needs).includes("ci-config"), "e2e-desktop depends on ci-config");
  check(job.strategy?.["fail-fast"] === false, "e2e-desktop matrix uses fail-fast: false");
  check(
    String(job.strategy?.matrix ?? "").includes("fromJSON(needs.ci-config.outputs.playwright-desktop-matrix)"),
    "e2e-desktop matrix is generated from ci-config playwright output",
  );
  check(
    String(job.env?.PW_COMPOSE_PROJECT ?? "") === "componode-pw-desktop-${{ matrix.index }}",
    "e2e-desktop uses lane-specific compose project identity",
  );
  check(
    String(job.env?.PW_LANE_INDEX ?? "") === "${{ matrix.index }}",
    "e2e-desktop passes the shard index as PW_LANE_INDEX",
  );

  const runText = allRunText(job);
  check(runText.includes("pnpm e2e:debug"), "e2e-desktop runs through the workload orchestrator");
  check(runText.includes("--project=chromium-desktop"), "e2e-desktop explicitly selects chromium-desktop");
  check(runText.includes("playwright-desktop-shard-files.mjs"), "e2e-desktop resolves curated shard file filters with scripts/ci/playwright-desktop-shard-files.mjs");
  check(runText.includes("DESKTOP_FILES"), "e2e-desktop stores curated shard files in a shell array");
  check(runText.includes('"${DESKTOP_FILES[@]}"'), "e2e-desktop passes curated files as positional Playwright filters");
  check(!runText.includes("--shard"), "e2e-desktop does not use Playwright built-in sharding");
  check(!runText.includes("--project=firefox-smoke"), "e2e-desktop does not select firefox-smoke");
  check(!runText.includes("--project=webkit-smoke"), "e2e-desktop does not select webkit-smoke");
  for (const forbidden of ["--changed", "--related", "--sinceLastRun"]) {
    check(!runText.includes(forbidden), `e2e-desktop does not use selective-test flag ${forbidden}`);
  }
  const desktopPlaywrightStep = stepTexts(job).find((step) => step.run.includes("pnpm e2e:debug"));
  check(String(desktopPlaywrightStep?.env?.PW_PREBUILT_IMAGES ?? "") === "1", "e2e-desktop uses the verified prebuilt-image handoff");
  check(runText.includes("pnpm e2e:down"), "e2e-desktop tears down its lane workload");

  validateLaneTiming("e2e-desktop", jobs, [
    "e2e-desktop-shard-${{ matrix.index }}-image-build",
    "e2e-desktop-shard-${{ matrix.index }}",
  ]);
}

function validateSmokeLane(jobs) {
  const job = jobs["e2e-browser-smoke"];
  check(Boolean(job), "e2e-browser-smoke job exists");
  if (!job) return;

  check(!job.strategy?.matrix, "e2e-browser-smoke is a separate non-matrix lane");
  check(
    String(job.env?.PW_COMPOSE_PROJECT ?? "") === "componode-pw-smoke",
    "e2e-browser-smoke uses a distinct compose project identity",
  );
  check(Boolean(job.env?.PW_LANE_INDEX), "e2e-browser-smoke passes a deterministic PW_LANE_INDEX");
  check(
    String(job.env?.PW_LANE_INDEX ?? "") !== "${{ matrix.index }}",
    "e2e-browser-smoke lane index is independent of the desktop matrix",
  );

  const runText = allRunText(job);
  const playwrightStep = stepTexts(job).find((step) => step.run.includes("pnpm e2e:debug"));
  check(Boolean(playwrightStep), "e2e-browser-smoke runs through the workload orchestrator");
  if (playwrightStep) {
    check(playwrightStep.run.includes("--project=firefox-smoke"), "e2e-browser-smoke explicitly selects firefox-smoke");
    check(playwrightStep.run.includes("--project=webkit-smoke"), "e2e-browser-smoke explicitly selects webkit-smoke");
    check(!playwrightStep.run.includes("--project=chromium-desktop"), "e2e-browser-smoke does not select chromium-desktop");
    check(!playwrightStep.run.includes("--shard"), "e2e-browser-smoke does not shard");
    check(!playwrightStep.run.includes("--grep"), "e2e-browser-smoke does not alter smoke grep selection");
  }
  check(String(playwrightStep?.env?.PW_PREBUILT_IMAGES ?? "") === "1", "e2e-browser-smoke uses the verified prebuilt-image handoff");
  check(runText.includes("pnpm e2e:down"), "e2e-browser-smoke tears down its lane workload");

  validateLaneTiming("e2e-browser-smoke", jobs, [
    "e2e-browser-smoke-image-build",
    "e2e-browser-smoke",
  ]);
}

function validateAggregate(jobs) {
  const job = jobs.e2e;
  check(Boolean(job), "aggregate e2e job exists");
  if (!job) return;

  check(String(job.if ?? "").includes("always()"), "aggregate e2e runs with if: always()");
  const needs = asArray(job.needs);
  for (const needed of ["ci-config", "e2e-desktop", "e2e-browser-smoke"]) {
    check(needs.includes(needed), `aggregate e2e needs ${needed}`);
    check(
      allRunText(job).includes(`needs.${needed}.result`),
      `aggregate e2e evaluates needs.${needed}.result`,
    );
  }
  const runText = allRunText(job);
  check(runText.includes("evaluate-check.mjs"), "aggregate e2e uses the fail-closed dependency evaluator");
  check(!runText.includes("pnpm e2e"), "aggregate e2e does not execute browser tests directly");
  check(!runText.includes("playwright test"), "aggregate e2e does not invoke Playwright directly");
  check(String(job.env?.CI_TIMING_LANE ?? "") === "aggregate-e2e", "aggregate e2e writes aggregate-e2e timing evidence");
}


function collectPlaywrightSpecInventory() {
  const base = path.join(root, "playwright", "tests");
  const files = [];
  function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(absolute);
      else if (entry.isFile() && entry.name.endsWith(".spec.ts")) {
        files.push(path.relative(path.join(root, "playwright"), absolute).split(path.sep).join("/"));
      }
    }
  }
  walk(base);
  return files.sort();
}

function validateCuratedShardCoverage(expectedCount) {
  if (expectedCount == null) return;
  const scriptPath = "scripts/ci/playwright-desktop-shard-files.mjs";
  check(fs.existsSync(path.join(root, scriptPath)), `${scriptPath} exists`);
  if (!fs.existsSync(path.join(root, scriptPath))) return;

  const inventory = collectPlaywrightSpecInventory();
  check(inventory.length > 0, "playwright desktop spec inventory is discoverable");
  const assigned = [];
  for (let index = 1; index <= expectedCount; index += 1) {
    try {
      const output = execFileSync(process.execPath, [scriptPath, "--index", String(index), "--count", String(expectedCount)], {
        cwd: root,
        encoding: "utf8",
      });
      const files = output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      check(files.length > 0, `curated desktop shard ${index}/${expectedCount} is non-empty`);
      assigned.push(...files);
    } catch (error) {
      fail(`curated desktop shard resolver succeeds for ${index}/${expectedCount} (${error.message})`);
    }
  }

  const unique = new Set(assigned);
  check(assigned.length === unique.size, "curated desktop shards contain no duplicate spec assignments");
  const inventorySet = new Set(inventory);
  const missing = inventory.filter((file) => !unique.has(file));
  const extra = [...unique].filter((file) => !inventorySet.has(file));
  check(missing.length === 0, `curated desktop shards cover every spec file (${missing.length} missing)`);
  check(extra.length === 0, `curated desktop shards contain no files outside the spec inventory (${extra.length} extra)`);
  check(unique.size === inventorySet.size, "curated desktop shard union exactly matches the spec inventory");
}

function validateWorkflow(yaml) {
  let workflow;
  try {
    workflow = yaml.parse(readText(".github/workflows/ci.yml"));
    pass(".github/workflows/ci.yml parses as YAML");
  } catch (error) {
    fail(`.github/workflows/ci.yml parses as YAML (${error.message})`);
    return;
  }

  const jobs = workflow?.jobs ?? {};
  validateCiConfig(jobs);
  validateDesktopLane(jobs);
  validateSmokeLane(jobs);
  validateAggregate(jobs);

  const staticJob = jobs["static-build-docs"];
  check(Boolean(staticJob), "static-build-docs job exists");
  if (staticJob) {
    check(
      allRunText(staticJob).includes("validate-playwright-shard-config.mjs"),
      "static-build-docs runs validate-playwright-shard-config.mjs",
    );
  }

  const workflowText = readText(".github/workflows/ci.yml");
  check(
    !workflowText.includes("WALL_CLOCK") && !workflowText.includes("duration budget"),
    "workflow contains no wall-clock budget gate",
  );
  check(!workflowText.includes("type=registry"), "browser lanes do not use registry cache or image publication");
}

function validatePlaywrightConfig() {
  const config = readText("playwright/playwright.config.ts");
  check(/workers:\s*1/.test(config), "Playwright workers remain serial (workers: 1)");
  check(/fullyParallel:\s*false/.test(config), "Playwright fullyParallel remains false");
  check(/retries:\s*1/.test(config), "Playwright retry count remains 1");
  for (const project of ["chromium-desktop", "firefox-smoke", "webkit-smoke"]) {
    check(config.includes(`name: '${project}'`), `Playwright config retains ${project}`);
  }
  const firefoxBlock = config.match(/name: 'firefox-smoke'[\s\S]*?grep: \/@smoke\//);
  const webkitBlock = config.match(/name: 'webkit-smoke'[\s\S]*?grep: \/@smoke\//);
  check(Boolean(firefoxBlock), "firefox-smoke retains grep /@smoke/ selection");
  check(Boolean(webkitBlock), "webkit-smoke retains grep /@smoke/ selection");
}

function validateOrchestratorSource() {
  const env = readText("playwright/scripts/env.ts");
  check(env.includes("PW_COMPOSE_PROJECT"), "env.ts accepts PW_COMPOSE_PROJECT lane identity");
  check(env.includes("PW_LANE_INDEX"), "env.ts accepts PW_LANE_INDEX lane port input");

  const preflight = readText("playwright/scripts/preflight.ts");
  check(preflight.includes("env.composeProject"), "preflight checks the active compose project");
  check(!preflight.includes('assertComposeProject(env.composeProject);\n  assertEnvSafe') || preflight.includes("isWorkloadComposeProject"), "preflight uses guarded workload project validation");

  const compose = readText("playwright/scripts/compose.ts");
  check(compose.includes("PW_COMPOSE_PROJECT"), "compose.ts resolves lane project input");
  check(compose.includes("prune"), "compose.ts retains prune-operation refusal");

  const run = readText("playwright/scripts/run.ts");
  check(run.includes("PW_COMPOSE_PROJECT"), "run.ts passes active compose project identity");
}

const expectedCount = validateShardConfig();
validateMatrixGenerator(expectedCount);
validateCuratedShardCoverage(expectedCount);
const yaml = loadYaml();
if (yaml) validateWorkflow(yaml);
validatePlaywrightConfig();
validateOrchestratorSource();

for (const message of passes) console.log(`PASS ${message}`);
for (const message of warnings) console.warn(`WARN ${message}`);
for (const message of failures) console.error(`FAIL ${message}`);
if (failures.length) {
  console.error(`playwright shard config validation failed (${failures.length} finding${failures.length === 1 ? "" : "s"})`);
  process.exit(1);
}
console.log(`playwright shard config validation passed (${passes.length} checks)`);
