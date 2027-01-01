#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const root = process.cwd();
const failures = [];
const passes = [];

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

const BUILD_TARGETS = {
  app: "componode-pw/app:local",
  agent: "componode-pw/agent:local",
  "mock-github": "componode-pw/mocks:local",
  runner: "componode-pw/runner:local",
};
const TARGETS = Object.keys(BUILD_TARGETS);
const CACHE_SCOPES = ["app", "agent", "mocks", "runner"];
const MOCK_SERVICES = [
  "mock-github",
  "mock-alibaba",
  "mock-docker-engine",
  "mock-kubernetes",
  "mock-openshift",
  "mock-url-importers",
  "mock-url-check-target",
  "mock-control",
];
const SETUP_BUILDX_USES = "docker/setup-buildx-action@f87e5991a6d7451dcb8d9637bfbc97413f497069";
const BAKE_USES = "docker/bake-action@5be5f02ff8819ecd3092ea6b2e6261c31774f2b4";
const UPLOAD_USES = "actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9";

function packageManifests() {
  const packagesDir = path.join(root, "packages");
  return fs.readdirSync(packagesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(packagesDir, entry.name, "package.json")))
    .map((entry) => entry.name)
    .sort();
}

function validateDockerfile(relativePath, runtimeChecks) {
  let text;
  try {
    text = readText(relativePath);
    pass(`${relativePath} exists`);
  } catch {
    fail(`${relativePath} exists`);
    return;
  }

  const installNeedle = "RUN pnpm install --frozen-lockfile";
  const copyAllNeedle = "COPY . .";
  const buildNeedle = "RUN pnpm build";
  const installIndex = text.indexOf(installNeedle);
  const copyAllIndex = text.indexOf(copyAllNeedle);
  const buildIndex = text.indexOf(buildNeedle);

  check(installIndex >= 0, `${relativePath} installs dependencies with pnpm install --frozen-lockfile`);
  check(copyAllIndex >= 0, `${relativePath} still copies full source`);
  check(buildIndex >= 0, `${relativePath} still runs pnpm build`);
  if (installIndex >= 0 && copyAllIndex >= 0) {
    check(copyAllIndex > installIndex, `${relativePath} copies full source only after dependency installation`);
  }
  if (copyAllIndex >= 0 && buildIndex >= 0) {
    check(buildIndex > copyAllIndex, `${relativePath} builds after full source is copied`);
  }

  const beforeInstall = installIndex >= 0 ? text.slice(0, installIndex) : "";
  for (const manifest of ["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml"]) {
    check(
      beforeInstall.includes(manifest),
      `${relativePath} copies root dependency input ${manifest} before install`,
    );
  }
  for (const pkg of packageManifests()) {
    const copyNeedle = `COPY packages/${pkg}/package.json packages/${pkg}/`;
    check(beforeInstall.includes(copyNeedle), `${relativePath} copies ${copyNeedle} before install`);
  }
  check(!beforeInstall.includes(copyAllNeedle), `${relativePath} does not copy full source before install`);

  for (const runtimeCheck of runtimeChecks) {
    check(text.includes(runtimeCheck.needle), `${relativePath} preserves ${runtimeCheck.label}`);
  }
}

