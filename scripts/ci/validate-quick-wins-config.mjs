#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const root = process.cwd();
const failures = [];
const passes = [];

function pass(message) { passes.push(message); }
function fail(message) { failures.push(message); }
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
function loadYaml() {
  try {
    const backendRequire = createRequire(path.join(root, "packages/backend/package.json"));
    return backendRequire("yaml");
  } catch (error) {
    fail(`backend yaml dependency is unavailable; run pnpm install first (${error.message})`);
    return null;
  }
}
function parseYamlFile(yaml, relativePath) {
  try {
    const parsed = yaml.parse(readText(relativePath));
    pass(`${relativePath} parses as YAML`);
    return parsed;
  } catch (error) {
    fail(`${relativePath} parses as YAML (${error.message})`);
    return null;
  }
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
function shaPinnedUses(step) {
  return /@(?:[0-9a-f]{40})(?:\s|$)/.test(step.uses);
}
function hasMinorPatchOnly(group) {
  const types = asArray(group?.["update-types"]);
  return types.includes("minor") && types.includes("patch") && !types.includes("major");
}

function validateDependabot(yaml) {
  const dependabot = parseYamlFile(yaml, ".github/dependabot.yml");
  if (!dependabot) return;
  const updates = asArray(dependabot.updates);
  check(updates.length >= 4, "dependabot retains npm, GitHub Actions, and both Docker update entries");
  for (const update of updates) {
    const label = `${update?.["package-ecosystem"]}:${update?.directory ?? asArray(update?.directories).join(",")}`;
    check(update?.["rebase-strategy"] === "disabled", `${label} disables automatic rebasing`);
  }

  const npm = updates.find((update) => update?.["package-ecosystem"] === "npm");
  check(Boolean(npm), "npm dependabot entry exists");
  if (npm) {
    const groups = npm.groups ?? {};
    check(hasMinorPatchOnly(groups["dev-dependencies"]) && groups["dev-dependencies"]?.["dependency-type"] === "development", "npm development minor/patch updates remain grouped without majors");
    check(hasMinorPatchOnly(groups["prod-minor-patch"]) && groups["prod-minor-patch"]?.["dependency-type"] === "production", "npm production minor/patch updates are grouped without majors");
  }

  const actions = updates.find((update) => update?.["package-ecosystem"] === "github-actions");
  check(Boolean(actions), "github-actions dependabot entry exists");
  if (actions) {
    const group = actions.groups?.["github-actions"];
    check(Boolean(group), "github-actions minor/patch group exists");
    check(asArray(group?.patterns).includes("*"), "github-actions group covers coupled action updates");
    check(hasMinorPatchOnly(group), "github-actions group excludes major updates");
  }

  const dockerEntries = updates.filter((update) => update?.["package-ecosystem"] === "docker");
  check(dockerEntries.length >= 2, "root and playwright Docker dependabot entries remain present");

  const rootDocker = dockerEntries.find((update) => update?.directory === "/");
  check(Boolean(rootDocker), "root Docker dependabot entry exists");
  if (rootDocker) {
    check(rootDocker.schedule?.interval === "daily", "root Docker entry keeps the daily base-image detection cadence");
    const labels = asArray(rootDocker.labels);
    check(labels.includes("dependencies"), "root Docker entry carries the dependencies label");
    check(labels.includes("base-image"), "root Docker entry carries the base-image security-triage label");
  }

  const playwrightDocker = dockerEntries.find((update) => update?.directory === "/playwright");
  check(Boolean(playwrightDocker), "playwright Docker dependabot entry exists");
  if (playwrightDocker) {
    check(playwrightDocker.schedule?.interval === "daily", "playwright Docker entry keeps the daily base-image detection cadence");
    const labels = asArray(playwrightDocker.labels);
    check(labels.includes("dependencies"), "playwright Docker entry carries the dependencies label");
    check(labels.includes("base-image"), "playwright Docker entry carries the base-image security-triage label");
    const ignore = asArray(playwrightDocker.ignore);
    check(
      ignore.some((rule) => rule?.["dependency-name"] === "playwright" && rule?.["update-types"] == null),
      "playwright Docker entry ignores the playwright image entirely (npm lockstep is re-synced manually)",
    );
    check(
      ignore.some(
        (rule) =>
          rule?.["dependency-name"] === "node" &&
          asArray(rule?.["update-types"]).includes("version-update:semver-major") &&
          !asArray(rule?.["update-types"]).includes("version-update:semver-minor") &&
          !asArray(rule?.["update-types"]).includes("version-update:semver-patch"),
      ),
      "playwright Docker entry ignores only node semver-major updates while minor/patch still flow",
    );
  }
}

function validateDailyAudit(yaml) {
  const relativePath = ".github/workflows/dependency-audit.yml";
  if (!fs.existsSync(path.join(root, relativePath))) {
    fail(`${relativePath} exists`);
    return;
  }
  pass(`${relativePath} exists`);
  const workflow = parseYamlFile(yaml, relativePath);
  if (!workflow) return;

  const on = workflow.on ?? {};
  check(asArray(on.schedule).some((entry) => typeof entry?.cron === "string" && entry.cron.trim().length > 0), "dependency audit has a daily schedule trigger");
  check(Object.prototype.hasOwnProperty.call(on, "workflow_dispatch"), "dependency audit supports workflow_dispatch");
  check(workflow.permissions?.contents === "read", "dependency audit declares contents: read permission");

  const jobs = workflow.jobs ?? {};
  const job = jobs.audit ?? jobs["dependency-audit"] ?? Object.values(jobs)[0];
  check(Boolean(job), "dependency audit job exists");
  if (!job) return;
  check(job["timeout-minutes"] <= 15, "dependency audit job timeout is no looser than 15 minutes");
  const steps = stepTexts(job);
  check(!steps.some((step) => step.run.includes("pnpm install")), "dependency audit does not install node_modules");
  check(steps.some((step) => step.run.trim() === "pnpm audit --prod --audit-level=high"), "dependency audit runs the production high-severity audit command");
  for (const step of steps.filter((candidate) => candidate.uses)) {
    check(shaPinnedUses(step), `${step.name || step.uses} is SHA-pinned`);
  }
}

function validateDocsWorkflow(yaml) {
  const workflow = parseYamlFile(yaml, ".github/workflows/docs.yml");
  if (!workflow) return;
  const push = workflow.on?.push ?? {};
  check(asArray(push.branches).includes("main"), "docs push trigger retains main");
  check(asArray(push.tags).includes("v*"), "docs push trigger retains v* tags");
  const expectedPaths = [
    "docs/**",
    "docs-site/**",
    "CONTEXT.md",
    "package.json",
    "pnpm-lock.yaml",
    ".nvmrc",
    "scripts/ci/patch-legacy-docs-build-identity.mjs",
    "scripts/ci/validate-docs-build-identity.mjs",
    ".github/workflows/docs.yml",
  ];
  check(JSON.stringify(asArray(push.paths)) === JSON.stringify(expectedPaths), "docs main push paths exactly match the conservative publication input contract");

  const build = workflow.jobs?.build;
  check(Boolean(build), "docs build job exists");
  if (!build) return;
  const steps = stepTexts(build);
  const gatedNames = [
    "Install pnpm",
    "Setup Node.js",
    "Install dependencies (production)",
    "Build production docs",
    "Install dependencies (development)",
    "Build development docs",
    "Validate production docs build identity",
    "Validate development docs build identity",
    "Compose combined artifact",
    "Upload pages artifact",
  ];
  for (const name of gatedNames) {
    const step = steps.find((candidate) => candidate.name === name);
    check(Boolean(step), `docs step '${name}' exists`);
    if (step) {
      check(step.if.includes("steps.prerelease.outputs.skip_deploy != 'true'"), `docs step '${name}' skips discarded work after skip_deploy=true`);
    }
  }
  const deploy = workflow.jobs?.deploy;
  check(String(deploy?.if ?? "").includes("needs.build.outputs.skip_deploy != 'true'"), "docs deploy job remains gated by skip_deploy");
}

function validateScorecard(yaml) {
  const workflow = parseYamlFile(yaml, ".github/workflows/scorecard.yml");
  if (!workflow) return;
  const pushBranches = asArray(workflow.on?.push?.branches).map(String);
  check(pushBranches.includes("main"), "scorecard push trigger retains main");
  check(!pushBranches.some((branch) => branch.includes("release/")), "scorecard push trigger has no release/** branch pattern");
  const condition = String(workflow.jobs?.analysis?.if ?? "");
  check(!condition.includes("release/"), "scorecard job condition has no release branch inclusion");
  check(asArray(workflow.on?.schedule).length > 0, "scorecard schedule remains configured");
}

function validateCiInvocation() {
  const text = readText(".github/workflows/ci.yml");
  check(text.includes("validate-quick-wins-config.mjs"), "static-build-docs runs validate-quick-wins-config.mjs");
}

const yaml = loadYaml();
if (yaml) {
  validateDependabot(yaml);
  validateDailyAudit(yaml);
  validateDocsWorkflow(yaml);
  validateScorecard(yaml);
  validateCiInvocation();
}

console.log(`\nQuick-wins config validation: ${passes.length} checks passed, ${failures.length} failed`);
if (failures.length > 0) {
  for (const message of failures) console.error(`::error::${message}`);
  process.exit(1);
}
console.log("Quick-wins config validation passed");
