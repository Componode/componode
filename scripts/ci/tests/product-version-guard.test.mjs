import test from "node:test";
import assert from "node:assert/strict";

import { evaluateProductVersionGuard } from "../validate-product-version-guard.mjs";

function input(overrides = {}) {
  return {
    eventName: "pull_request",
    baseVersion: "1.3.0",
    headVersion: "1.3.0",
    prAuthor: "contributor",
    headRef: "feature/example",
    ...overrides,
  };
}

test("unchanged product version passes for dependency or ordinary pull requests", () => {
  const result = evaluateProductVersionGuard(input());

  assert.equal(result.ok, true);
  assert.equal(result.reason, "version-unchanged");
});

test("whitespace-only or metadata edits pass because only the declared version is compared", () => {
  const result = evaluateProductVersionGuard(
    input({ baseVersion: "1.3.0", headVersion: "1.3.0" }),
  );

  assert.equal(result.ok, true);
});

test("unauthorized product-version edit fails", () => {
  const result = evaluateProductVersionGuard(
    input({ headVersion: "1.4.0" }),
  );

  assert.equal(result.ok, false);
  assert.equal(result.reason, "unauthorized-version-change");
});

test("authorized release-prep app and exact version branch may change the product version", () => {
  const result = evaluateProductVersionGuard(
    input({
      headVersion: "1.4.0",
      prAuthor: "componode-release-prep[bot]",
      headRef: "chore/version-v1.4.0",
    }),
  );

  assert.equal(result.ok, true);
  assert.equal(result.reason, "authorized-version-pr");
});

test("release-prep app on the wrong branch fails", () => {
  const result = evaluateProductVersionGuard(
    input({
      headVersion: "1.4.0",
      prAuthor: "componode-release-prep[bot]",
      headRef: "chore/not-a-version-pr",
    }),
  );

  assert.equal(result.ok, false);
  assert.equal(result.reason, "unauthorized-version-change");
});

test("correct branch shape from the wrong author fails", () => {
  const result = evaluateProductVersionGuard(
    input({
      headVersion: "1.4.0",
      prAuthor: "dependabot[bot]",
      headRef: "chore/version-v1.4.0",
    }),
  );

  assert.equal(result.ok, false);
  assert.equal(result.reason, "unauthorized-version-change");
});

test("push events do not false-fail the merged authorized version commit", () => {
  const result = evaluateProductVersionGuard(
    input({
      eventName: "push",
      baseVersion: "1.3.0",
      headVersion: "1.4.0",
      prAuthor: "",
      headRef: "main",
    }),
  );

  assert.equal(result.ok, true);
  assert.equal(result.reason, "push-event");
});

test("malformed product versions fail closed", () => {
  for (const overrides of [
    { baseVersion: "not-semver" },
    { headVersion: "1.4.0-beta.1" },
    { headVersion: "" },
  ]) {
    const result = evaluateProductVersionGuard(input(overrides));
    assert.equal(result.ok, false);
    assert.equal(result.reason, "invalid-version");
  }
});

test("evaluateProductVersionGuard rejects leading-zero versions as malformed input", () => {
  const result = evaluateProductVersionGuard({
    eventName: "pull_request",
    baseVersion: "1.03.0",
    headVersion: "1.4.0",
    prAuthor: "componode-release-prep[bot]",
    headRef: "chore/version-v1.4.0",
  });

  assert.equal(result.ok, false);
  assert.equal(result.reason, "invalid-version");
});
