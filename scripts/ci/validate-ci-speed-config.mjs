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
    env: step?.env ?? {},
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

  const upload = steps.find(
    (step) => step.uses.startsWith("actions/upload-artifact@") && String(step.with?.name ?? "").startsWith("ci-timing"),
  );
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

function classificationSignal(text) {
  return /change-classification|classify-change|overall_class|overall-class/.test(String(text ?? ""));
}

function validateReportOnlyClassification(workflow) {
  for (const scriptPath of [
    "scripts/ci/classify-change.mjs",
    "scripts/ci/write-change-classification-bootstrap.mjs",
    "scripts/ci/write-change-skipping-evidence.mjs",
  ]) {
    check(fs.existsSync(path.join(root, scriptPath)), `${scriptPath} exists`);
  }
  const classifierPath = path.join(root, "scripts/ci/classify-change.mjs");
  if (fs.existsSync(classifierPath)) {
    check(
      fs.readFileSync(classifierPath, "utf8").includes('"--no-renames"'),
      "classify-change.mjs retains --no-renames diff construction",
    );
  }

  const on = workflow?.on ?? {};
  check(
    !on.push?.paths,
    "CI push trigger has no workflow-level paths filter for report-only change classification",
  );
  check(
    !on.pull_request?.paths,
    "CI pull_request trigger has no workflow-level paths filter for report-only change classification",
  );

  const jobs = workflow?.jobs ?? {};
  const ciConfig = jobs["ci-config"];
  if (ciConfig) {
    const runText = allRunText(ciConfig);
    check(
      runText.includes("scripts/ci/classify-change.mjs"),
      "ci-config runs the report-only change classifier",
    );
    check(
      runText.includes("change-classification/classification.json"),
      "ci-config writes the change-classification JSON artifact payload",
    );
    check(
      runText.includes('git show "origin/${BASE_REF}:scripts/ci/classify-change.mjs"'),
      "ci-config executes the base-branch copy of the change classifier",
    );
    check(
      runText.includes('CHANGE_CLASSIFIER_SOURCE=base-branch node "$classifier"'),
      "ci-config labels successful classifier execution as base-branch sourced",
    );
    check(
      runText.includes("scripts/ci/write-change-classification-bootstrap.mjs"),
      "ci-config falls back to the constant bootstrap writer when the base classifier is unavailable",
    );
    check(
      runText.includes('git show "origin/${BASE_REF}:scripts/ci/write-change-classification-bootstrap.mjs"'),
      "ci-config extracts the base-branch bootstrap writer when available",
    );
    check(
      runText.includes('writer="$bootstrap"'),
      "ci-config prefers the extracted base-branch bootstrap writer over the checkout copy",
    );
    check(
      runText.includes('JSON.parse(require("node:fs").readFileSync(process.argv[1]'),
      "ci-config validates classifier output is parseable JSON before accepting it",
    );
    check(
      runText.includes("node scripts/ci/classify-change.mjs"),
      "ci-config directly invokes the checkout classifier for non-pull-request events",
    );
    check(
      runText.includes('if ! CHANGE_CLASSIFIER_SOURCE=base-branch node "$classifier"'),
      "ci-config treats extracted classifier execution failure as unavailable evidence instead of failing the job",
    );
    check(
      !runText.includes("Base-branch change classifier is unavailable"),
      "ci-config does not fail the job merely because first-implementation bootstrap evidence is required",
    );
    const outputKeys = Object.keys(ciConfig.outputs ?? {});
    check(
      !outputKeys.some((key) => key.includes("change") || key.includes("classification")),
      "ci-config does not expose executable change-classification outputs",
    );

    const upload = stepTexts(ciConfig).find(
      (step) => step.uses.startsWith("actions/upload-artifact@") && step.with?.name === "change-classification",
    );
    check(Boolean(upload), "ci-config uploads the change-classification artifact");
    if (upload) {
      check(
        upload.uses === "actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9",
        "change-classification upload uses the SHA-pinned actions/upload-artifact v7.0.2",
      );
      check(
        String(upload.with?.path ?? "").includes("change-classification/classification.json"),
        "change-classification upload path contains the classification JSON payload",
      );
      check(upload.with?.["if-no-files-found"] === "error", "missing change-classification artifact files fail the job");
      check(conditionIsAlways(upload.if), "change-classification upload runs with if: always() so cancellation does not silently omit evidence");
    }
  }

  for (const [jobId, job] of Object.entries(jobs)) {
    check(
      !classificationSignal(job?.if ?? ""),
      `${jobId} job condition does not consume change classification`,
    );
    check(
      !classificationSignal(JSON.stringify(job?.strategy?.matrix ?? "")),
      `${jobId} matrix does not consume change classification`,
    );
    for (const step of stepTexts(job)) {
      check(
        !classificationSignal(step.if),
        `${jobId}/${step.name || "unnamed"} step condition does not consume change classification`,
      );
    }
  }
}

