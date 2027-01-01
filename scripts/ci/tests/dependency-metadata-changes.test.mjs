import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

import {
  buildDiffArgs,
  classifyChangedFiles,
  evaluateAuditRequirement,
  isDependencyMetadataPath,
} from "../detect-dependency-metadata-changes.mjs";

test("isDependencyMetadataPath recognizes package and pnpm metadata", () => {
  for (const file of [
    "package.json",
    "packages/backend/package.json",
    "packages/importer-github/package.json",
    "playwright/package.json",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    ".npmrc",
    "packages/backend/.npmrc",
  ]) {
    assert.equal(isDependencyMetadataPath(file), true, file);
  }
});

test("isDependencyMetadataPath rejects ordinary source and documentation paths", () => {
  for (const file of [
    "docs/roadmap.md",
    "packages/backend/src/server.ts",
    "packages/frontend/src/App.tsx",
    "playwright/tests/journeys/catalog.spec.ts",
    ".github/workflows/ci.yml",
    "scripts/ci/detect-release.mjs",
    "package.json.md",
    "packages/backend/package.json5",
  ]) {
    assert.equal(isDependencyMetadataPath(file), false, file);
  }
});

test("push and schedule events always require audit", () => {
  for (const eventName of ["push", "schedule", "workflow_dispatch"]) {
    assert.equal(evaluateAuditRequirement({ eventName, changedFiles: [] }).required, true);
  }
});

test("ordinary pull request documentation changes do not require audit", () => {
  const result = evaluateAuditRequirement({
    eventName: "pull_request",
    changedFiles: ["docs/roadmap.md", "specs/111-quick-wins-green-main/spec.md"],
  });

  assert.equal(result.required, false);
  assert.deepEqual(result.dependencyFiles, []);
});

test("pull request dependency metadata changes require audit", () => {
  const result = evaluateAuditRequirement({
    eventName: "pull_request",
    changedFiles: ["docs/roadmap.md", "packages/backend/package.json"],
  });

  assert.equal(result.required, true);
  assert.deepEqual(result.dependencyFiles, ["packages/backend/package.json"]);
});

test("unknown or failed pull request diffs fail closed to requiring audit", () => {
  for (const changedFiles of [null, undefined]) {
    const result = evaluateAuditRequirement({ eventName: "pull_request", changedFiles });
    assert.equal(result.required, true);
    assert.equal(result.reason, "diff-unavailable");
  }
});

test("diff arguments disable rename detection so old and new paths remain visible", () => {
  const args = buildDiffArgs("a".repeat(40), "b".repeat(40));

  assert.ok(args.includes("--no-renames"));
  assert.ok(args.includes("--name-only"));
  assert.ok(args.includes(`${"a".repeat(40)}...${"b".repeat(40)}`));
});

test("classifyChangedFiles preserves all dependency matches in sorted input order", () => {
  const result = classifyChangedFiles([
    "docs/a.md",
    "pnpm-lock.yaml",
    "packages/backend/package.json",
    "pnpm-workspace.yaml",
  ]);

  assert.deepEqual(result.dependencyFiles, [
    "pnpm-lock.yaml",
    "packages/backend/package.json",
    "pnpm-workspace.yaml",
  ]);
  assert.equal(result.required, true);
});

test("CLI rejects malformed invocation", () => {
  assert.throws(
    () => execFileSync(process.execPath, ["scripts/ci/detect-dependency-metadata-changes.mjs"], {
      cwd: process.cwd(),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }),
    /Command failed|nonzero|usage|required/i,
  );
});
