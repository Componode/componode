#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

import { validateReleasePreparationWorkflow } from "./validate-release-preparation-workflow.mjs";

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

function loadWorkflow() {
  try {
    const backendRequire = createRequire(
      path.join(root, "packages/backend/package.json"),
    );
    const yaml = backendRequire("yaml");
    return yaml.parse(
      fs.readFileSync(path.join(root, ".github/workflows/release-publish.yml"), "utf8"),
    );
  } catch (error) {
    fail(`release-publish.yml parses as YAML (${error.message})`);
    return null;
  }
}

const workflow = loadWorkflow();
if (workflow) {
  const jobs = workflow.jobs ?? {};
  for (const jobId of [
    "detect",
    "verify-release-evidence",
    "build-candidate-image",
    "publish",
  ]) {
    check(Boolean(jobs[jobId]), `${jobId} job exists`);
  }

  const detect = jobs.detect;
  if (detect) {
    check(
      allRunText(detect).includes("detect-release.mjs"),
      "detect delegates release selection to scripts/ci/detect-release.mjs",
    );
  }

  const verify = jobs["verify-release-evidence"];
  if (verify) {
    check(
      asArray(verify.needs).includes("detect"),
      "verify-release-evidence depends on detect",
    );
    check(
      String(verify.if ?? "").includes("needs.detect.outputs.publish"),
      "verify-release-evidence runs only for publishable candidates",
    );
    check(
      verify.permissions?.checks === "read",
      "verify-release-evidence has explicit checks: read permission",
    );
    check(
      allRunText(verify).includes("wait-for-release-evidence.mjs"),
      "verify-release-evidence runs the exact-SHA evidence helper",
    );
    check(
      allRunText(verify).includes("needs.detect.outputs.sha"),
      "verify-release-evidence evaluates the exact detected SHA",
    );
    check(
      !verify.environment,
      "verify-release-evidence is outside the production environment approval boundary",
    );
  }

  const build = jobs["build-candidate-image"];
  if (build) {
    const needs = asArray(build.needs);
    check(needs.includes("verify-release-evidence"), "candidate image build depends on verified release evidence");
    check(build.strategy?.["fail-fast"] === false, "candidate image matrix uses fail-fast: false");
    const include = asArray(build.strategy?.matrix?.include);
    const byPlatform = new Map(include.map((entry) => [entry.platform, entry]));
    check(
      byPlatform.get("linux/amd64")?.runner === "ubuntu-latest",
      "linux/amd64 candidate builds on ubuntu-latest",
    );
    check(
      byPlatform.get("linux/arm64")?.runner === "ubuntu-24.04-arm",
      "linux/arm64 candidate builds on native ubuntu-24.04-arm",
    );
    check(
      String(build["runs-on"] ?? "") === "${{ matrix.runner }}",
      "candidate build uses the matrix runner",
    );
    check(
      !stepTexts(build).some((step) => step.uses.startsWith("docker/setup-qemu-action@")),
      "candidate build does not use QEMU emulation",
    );
    check(
      allRunText(build).includes("needs.detect.outputs.sha") ||
        stepTexts(build).some((step) => String(step.with?.ref ?? "").includes("needs.detect.outputs.sha")),
      "candidate build checks out the exact detected SHA",
    );
    const buildPush = stepTexts(build).find((step) =>
      step.uses.startsWith("docker/build-push-action@"),
    );
    check(Boolean(buildPush), "candidate build uses docker/build-push-action");
    if (buildPush) {
      check(
        String(buildPush.with?.outputs ?? "").includes("push-by-digest=true"),
        "candidate build pushes by digest only",
      );
      check(
        !buildPush.with?.tags,
        "candidate build does not apply release image tags",
      );
    }
    check(
      stepTexts(build).some((step) => step.uses.startsWith("actions/upload-artifact@")),
      "candidate build uploads digest evidence",
    );
    check(
      !build.environment,
      "candidate build does not independently enter the production environment",
    );
  }

  const publish = jobs.publish;
  if (publish) {
    const needs = asArray(publish.needs);
    check(needs.includes("verify-release-evidence"), "publish depends on verify-release-evidence");
    check(needs.includes("build-candidate-image"), "publish depends on build-candidate-image");
    check(publish.environment?.name === "production", "publish remains the single production environment job");
    check(
      publish.permissions?.["id-token"] === "write" && publish.permissions?.attestations === "write",
      "publish retains attestation permissions",
    );

    const steps = stepTexts(publish);
    const runText = allRunText(publish);
    check(
      steps.some(
        (step) =>
          step.name === "Checkout current release automation" &&
          !String(step.with?.ref ?? "").includes("needs.detect.outputs.sha"),
      ),
      "publish checks out current release automation separately from release content",
    );
    check(
      steps.some(
        (step) =>
          step.name === "Checkout exact release content" &&
          String(step.with?.ref ?? "").includes("needs.detect.outputs.sha") &&
          step.with?.path === "release-context",
      ),
      "publish checks out the exact detected release content in release-context",
    );
    check(
      runText.includes("release-context/package.json") &&
        runText.includes("release-context/CHANGELOG.md"),
      "publish reads version and release notes from exact release content",
    );
    check(
      steps.some((step) => step.uses.startsWith("actions/download-artifact@")),
      "publish downloads candidate digest artifacts",
    );
    check(runText.includes("imagetools create"), "publish composes the final manifest with buildx imagetools create");
    check(runText.includes("linux/amd64") && runText.includes("linux/arm64"), "publish verifies both image platforms");
    const smokeStep = steps.find((step) => step.run.includes("smoke-test.sh"));
    check(
      Boolean(smokeStep?.env?.SMOKE_IMAGE),
      "publish passes the final image reference to the smoke test",
    );
    check(Boolean(smokeStep), "publish executes scripts/smoke-test.sh");
    check(
      !runText.includes("pnpm install --frozen-lockfile"),
      "publish has no unused host dependency installation",
    );
    check(
      !/(^|\n)\s*pnpm build(\s|$)/.test(runText),
      "publish has no unused host application build",
    );
    check(
      !steps.some((step) => step.uses.startsWith("docker/setup-qemu-action@")),
      "publish does not use QEMU emulation",
    );
    check(
      runText.includes("componode-${VERSION}-image-amd64.tar.gz") ||
        runText.includes("componode-${version}-image-amd64.tar.gz") ||
        runText.includes('-image-amd64.tar.gz'),
      "publish names the image tarball as amd64",
    );

    const manifestIndex = steps.findIndex((step) => step.name === "Compose final multi-platform image manifest");
    const smokeIndex = steps.findIndex((step) => step.run.includes("smoke-test.sh"));
    const imageTagIndex = steps.findIndex((step) => step.name === "Publish release image tags after smoke test");
    const tagIndex = steps.findIndex(
      (step) => step.run.includes("repos/${GH_REPO}/git/tags") || step.name.toLowerCase().includes("create protected tag"),
    );
    const attestIndex = steps.findIndex((step) => step.uses.startsWith("actions/attest-build-provenance@"));
    const releaseIndex = steps.findIndex((step) => step.run.includes("gh release"));
    const manifestStep = steps[manifestIndex];
    const imageTagStep = steps[imageTagIndex];
    check(manifestIndex >= 0, "manifest creation step exists");
    check(
      Boolean(manifestStep?.run.includes('STAGING_TAG="_release-candidate"')),
      "manifest composition uses a non-release staging tag before smoke",
    );
    check(
      Boolean(manifestStep) &&
        !manifestStep.run.includes("${IMAGE}:${VERSION}") &&
        !manifestStep.run.includes("${IMAGE}:latest"),
      "manifest composition does not publish version or latest image tags before smoke",
    );
    check(
      Boolean(manifestStep?.run.includes('imagetools inspect "${IMAGE}@${MANIFEST_DIGEST}"')),
      "manifest platform verification inspects the exact final digest",
    );
    check(smokeIndex > manifestIndex, "smoke test occurs after manifest creation");
    check(tagIndex > smokeIndex, "protected tag creation occurs after successful smoke test");
    check(imageTagIndex > tagIndex, "release image tag publication occurs after protected tag creation");
    check(
      Boolean(imageTagStep?.run.includes('if [ "${RELEASE_DIGEST}" != "${MANIFEST_DIGEST}" ]')),
      "release image tag publication verifies the tagged digest is the smoke-tested digest",
    );
    check(attestIndex > imageTagIndex, "provenance attestation occurs after release image tag publication");
    check(releaseIndex > tagIndex, "GitHub Release creation occurs after tag creation");
  }

  const workflowText = fs.readFileSync(
    path.join(root, ".github/workflows/release-publish.yml"),
    "utf8",
  );
  check(
    !workflowText.includes("docker/setup-qemu-action"),
    "release publication contains no QEMU action reference",
  );

  const usesRefs = [];
  for (const job of Object.values(jobs)) {
    for (const step of stepTexts(job)) {
      if (step.uses) usesRefs.push(step.uses);
    }
  }
  const unpinned = usesRefs.filter((uses) => {
    if (uses.startsWith("./")) return false;
    const ref = uses.split("@")[1] ?? "";
    return !/^[0-9a-f]{40}$/i.test(ref);
  });
  check(unpinned.length === 0, `all third-party action references are commit-SHA pinned${unpinned.length ? ` (unpinned: ${unpinned.join(", ")})` : ""}`);
}

try {
  const backendRequire = createRequire(
    path.join(root, "packages/backend/package.json"),
  );
  const yaml = backendRequire("yaml");
  const releaseWorkflow = yaml.parse(
    fs.readFileSync(path.join(root, ".github/workflows/release.yml"), "utf8"),
  );
  const preparationErrors = validateReleasePreparationWorkflow(releaseWorkflow);
  if (preparationErrors.length === 0) {
    pass("release preparation validates inputs, computed version, and ordering before remote mutation");
  } else {
    for (const error of preparationErrors) fail(`release preparation workflow: ${error}`);
  }
} catch (error) {
  fail(`release.yml parses as YAML for preparation validation (${error.message})`);
}

if (failures.length > 0) {
  for (const message of passes) console.log(`PASS: ${message}`);
  for (const message of failures) console.error(`FAIL: ${message}`);
  console.error(`release safety validation failed: ${failures.length} problem(s)`);
  process.exit(1);
}

for (const message of passes) console.log(`PASS: ${message}`);
console.log("release safety validation passed");