function conditionIsAlways(value) {
  const normalized = String(value ?? "").trim();
  return normalized === "always()" || normalized === "${{ always() }}";
}

function validateAggregateChangeEvidence(jobs, jobId, scope, outcomeLanes) {
  const job = jobs?.[jobId];
  check(Boolean(job), `aggregate ${jobId} exists for ${scope} change-skipping evidence`);
  if (!job) return;

  const steps = asArray(job.steps);
  const evaluateIndex = steps.findIndex((step) => String(step?.run ?? "").includes("evaluate-check.mjs"));
  const downloadIndex = steps.findIndex(
    (step) => String(step?.uses ?? "").startsWith("actions/download-artifact@") && step?.with?.name === "change-classification",
  );
  const writeIndex = steps.findIndex((step) => String(step?.run ?? "").includes("write-change-skipping-evidence.mjs"));
  const artifactName = `change-skipping-evidence-${scope}`;
  const uploadIndex = steps.findIndex(
    (step) => String(step?.uses ?? "").startsWith("actions/upload-artifact@") && step?.with?.name === artifactName,
  );

  check(evaluateIndex >= 0, `aggregate ${jobId} evaluates required results before evidence handling`);
  check(downloadIndex >= 0, `aggregate ${jobId} downloads the change-classification artifact`);
  check(writeIndex >= 0, `aggregate ${jobId} writes ${scope} change-skipping evidence`);
  check(uploadIndex >= 0, `aggregate ${jobId} uploads ${artifactName}`);
  if (evaluateIndex >= 0 && downloadIndex >= 0) {
    check(evaluateIndex < downloadIndex, `aggregate ${jobId} preserves fail-closed evaluation before classification download`);
  }
  if (downloadIndex >= 0 && writeIndex >= 0) {
    check(downloadIndex < writeIndex, `aggregate ${jobId} downloads classification before writing evidence`);
  }
  if (writeIndex >= 0 && uploadIndex >= 0) {
    check(writeIndex < uploadIndex, `aggregate ${jobId} writes evidence before uploading it`);
  }

  if (downloadIndex >= 0) {
    const download = steps[downloadIndex];
    check(
      download.uses === "actions/download-artifact@37930b1c2abaa49bbe596cd826c3c89aef350131",
      `aggregate ${jobId} classification download uses SHA-pinned actions/download-artifact v7.0.0`,
    );
    check(conditionIsAlways(download.if), `aggregate ${jobId} classification download runs with if: always()`);
    check(
      download["continue-on-error"] === true || String(download["continue-on-error"] ?? "") === "true",
      `aggregate ${jobId} classification download failure does not suppress explicit missing-classification evidence`,
    );
    check(
      String(download.with?.path ?? "").includes("change-classification-download"),
      `aggregate ${jobId} downloads classification into a dedicated evidence input directory`,
    );
  }

  if (writeIndex >= 0) {
    const write = steps[writeIndex];
    const run = String(write.run ?? "");
    check(conditionIsAlways(write.if), `aggregate ${jobId} evidence write runs with if: always()`);
    check(run.includes("--scope " + scope), `aggregate ${jobId} evidence writer receives --scope ${scope}`);
    check(
      run.includes("change-classification-download/classification.json"),
      `aggregate ${jobId} evidence writer reads the downloaded classification JSON`,
    );
    check(
      run.includes(`change-evidence/${scope}.json`),
      `aggregate ${jobId} evidence writer writes change-evidence/${scope}.json`,
    );
    for (const lane of outcomeLanes) {
      const needle = `--outcome ${lane}="\${{ needs.${lane}.result }}"`;
      check(run.includes(needle), `aggregate ${jobId} evidence writer receives explicit needs.${lane}.result`);
    }
    const env = write.env ?? {};
    const expectedEnv = {
      CHANGE_PR_NUMBER: "github.event.pull_request.number",
      CHANGE_BASE_REF: "github.event.pull_request.base.ref",
      CHANGE_HEAD_REF: "github.event.pull_request.head.ref",
      CHANGE_BASE_SHA: "github.event.pull_request.base.sha",
      CHANGE_HEAD_SHA: "github.event.pull_request.head.sha",
    };
    for (const [key, expression] of Object.entries(expectedEnv)) {
      check(
        String(env[key] ?? "").includes(expression),
        `aggregate ${jobId} evidence writer receives ${key} fallback identity`,
      );
    }
  }

  if (uploadIndex >= 0) {
    const upload = steps[uploadIndex];
    check(conditionIsAlways(upload.if), `aggregate ${jobId} evidence upload runs with if: always()`);
    check(
      upload.uses === "actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9",
      `aggregate ${jobId} evidence upload uses SHA-pinned actions/upload-artifact v7.0.2`,
    );
    check(
      String(upload.with?.path ?? "").includes(`change-evidence/${scope}.json`),
      `aggregate ${jobId} evidence upload path contains change-evidence/${scope}.json`,
    );
    check(upload.with?.["if-no-files-found"] === "error", `aggregate ${jobId} missing evidence file fails the upload`);
  }
}

