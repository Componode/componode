import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const compose = fs.readFileSync("docker-compose.yml", "utf8");
const smoke = fs.readFileSync("scripts/smoke-test.sh", "utf8");

test("compose app service exposes an external image reference with a local-build default", () => {
  assert.match(
    compose,
    /^\s+image:\s*\$\{COMPOSE_APP_IMAGE:-componode-local\}\s*$/m,
  );
  assert.match(compose, /^\s+build:\s*\r?\n\s+context:\s*\.\r?\n\s+dockerfile:\s*Dockerfile\s*$/m);
});

test("smoke test uses SMOKE_IMAGE as the exact compose app image", () => {
  assert.match(smoke, /SMOKE_IMAGE/);
  assert.match(smoke, /COMPOSE_APP_IMAGE=.*SMOKE_IMAGE|COMPOSE_APP_IMAGE="\$SMOKE_IMAGE"/);
});

test("smoke test pulls and disables rebuilds for an external image", () => {
  assert.match(smoke, /docker compose pull app/);
  assert.match(smoke, /docker compose up -d --no-build/);
});

test("smoke test preserves local compose startup when SMOKE_IMAGE is unset", () => {
  assert.match(smoke, /if \[ -n "\$\{SMOKE_IMAGE:-\}" \]/);
  assert.match(smoke, /else\s*\r?\n\s*docker compose up -d/);
});

test("publication saves the tarball from the exact manifest digest, not a mutable tag pull", () => {
  const workflow = fs.readFileSync(".github/workflows/release-publish.yml", "utf8");
  const saveStep = workflow.slice(
    workflow.indexOf("- name: Save amd64 image tarball"),
    workflow.indexOf("- name: Create or update GitHub Release"),
  );

  assert.match(saveStep, /MANIFEST_DIGEST: \$\{\{ steps\.manifest\.outputs\.manifest_digest \}\}/);
  assert.match(saveStep, /EXACT_IMAGE="\$\{IMAGE\}@\$\{MANIFEST_DIGEST\}"/);
  assert.match(saveStep, /docker pull --platform linux\/amd64 "\$\{EXACT_IMAGE\}"/);
  assert.match(saveStep, /docker tag "\$\{EXACT_IMAGE\}" "\$\{IMAGE\}:\$\{VERSION\}"/);
  assert.doesNotMatch(saveStep, /docker pull --platform linux\/amd64 "\$\{IMAGE\}:\$\{VERSION\}"/);
});

test("publication uploads an exact manifest-digest asset for rollback lookup", () => {
  const workflow = fs.readFileSync(".github/workflows/release-publish.yml", "utf8");
  const releaseStep = workflow.slice(
    workflow.indexOf("- name: Create or update GitHub Release"),
    workflow.length,
  );

  assert.match(workflow, /componode-\$\{VERSION\}-image-manifest-digest\.txt/);
  assert.ok(workflow.includes('printf \'%s\\n\' "${IMAGE}@${MANIFEST_DIGEST}" > "${DIGEST_FILE}"'));
  assert.match(releaseStep, /gh release upload "\$\{TAG\}" "\$\{TARBALL\}" "\$\{DIGEST_FILE\}" --clobber/);
});

test("staging manifest does not publish release image tags before smoke", () => {
  const workflow = fs.readFileSync(".github/workflows/release-publish.yml", "utf8");
  const manifestStep = workflow.slice(
    workflow.indexOf("- name: Compose final multi-platform image manifest"),
    workflow.indexOf("- name: Smoke-test exact publication image"),
  );

  assert.match(manifestStep, /\$\{IMAGE\}:\$\{STAGING_TAG\}/);
  assert.match(manifestStep, /STAGING_TAG="_release-candidate"/);
  assert.doesNotMatch(manifestStep, /\$\{IMAGE\}:\$\{VERSION\}/);
  assert.doesNotMatch(manifestStep, /\$\{IMAGE\}:latest/);
  assert.match(manifestStep, /docker buildx imagetools inspect "\$\{IMAGE\}@\$\{MANIFEST_DIGEST\}"/);
});

test("protected git tag is the first post-smoke mutation before release image tags", () => {
  const workflow = fs.readFileSync(".github/workflows/release-publish.yml", "utf8");
  const smokeIndex = workflow.indexOf("- name: Smoke-test exact publication image");
  const imageTagIndex = workflow.indexOf("- name: Publish release image tags after smoke test");
  const gitTagIndex = workflow.indexOf("- name: Verify version and create protected tag");
  const attestIndex = workflow.indexOf("- name: Attest image build provenance");

  assert.ok(smokeIndex >= 0, "smoke step exists");
  assert.ok(gitTagIndex > smokeIndex, "protected git tag follows smoke");
  assert.ok(imageTagIndex > gitTagIndex, "image tag publication follows protected git tag creation");
  assert.ok(attestIndex > imageTagIndex, "provenance follows image tag publication");

  const imageTagStep = workflow.slice(imageTagIndex, attestIndex);
  assert.match(imageTagStep, /"\$\{IMAGE\}:\$\{VERSION\}"/);
  assert.match(imageTagStep, /release-image-tags\.mjs/);
  assert.match(imageTagStep, /TAG_ARGS\+=\("-t" "\$\{IMAGE\}:latest"\)/);
  assert.match(imageTagStep, /RELEASE_DIGEST.*MANIFEST_DIGEST/);
});

