import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

import { validateReleasePreparationWorkflow } from "../validate-release-preparation-workflow.mjs";

const require = createRequire(path.resolve("packages/backend/package.json"));
const yaml = require("yaml");

function workflowWithSteps(stepRuns, prepareOverrides = {}) {
  return {
    jobs: {
      prepare: {
        permissions: {
          contents: "read",
          checks: "read",
          "pull-requests": "read",
        },
        ...prepareOverrides,
        steps: stepRuns.map((run, index) => ({ name: `step ${index}`, run })),
      },
    },
  };
}

test("current release preparation workflow validates release inputs before versioning and computed output before mutation", () => {
  const workflow = yaml.parse(fs.readFileSync(".github/workflows/release.yml", "utf8"));

  assert.deepEqual(validateReleasePreparationWorkflow(workflow), []);
});

test("release preparation validation requires both versioning validators", () => {
  const errors = validateReleasePreparationWorkflow(
    workflowWithSteps([
      "pnpm changeset version",
      "git push origin release-branch",
    ]),
  );

  assert.ok(errors.some((error) => error.includes("validate-release-inputs.mjs")));
  assert.ok(errors.some((error) => error.includes("validate-computed-version.mjs")));
});

test("release preparation validation rejects versioning before input validation", () => {
  const errors = validateReleasePreparationWorkflow(
    workflowWithSteps([
      "pnpm changeset version",
      "node scripts/ci/validate-release-inputs.mjs",
      "node scripts/ci/validate-computed-version.mjs",
      "git push origin release-branch",
    ]),
  );

  assert.ok(errors.some((error) => error.includes("before `pnpm changeset version`")));
});

test("release preparation validation rejects remote mutation before computed-version validation", () => {
  const errors = validateReleasePreparationWorkflow(
    workflowWithSteps([
      "node scripts/ci/validate-release-inputs.mjs",
      "pnpm changeset version",
      "git push origin release-branch",
      "node scripts/ci/validate-computed-version.mjs",
    ]),
  );

  assert.ok(errors.some((error) => error.includes("before remote mutation")));
});

test("release preparation validation requires API read permissions and fail-closed PR lookups", () => {
  const validSteps = [
    "node scripts/ci/validate-release-inputs.mjs",
    "pnpm changeset version",
    "node scripts/ci/validate-computed-version.mjs",
    "git push origin release-branch",
  ];

  const missingPermissions = validateReleasePreparationWorkflow(
    workflowWithSteps(validSteps, { permissions: { contents: "read" } }),
  );
  assert.ok(missingPermissions.some((error) => error.includes("checks: read")));
  assert.ok(missingPermissions.some((error) => error.includes("pull-requests: read")));

  const failOpenLookup = validateReleasePreparationWorkflow(
    workflowWithSteps([
      'gh api "repos/example/pulls?state=open" || true',
      ...validSteps,
    ]),
  );
  assert.ok(failOpenLookup.some((error) => error.includes("fail closed")));
});

test("release preparation quality-gate evidence is paginated and latest-per-check-name", () => {
  const workflowText = fs.readFileSync(".github/workflows/release.yml", "utf8");
  const qualityStep = workflowText.slice(
    workflowText.indexOf("- name: Verify branch exists and quality gates are green"),
    workflowText.indexOf("- name: Detect in-flight version preparation before mutation"),
  );

  assert.match(qualityStep, /--paginate/);
  assert.match(qualityStep, /latest\[\$1\]/);
  assert.ok(qualityStep.includes(String.raw`print name "\t" status[name] "\t" conclusion[name]`));
});