function validateCompose(yaml) {
  let compose;
  try {
    compose = yaml.parse(readText("playwright/compose.test.yml"));
    pass("playwright/compose.test.yml parses as YAML");
  } catch (error) {
    fail(`playwright/compose.test.yml parses as YAML (${error.message})`);
    return;
  }

  const services = compose?.services ?? {};
  const buildTargets = Object.keys(services).filter((name) => services[name]?.build).sort();
  check(
    JSON.stringify(buildTargets) === JSON.stringify([...TARGETS].sort()),
    "playwright/compose.test.yml buildable services are exactly app, agent, mock-github, and runner",
  );

  for (const target of TARGETS) {
    const service = services[target];
    check(Boolean(service?.build), `${target} remains a locally built Compose service`);
    check(service?.image === BUILD_TARGETS[target], `${target} uses explicit local image ${BUILD_TARGETS[target]}`);
  }

  for (const mock of MOCK_SERVICES) {
    check(services[mock]?.image === "componode-pw/mocks:local", `${mock} consumes the shared componode-pw/mocks:local image`);
    if (mock !== "mock-github") {
      check(!services[mock]?.build, `${mock} does not rebuild the shared mocks image`);
    }
  }

  for (const external of ["postgres", "caddy", "dex"]) {
    check(Boolean(services[external]?.image) && !services[external]?.build, `${external} remains an external-image service`);
  }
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
  const staticJob = jobs["static-build-docs"];
  check(
    allRunText(staticJob).includes("validate-docker-cache-config.mjs"),
    "static-build-docs runs validate-docker-cache-config.mjs",
  );

  const lanes = [
    { id: "e2e-desktop", prefix: "e2e-desktop-shard-${{ matrix.index }}" },
    { id: "e2e-browser-smoke", prefix: "e2e-browser-smoke" },
  ];

  for (const lane of lanes) {
    const job = jobs[lane.id];
    check(Boolean(job), `${lane.id} job exists`);
    if (!job) continue;
    const steps = stepTexts(job);
    const runText = allRunText(job);
    for (const forbidden of ["--changed", "--related", "--sinceLastRun"]) {
      check(!runText.includes(forbidden), `${lane.id} does not use selective-test flag ${forbidden}`);
    }

    const setup = steps.find((step) => step.uses.startsWith("docker/setup-buildx-action@"));
    check(Boolean(setup), `${lane.id} uses docker/setup-buildx-action`);
    if (setup) {
      check(setup.uses === SETUP_BUILDX_USES, `${lane.id} uses SHA-pinned docker/setup-buildx-action v4.4.1`);
    }

    const bake = steps.find((step) => step.uses.startsWith("docker/bake-action@"));
    check(Boolean(bake), `${lane.id} uses docker/bake-action`);
    if (!bake) continue;
    check(bake.uses === BAKE_USES, `${lane.id} uses SHA-pinned docker/bake-action v6.10.0`);
    check(String(bake.with?.workdir ?? "") === "playwright", `${lane.id} bake runs from playwright/ workdir`);
    check(String(bake.with?.source ?? "") === ".", `${lane.id} bake uses the checked-out local source context`);
    check(String(bake.with?.files ?? "") === "compose.test.yml", `${lane.id} bake reads compose.test.yml`);
    check(String(bake.with?.load ?? "") === "true", `${lane.id} bake loads images into the runner-local Docker store`);
    check(String(bake.with?.push ?? "false") !== "true", `${lane.id} bake does not push images`);

    for (const envName of [
      "PWP_POSTGRES_PASSWORD",
      "PWP_COOKIE_SECRET",
      "PWP_SECRETS_KEY",
      "PWP_ADMIN_USERNAME",
      "PWP_ADMIN_PASSWORD",
      "PWP_URLCHECK_BASIC_USER",
      "PWP_URLCHECK_BASIC_PASSWORD",
      "PWP_URLCHECK_BEARER_TOKEN",
      "PWP_URLCHECK_HEADER_VALUE",
    ]) {
      check(Boolean(bake.env?.[envName]), `${lane.id} bake supplies non-secret placeholder ${envName}`);
    }

    const policyStep = steps.find((step) => step.name === "Resolve cache write policy");
    const isDesktopWriterLane = lane.id === "e2e-desktop";
    if (isDesktopWriterLane) {
      check(Boolean(policyStep), `${lane.id} resolves cache write policy before bake`);
      if (policyStep) {
        check(
          policyStep.run.includes('github.event_name') &&
            policyStep.run.includes('refs/heads/main') &&
            policyStep.run.includes('matrix.index'),
          `${lane.id} cache writer condition is limited to main push desktop shard 1`,
        );
        check(
          policyStep.run.includes("for scope in app agent mocks runner") && policyStep.run.includes("${scope}-cache-to"),
          `${lane.id} emits conditional cache-to outputs for app, agent, mocks, and runner`,
        );
      }
    } else {
      check(!policyStep, `${lane.id} has no cache-writer policy step`);
    }

    const setText = String(bake.with?.set ?? "");
    const bakeTargetForScope = { app: "app", agent: "agent", mocks: "mock-github", runner: "runner" };
    for (const scope of CACHE_SCOPES) {
      const bakeTarget = bakeTargetForScope[scope];
      check(
        setText.includes(`${bakeTarget}.cache-from=type=gha,scope=componode-pw-${scope}`),
        `${lane.id} ${bakeTarget} imports shared type=gha cache scope componode-pw-${scope}`,
      );
      if (isDesktopWriterLane) {
        check(
          setText.includes(`\${{ steps.cache-policy.outputs.${scope}-cache-to }}`),
          `${lane.id} ${bakeTarget} uses the conditional ${scope} cache-write output`,
        );
      }
    }
    if (isDesktopWriterLane) {
      check(
        !setText.split("\n").some((line) => line.includes(".cache-to=") && !line.includes("steps.cache-policy.outputs")),
        `${lane.id} bake set contains no unconditional cache-to line`,
      );
    } else {
      check(!setText.includes("steps.cache-policy.outputs"), `${lane.id} bake set contains no cache-writer output references`);
      check(!setText.includes("cache-to"), `${lane.id} bake set contains no cache-to configuration`);
    }

    for (const retiredScope of ["mock-alibaba", "mock-docker-engine", "mock-kubernetes", "mock-openshift", "mock-url-importers", "mock-url-check-target", "mock-control"]) {
      check(!setText.includes(`componode-pw-${retiredScope}`), `${lane.id} does not use retired per-mock cache scope ${retiredScope}`);
    }

    const e2eRun = steps.find((step) => step.name === "Run Playwright lane");
    check(Boolean(e2eRun), `${lane.id} Run Playwright lane step exists`);
    if (e2eRun) {
      check(String(e2eRun.env?.PW_PREBUILT_IMAGES ?? "") === "1", `${lane.id} suite step sets PW_PREBUILT_IMAGES=1`);
      check(e2eRun.run.includes("pnpm e2e:debug"), `${lane.id} suite command remains pnpm e2e:debug`);
    }

    const start = steps.find((step) => step.run.includes("CI_IMAGE_BUILD_STARTED_AT"));
    check(Boolean(start), `${lane.id} captures image-build start timestamps before bake`);
    if (start) {
      check(start.run.includes("CI_IMAGE_BUILD_STARTED_EPOCH_MS"), `${lane.id} image-build timing records ISO and epoch timestamps`);
    }

    const imageLane = `${lane.prefix}-image-build`;
    const write = steps.find((step) => step.run.includes("write-ci-timing.mjs") && step.run.includes(imageLane));
    check(Boolean(write), `${lane.id} writes ${imageLane} timing JSON`);
    if (write) {
      check(write.if.includes("!cancelled()"), `${lane.id} image-build timing write runs after failure but not cancellation`);
      check(write.run.includes(`ci-timing/${imageLane}.json`), `${lane.id} image-build timing output path is correct`);
      check(write.run.includes("${{ job.status }}"), `${lane.id} image-build timing write records job.status`);
    }

    const upload = steps.find((step) => (
      step.uses.startsWith("actions/upload-artifact@")
      && String(step.with?.name ?? "") === `ci-timing-${imageLane}`
    ));
    check(Boolean(upload), `${lane.id} uploads image-build timing artifact`);
    if (upload) {
      check(upload.uses === UPLOAD_USES, `${lane.id} uses SHA-pinned actions/upload-artifact v7.0.2`);
      check(String(upload.with?.path ?? "") === `ci-timing/${imageLane}.json`, `${lane.id} timing artifact path is correct`);
      check(upload.with?.["if-no-files-found"] === "error", `missing ${lane.id} timing artifact files fail the job`);
      check(upload.if.includes("!cancelled()"), `${lane.id} timing upload runs after failure but not cancellation`);
    }
  }

  const workflowText = readText(".github/workflows/ci.yml");
  check(!workflowText.includes("type=registry"), "workflow does not use registry cache backend");
  check(!workflowText.includes("WALL_CLOCK") && !workflowText.includes("duration budget"), "workflow contains no wall-clock budget gate");
}