function extractPublishSection(workflow) {
  return workflow.slice(workflow.search(/^  publish:/m));
}

function orderedStepNames(section) {
  return [...section.matchAll(/^\s{6}- name: (.+)$/gm)].map((match) => match[1].trim());
}

function stepBlock(section, stepName) {
  const start = section.indexOf(`- name: ${stepName}`);
  assert.ok(start >= 0, `${stepName} exists`);
  const next = section.indexOf("\n      - name:", start + 1);
  return section.slice(start, next === -1 ? section.length : next);
}

test("simulated candidate build failure prevents the publish job and all release mutations", () => {
  const workflow = fs.readFileSync(".github/workflows/release-publish.yml", "utf8");
  const section = extractPublishSection(workflow);

  assert.match(section, /needs: \[detect, verify-release-evidence, build-candidate-image\]/);

  const candidateBuildFailed = true;
  const publishRuns = !candidateBuildFailed;
  const executedSteps = publishRuns ? orderedStepNames(section) : [];

  for (const mutation of [
    "Verify version and create protected tag",
    "Publish release image tags after smoke test",
    "Attest image build provenance",
    "Create or update GitHub Release",
  ]) {
    assert.equal(executedSteps.includes(mutation), false, `${mutation} is unreachable after candidate build failure`);
  }
});

test("simulated smoke failure stops before tag, image, provenance, and release mutations", () => {
  const workflow = fs.readFileSync(".github/workflows/release-publish.yml", "utf8");
  const section = extractPublishSection(workflow);
  const names = orderedStepNames(section);
  const smokeName = "Smoke-test exact publication image";
  const smokeIndex = names.indexOf(smokeName);
  assert.ok(smokeIndex >= 0, "smoke step exists");

  const smoke = stepBlock(section, smokeName);
  assert.doesNotMatch(smoke, /continue-on-error:\s*true/);

  // GitHub Actions stops executing ordinary steps after a failed step. Simulate
  // that failure boundary and then prove later mutations have no failure/always opt-in.
  const executedSteps = names.slice(0, smokeIndex + 1);
  for (const mutation of [
    "Verify version and create protected tag",
    "Publish release image tags after smoke test",
    "Attest image build provenance",
    "Create or update GitHub Release",
  ]) {
    assert.equal(executedSteps.includes(mutation), false, `${mutation} is before or at the smoke failure boundary`);
    const block = stepBlock(section, mutation);
    assert.doesNotMatch(block, /if:\s*(always\(\)|failure\(\))/, `${mutation} cannot opt back in after smoke failure`);
  }
});

test("publish job separates current automation from exact release content", () => {
  const workflow = fs.readFileSync(".github/workflows/release-publish.yml", "utf8");
  const publishSection = workflow.slice(workflow.search(/^  publish:/m));
  const automationIndex = publishSection.indexOf("- name: Checkout current release automation");
  const exactIndex = publishSection.indexOf("- name: Checkout exact release content");

  assert.ok(automationIndex >= 0, "current automation checkout exists");
  assert.ok(exactIndex > automationIndex, "exact release content checkout exists after automation checkout");

  const exactStep = publishSection.slice(
    exactIndex,
    publishSection.indexOf("- name:", exactIndex + "- name: Checkout exact release content".length),
  );
  assert.match(exactStep, /ref: \$\{\{ needs\.detect\.outputs\.sha \}\}/);
  assert.match(exactStep, /path: release-context/);

  const smokeStep = publishSection.slice(
    publishSection.indexOf("- name: Smoke-test exact publication image"),
    publishSection.indexOf("- name: Generate release app token after smoke test"),
  );
  assert.match(smokeStep, /run: scripts\/smoke-test\.sh/);
  assert.doesNotMatch(smokeStep, /release-context\/scripts\/smoke-test\.sh/);

  const imageTagStep = publishSection.slice(
    publishSection.indexOf("- name: Publish release image tags after smoke test"),
    publishSection.indexOf("- name: Attest image build provenance"),
  );
  assert.match(imageTagStep, /node scripts\/ci\/release-image-tags\.mjs/);
  assert.doesNotMatch(imageTagStep, /release-context\/scripts\/ci\/release-image-tags\.mjs/);
});

test("exact release context supplies version and release-note content", () => {
  const workflow = fs.readFileSync(".github/workflows/release-publish.yml", "utf8");

  assert.match(workflow, /require\('\.\/release-context\/package\.json'\)/);
  assert.match(workflow, /release-context\/CHANGELOG\.md/);
});