function validateWorkflow(workflow) {
  validateTriggers(workflow);
  validateConcurrency(workflow);

  const jobs = workflow?.jobs ?? {};
  const requiredJobs = ["ci-config", "release-version-guard", "static-build-docs", "unit-tests", "backend-integration", "check"];
  for (const jobId of requiredJobs) {
    check(Boolean(jobs[jobId]), `${jobId} job exists`);
  }
  for (const [jobId, job] of Object.entries(jobs)) {
    check(job?.["timeout-minutes"] === 15, `${jobId} has timeout-minutes: 15`);
  }

  const ciConfig = jobs["ci-config"];
  if (ciConfig) {
    check(
      ciConfig.outputs?.["backend-integration-matrix"] === "${{ steps.matrix.outputs.backend-integration-matrix }}",
      "ci-config exposes backend-integration-matrix output",
    );
    check(
      ciConfig.outputs?.["dependency-audit-required"] === "${{ steps.dependency-audit.outputs.required }}",
      "ci-config exposes dependency-audit-required output",
    );
    check(
      stepTexts(ciConfig).some((step) => step.uses.startsWith("actions/checkout@") && String(step.with?.["fetch-depth"] ?? "") === "0"),
      "ci-config checks out sufficient history for pull-request dependency diffs",
    );
    check(
      allRunText(ciConfig).includes("backend-integration-matrix.mjs"),
      "ci-config generates the matrix with scripts/ci/backend-integration-matrix.mjs",
    );
    const ciConfigRunText = allRunText(ciConfig);
    check(
      ciConfigRunText.includes("detect-dependency-metadata-changes.mjs"),
      "ci-config runs the dependency metadata change detector",
    );
    check(
      ciConfigRunText.includes("BASE_REF") && JSON.stringify(ciConfig).includes("github.event.pull_request.base.ref"),
      "ci-config receives the pull-request base branch ref",
    );
    check(
      ciConfigRunText.includes('git show "origin/${base_ref}:scripts/ci/detect-dependency-metadata-changes.mjs"'),
      "ci-config extracts the dependency classifier from the base branch",
    );
    check(
      ciConfigRunText.includes("base-classifier-unavailable"),
      "ci-config fails closed to audit when the base classifier is unavailable",
    );
    check(
      ciConfigRunText.includes('node "$detector"'),
      "ci-config executes the resolved classifier path rather than trusting the pull-request script directly",
    );
    check(
      ciConfigRunText.includes("mktemp --suffix=.mjs"),
      "ci-config temporary classifier path preserves ESM .mjs semantics",
    );
  }

  validateReportOnlyClassification(workflow);


  const versionGuard = jobs["release-version-guard"];
  if (versionGuard) {
    check(
      versionGuard.permissions?.contents === "read",
      "release-version-guard declares explicit contents: read permission",
    );
    const runText = allRunText(versionGuard);
    check(
      runText.includes("validate-product-version-guard.mjs"),
      "release-version-guard runs the product-version guard helper",
    );
    const guardText = JSON.stringify(versionGuard);
    for (const expected of ["BASE_SHA", "HEAD_SHA", "PR_AUTHOR", "HEAD_REF", "EVENT_NAME"]) {
      check(guardText.includes(expected), `release-version-guard passes ${expected}`);
    }
  }

  const staticJob = jobs["static-build-docs"];
  if (staticJob) {
    check(asArray(staticJob.needs).includes("ci-config"), "static-build-docs depends on ci-config for audit gating");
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
      "validate-quick-wins-config.mjs",
      "validate-release-inputs.mjs",
      "validate-release-safety-config.mjs",
      "validate-trunk-release-config.sh",
      "pnpm test:ci-scripts",
    ]) {
      check(runText.includes(expected), `static-build-docs retains ${expected}`);
    }
    const auditStep = stepTexts(staticJob).find((step) => step.run.trim() === "pnpm audit --prod --audit-level=high");
    check(Boolean(auditStep), "static-build-docs has a discrete production audit step");
    if (auditStep) {
      check(
        auditStep.if.includes("needs.ci-config.outputs.dependency-audit-required == 'true'"),
        "static-build-docs production audit runs only when dependency metadata changed or the event is not a pull request",
      );
    }
  }

  const unitJob = jobs["unit-tests"];
  if (unitJob) {
    const runText = allRunText(unitJob);
    check(runText.includes("pnpm test:unit"), "unit-tests runs the root pnpm test:unit workload");
    check(
      runText.includes("vitest run --config vitest.config.ts test/contract test/perf"),
      "unit-tests runs backend contract and opt-in performance residual files",
    );
    check(!runText.includes("vitest.integration.config.ts"), "unit-tests does not execute backend integration tests");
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
    const helperPath = "packages/backend/test/helpers/testcontainers.ts";
    const contextPath = "packages/backend/test/helpers/testcontainers-template-context.ts";
    const globalSetupPath = "packages/backend/test/helpers/testcontainers-global-setup.ts";
    const helperSource = readText(helperPath);
    const contextSource = readText(contextPath);
    const globalSetupSource = readText(globalSetupPath);
    const imageMatch = contextSource.match(/TEST_DB_IMAGE\s*=\s*"([^"]+)"/);
    check(Boolean(imageMatch), `${contextPath} declares the shared Testcontainers PostgreSQL image reference`);
    const testcontainersImage = imageMatch?.[1] ?? "";
    check(
      /^postgres:\d+(\.\d+)*(-[a-z0-9]+)?$/.test(testcontainersImage),
      `${contextPath} PostgreSQL image is an explicit immutable-looking tag (got: ${testcontainersImage || "none"})`,
    );
    check(helperSource.includes("TEST_DB_IMAGE"), `${helperPath} uses the shared TEST_DB_IMAGE constant`);
    check(globalSetupSource.includes("TEST_DB_IMAGE"), `${globalSetupPath} uses the shared TEST_DB_IMAGE constant`);
    for (const directContainerPath of [
      "packages/backend/test/integration/component-group-membership.test.ts",
      "packages/backend/test/integration/purl-identity.test.ts",
    ]) {
      const directContainerSource = readText(directContainerPath);
      check(
        directContainerSource.includes(`"${testcontainersImage}"`),
        `${directContainerPath} direct-container PostgreSQL image matches the shared TEST_DB_IMAGE tag`,
      );
    }
    const postgresPullNeedle = `docker pull ${testcontainersImage}`;
    const vitestNeedle = "vitest run --config vitest.integration.config.ts";
    check(runText.includes(vitestNeedle), "backend-integration uses the integration Vitest config");
    check(
      runText.includes(postgresPullNeedle),
      `backend-integration explicitly pulls the shared Testcontainers PostgreSQL image declared in ${contextPath}`,
    );
    if (runText.includes(postgresPullNeedle) && runText.includes(vitestNeedle)) {
      check(
        runText.indexOf(postgresPullNeedle) < runText.indexOf(vitestNeedle),
        "backend-integration pulls PostgreSQL before starting integration tests",
      );
    }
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
    for (const needed of ["ci-config", "release-version-guard", "static-build-docs", "unit-tests", "backend-integration"]) {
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
  validateTimingJob("e2e", jobs, "aggregate-e2e");

  const workflowText = JSON.stringify(workflow);
  check(
    !workflowText.includes("WALL_CLOCK") && !workflowText.includes("duration budget"),
    "workflow contains no wall-clock budget gate",
  );

  const e2e = jobs.e2e;
  check(Boolean(e2e), "aggregate e2e job remains present");
  if (e2e) {
    check(String(e2e.if ?? "").includes("always()"), "aggregate e2e runs with if: always()");
    for (const needed of ["ci-config", "e2e-desktop", "e2e-browser-smoke"]) {
      check(asArray(e2e.needs).includes(needed), `aggregate e2e needs ${needed}`);
    }
    check(allRunText(e2e).includes("evaluate-check.mjs"), "aggregate e2e uses evaluate-check.mjs");
    check(!allRunText(e2e).includes("pnpm e2e"), "aggregate e2e does not execute browser tests directly");
  }

  validateAggregateChangeEvidence(jobs, "check", "check", [
    "ci-config",
    "release-version-guard",
    "static-build-docs",
    "unit-tests",
    "backend-integration",
  ]);
  validateAggregateChangeEvidence(jobs, "e2e", "e2e", [
    "ci-config",
    "e2e-desktop",
    "e2e-browser-smoke",
  ]);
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

function collectBackendTestInventory() {
  const backendDir = path.join(root, "packages/backend");
  const base = path.join(backendDir, "test");
  const files = [];
  function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(absolute);
      } else if (entry.isFile() && entry.name.endsWith(".test.ts")) {
        files.push(path.relative(backendDir, absolute).split(path.sep).join("/"));
      }
    }
  }
  walk(base);
  return files.sort();
}