function validateRunner() {
  let text;
  try {
    text = readText("playwright/scripts/run.ts");
    pass("playwright/scripts/run.ts exists");
  } catch {
    fail("playwright/scripts/run.ts exists");
    return;
  }
  check(text.includes("PW_PREBUILT_IMAGES"), "run.ts recognizes explicit PW_PREBUILT_IMAGES handoff");
  check(text.includes("composeBuild(composeEnv)"), "run.ts keeps the default composeBuild(composeEnv) path");
  check(text.includes("config") && text.includes("--images"), "run.ts derives expected prebuilt images from compose config --images");
  check(text.includes("image") && text.includes("inspect"), "run.ts verifies prebuilt images with docker image inspect");
  check(text.includes("componode-pw/"), "run.ts scopes prebuilt verification to the componode-pw/ namespace");
}

function validateDockerignore() {
  const text = readText(".dockerignore");
  for (const pattern of ["**/node_modules", "**/dist", "**/.env*"]) {
    check(text.includes(pattern), `.dockerignore retains ${pattern}`);
  }
  for (const pattern of ["docs/", "docs-site/", "playwright/", ".github/", ".changeset/", ".claude/", ".agents/", "CONTEXT.md", "CLAUDE.md"]) {
    check(text.split(/\r?\n/).map((line) => line.trim()).includes(pattern), `.dockerignore excludes ${pattern}`);
  }
}

function validateComposeDown() {
  const text = readText("playwright/scripts/compose.ts");
  check(
    text.includes("'down', '-v', '--remove-orphans', '--timeout', '0'") ||
      text.includes("'down', '-v', '--timeout', '0', '--remove-orphans'"),
    "composeDown passes --timeout 0 while retaining volume and orphan cleanup",
  );
}

const yaml = loadYaml();
validateDockerfile("Dockerfile", [
  { needle: "USER componode", label: "runtime user" },
  { needle: "EXPOSE 3000", label: "exposed application port" },
  { needle: 'CMD ["node", "packages/backend/dist/server.js"]', label: "application startup command" },
]);
validateDockerfile("Dockerfile.agent", [
  { needle: "USER componode", label: "agent runtime user" },
  { needle: "VOLUME [\"/state\"]", label: "agent state volume" },
  { needle: "HEALTHCHECK", label: "agent healthcheck" },
  { needle: 'CMD ["node", "packages/agent/dist/main.js"]', label: "agent startup command" },
]);
if (yaml) {
  validateCompose(yaml);
  validateWorkflow(yaml);
}
validateRunner();
validateDockerignore();
validateComposeDown();

console.log(`\nDocker cache config validation: ${passes.length} checks passed, ${failures.length} failed`);
if (failures.length > 0) {
  for (const message of failures) console.error(`::error::${message}`);
  process.exit(1);
}
console.log("Docker cache config validation passed");
