import test from "node:test";
import assert from "node:assert/strict";

import {
  compareSemver,
  evaluateManualRepair,
  evaluatePushDetection,
  highestApplicableTag,
} from "../detect-release.mjs";
import { isLatestRelease } from "../release-image-tags.mjs";

const pushSha = "b".repeat(40);
const tagSha = "c".repeat(40);

function pushInput(overrides = {}) {
  return {
    branch: "main",
    currentVersion: "1.4.0",
    parentVersion: "1.3.0",
    tags: ["v1.2.0", "v1.3.0"],
    sha: pushSha,
    ...overrides,
  };
}

test("compareSemver orders numeric major minor patch versions", () => {
  assert.equal(compareSemver("1.4.0", "1.3.9"), 1);
  assert.equal(compareSemver("1.3.0", "1.3.0"), 0);
  assert.equal(compareSemver("1.2.9", "1.3.0"), -1);
  assert.equal(compareSemver("2.0.0", "10.0.0"), -1);
});

test("highestApplicableTag uses global stable tags on main", () => {
  assert.equal(
    highestApplicableTag(["v1.2.0", "v1.10.0", "v1.9.3", "v2.0.0-rc.1"], "main"),
    "v1.10.0",
  );
});

test("highestApplicableTag scopes patch lines on release branches", () => {
  assert.equal(
    highestApplicableTag(["v1.2.0", "v1.3.0", "v1.3.1", "v2.0.0"], "release/1.3"),
    "v1.3.1",
  );
});

test("evaluatePushDetection accepts the exact commit that changed the product version", () => {
  const result = evaluatePushDetection(pushInput());

  assert.equal(result.publish, true);
  assert.equal(result.version, "1.4.0");
  assert.equal(result.tag, "v1.4.0");
  assert.equal(result.sha, pushSha);
});

test("evaluatePushDetection rejects a later non-version commit even when the tag is absent", () => {
  const result = evaluatePushDetection(pushInput({ parentVersion: "1.4.0" }));

  assert.equal(result.publish, false);
  assert.equal(result.reason, "non-version-commit");
});

test("evaluatePushDetection is a no-op when the release tag already exists", () => {
  const result = evaluatePushDetection(
    pushInput({ tags: ["v1.3.0", "v1.4.0"] }),
  );

  assert.equal(result.publish, false);
  assert.equal(result.reason, "tag-exists");
});

test("evaluatePushDetection fails when declared version is lower than the highest applicable tag", () => {
  assert.throws(
    () =>
      evaluatePushDetection(
        pushInput({ currentVersion: "1.2.9", parentVersion: "1.2.8" }),
      ),
    /behind highest applicable tag/i,
  );
});

test("evaluatePushDetection enforces patch-line membership", () => {
  assert.throws(
    () =>
      evaluatePushDetection(
        pushInput({
          branch: "release/1.3",
          currentVersion: "1.4.0",
          parentVersion: "1.3.1",
          tags: ["v1.3.1"],
        }),
      ),
    /does not belong to patch line/i,
  );
});

test("evaluatePushDetection accepts a higher version inside the matching patch line", () => {
  const result = evaluatePushDetection(
    pushInput({
      branch: "release/1.3",
      currentVersion: "1.3.2",
      parentVersion: "1.3.1",
      tags: ["v1.3.1", "v2.0.0"],
    }),
  );

  assert.equal(result.publish, true);
  assert.equal(result.tag, "v1.3.2");
});

test("evaluatePushDetection rejects malformed product versions", () => {
  assert.throws(
    () => evaluatePushDetection(pushInput({ currentVersion: "1.4.0-beta.1" })),
    /stable semver/i,
  );
});

test("evaluateManualRepair accepts an existing stable tag and exact commit", () => {
  const result = evaluateManualRepair({
    inputTag: "v1.3.0",
    tagExists: true,
    tagSha,
  });

  assert.equal(result.publish, true);
  assert.equal(result.version, "1.3.0");
  assert.equal(result.tag, "v1.3.0");
  assert.equal(result.sha, tagSha);
});

test("evaluateManualRepair refuses non-semver or missing tags", () => {
  assert.throws(
    () => evaluateManualRepair({ inputTag: "release-1.3", tagExists: true, tagSha }),
    /stable semver tag/i,
  );
  assert.throws(
    () => evaluateManualRepair({ inputTag: "v1.3.0", tagExists: false, tagSha }),
    /does not exist/i,
  );
});

test("evaluateManualRepair rejects a tag whose commit declares a different product version", () => {
  assert.throws(
    () =>
      evaluateManualRepair({
        inputTag: "v1.3.0",
        tagExists: true,
        tagSha,
        declaredVersion: "1.2.9",
      }),
    /declares product version/i,
  );
});

test("evaluatePushDetection rejects leading-zero product versions as non-strict semver", () => {
  assert.throws(
    () => evaluatePushDetection(pushInput({ currentVersion: "01.4.0" })),
    /stable semver/i,
  );
});

test("isLatestRelease is true when no stable release tag exists", () => {
  assert.equal(isLatestRelease("1.3.0", []), true);
});

test("isLatestRelease is true for the highest stable release and false for an older patch", () => {
  const tags = ["v1.2.0", "v1.10.0", "v1.9.3", "v2.0.0-rc.1"];

  assert.equal(isLatestRelease("1.10.0", tags), true);
  assert.equal(isLatestRelease("1.2.1", tags), false);
});

test("isLatestRelease rejects malformed versions", () => {
  assert.throws(() => isLatestRelease("1.03.0", []), /stable semver/i);
});