function listVitestFiles(backendDir, config, { shard, filters = [] } = {}) {
  const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
  const shardArgument = shard ? ` --shard=${shard}` : "";
  const filterArgument = filters.length > 0 ? ` ${filters.join(" ")}` : "";
  const output = execSync(
    `${pnpm} exec vitest list --config ${config}${filterArgument}${shardArgument} --filesOnly`,
    { cwd: backendDir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.endsWith(".test.ts"));
}

function validateShardCoverage(count) {
  if (count == null) return;
  const backendDir = path.join(root, "packages/backend");
  const backendInventory = collectBackendTestInventory();
  check(backendInventory.length > 0, "backend test inventory is discoverable");

  let integrationInventory = [];
  let unitInventory = [];
  let residualInventory = [];
  let executionFailed = false;
  try {
    integrationInventory = listVitestFiles(backendDir, "vitest.integration.config.ts");
  } catch (error) {
    executionFailed = true;
    fail(`vitest list succeeds for the unsharded backend integration config (${error.message})`);
  }
  try {
    unitInventory = listVitestFiles(backendDir, "vitest.unit.config.ts");
  } catch (error) {
    executionFailed = true;
    fail(`vitest list succeeds for the backend unit config (${error.message})`);
  }
  try {
    residualInventory = listVitestFiles(backendDir, "vitest.config.ts", { filters: ["test/contract", "test/perf"] });
  } catch (error) {
    executionFailed = true;
    fail(`vitest list succeeds for backend contract and opt-in performance files (${error.message})`);
  }

  const assigned = [];
  for (let index = 1; index <= count; index += 1) {
    try {
      assigned.push(...listVitestFiles(backendDir, "vitest.integration.config.ts", { shard: `${index}/${count}` }));
    } catch (error) {
      executionFailed = true;
      fail(`vitest list succeeds for backend integration shard ${index}/${count} (${error.message})`);
    }
  }
  if (executionFailed) return;

  const unique = new Set(assigned);
  const integrationSet = new Set(integrationInventory);
  check(assigned.length === unique.size, "backend integration shards contain no duplicate test-file assignments");
  const missing = integrationInventory.filter((file) => !unique.has(file));
  const extra = [...unique].filter((file) => !integrationSet.has(file));
  check(missing.length === 0, `backend integration shards cover every inventoried integration test file (${missing.length} missing)`);
  check(extra.length === 0, `backend integration shards contain no files outside the integration inventory (${extra.length} extra)`);
  check(unique.size === integrationSet.size, "backend integration shard union exactly matches the integration inventory");

  const nonIntegrationInventory = [...unitInventory, ...residualInventory];
  const overlap = nonIntegrationInventory.filter((file) => integrationSet.has(file));
  check(overlap.length === 0, `backend non-integration and integration suites do not overlap (${overlap.length} overlapping)`);
  const combined = new Set([...nonIntegrationInventory, ...integrationInventory]);
  const uncovered = backendInventory.filter((file) => !combined.has(file));
  const outsideInventory = [...combined].filter((file) => !backendInventory.includes(file));
  check(uncovered.length === 0, `backend validation lanes cover every backend test file (${uncovered.length} missing: ${uncovered.slice(0, 5).join(", ")})`);
  check(outsideInventory.length === 0, `backend validation lanes contain no files outside the backend test inventory (${outsideInventory.length} extra)`);
  check(combined.size === backendInventory.length, "backend validation lanes exactly match the complete backend test inventory");
}

function validateCodeqlReportOnly(yaml) {
  let workflow;
  try {
    workflow = yaml.parse(readText(".github/workflows/codeql.yml"));
  } catch (error) {
    fail(`.github/workflows/codeql.yml parses as YAML (${error.message})`);
    return;
  }

  const on = workflow?.on ?? {};
  check(!on.push?.paths, "CodeQL push trigger has no workflow-level paths filter");
  check(!on.pull_request?.paths, "CodeQL pull_request trigger has no workflow-level paths filter");
  const languages = workflow?.jobs?.analyze?.strategy?.matrix?.language;
  check(
    JSON.stringify(languages) === JSON.stringify(["javascript-typescript", "actions"]),
    "CodeQL matrix remains javascript-typescript plus actions",
  );
  check(
    classificationSignal(JSON.stringify(workflow)) === false,
    "CodeQL workflow contains no change-classification consumption",
  );
  check(!workflow?.jobs?.analyze?.if, "CodeQL analyze job is not conditionally skipped");
  for (const step of stepTexts(workflow?.jobs?.analyze)) {
    check(!step.if, `CodeQL/${step.name || "unnamed"} step is not conditionally gated in report-only mode`);
  }
  const usesText = stepTexts(workflow?.jobs?.analyze).map((step) => step.uses).join("\n");
  check(usesText.includes("github/codeql-action/init@"), "CodeQL initialize step remains present");
  check(usesText.includes("github/codeql-action/analyze@"), "CodeQL analysis step remains present");
}

function validateRetryCounts() {
  const playwrightConfig = readText("playwright/playwright.config.ts");
  check(/retries:\s*1/.test(playwrightConfig), "Playwright retry count remains unchanged at 1");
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

if (yaml) {
  validateCodeqlReportOnly(yaml);
}
validateRetryCounts();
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
