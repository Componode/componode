import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  parseChangesetFrontmatter,
  validateReleaseInputs,
} from "../validate-release-inputs.mjs";
import {
  listWorkingTreeChangedFiles,
  validateComputedVersion,
} from "../validate-computed-version.mjs";
import { versionAtRef } from "../release-git.mjs";

function changeset(body) {
  return `---\n${body}\n---\n\nRelease note.\n`;
}

function validConfig() {
  return {
    ignore: ["@componode/*"],
    privatePackages: true,
  };
}

test("parseChangesetFrontmatter extracts package bump entries", () => {
  const parsed = parseChangesetFrontmatter(
    changeset('"componode": patch'),
  );

  assert.deepEqual(parsed, { componode: "patch" });
});

test("valid exact-componode changesets pass release input validation", () => {
  const result = validateReleaseInputs({
    config: validConfig(),
    changesets: [
      { filename: "big-change.md", content: changeset('"componode": minor') },
    ],
  });

  assert.deepEqual(result.errors, []);
});

test("zero active changesets are valid because release preparation has a fallback", () => {
  const result = validateReleaseInputs({
    config: validConfig(),
    changesets: [],
  });

  assert.deepEqual(result.errors, []);
});

test("sub-package-only changesets are rejected", () => {
  const result = validateReleaseInputs({
    config: validConfig(),
    changesets: [
      {
        filename: "agent-only.md",
        content: changeset('"@componode/agent": patch'),
      },
    ],
  });

  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /exactly `componode`/);
});

test("mixed product and sub-package changesets are rejected", () => {
  const result = validateReleaseInputs({
    config: validConfig(),
    changesets: [
      {
        filename: "mixed.md",
        content: changeset('"componode": patch\n"@componode/core": patch'),
      },
    ],
  });

  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /exactly `componode`/);
});

test("invalid bump levels are rejected", () => {
  const result = validateReleaseInputs({
    config: validConfig(),
    changesets: [
      { filename: "bad.md", content: changeset('"componode": prerelease') },
    ],
  });

  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /major.*minor.*patch/);
});

test("release input validation requires @componode/* ignore and private root versioning", () => {
  for (const config of [
    { ignore: [], privatePackages: true },
    { ignore: ["@componode/*"], privatePackages: false },
    { ignore: ["@componode/*"], privatePackages: { version: false, tag: false } },
  ]) {
    const result = validateReleaseInputs({ config, changesets: [] });
    assert.notEqual(result.errors.length, 0);
  }

  const objectConfig = validateReleaseInputs({
    config: {
      ignore: ["@componode/*"],
      privatePackages: { version: true, tag: false },
    },
    changesets: [],
  });
  assert.deepEqual(objectConfig.errors, []);
});

test("changeset version executable fixture changes only the root product version", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "changeset-version-"));
  try {
    fs.mkdirSync(path.join(dir, "packages", "core"), { recursive: true });
    fs.mkdirSync(path.join(dir, ".changeset"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "package.json"),
      `${JSON.stringify({ name: "componode", version: "1.3.0", private: true }, null, 2)}\n`,
    );
    fs.writeFileSync(path.join(dir, "pnpm-workspace.yaml"), "packages:\n  - .\n  - packages/*\n");
    fs.writeFileSync(
      path.join(dir, "packages", "core", "package.json"),
      `${JSON.stringify({ name: "@componode/core", version: "1.2.0", private: true }, null, 2)}\n`,
    );
    fs.writeFileSync(
      path.join(dir, ".changeset", "config.json"),
      `${JSON.stringify({
        changelog: "@changesets/cli/changelog",
        commit: false,
        fixed: [],
        linked: [],
        access: "public",
        baseBranch: "main",
        updateInternalDependencies: "patch",
        ignore: ["@componode/*"],
        privatePackages: true,
      }, null, 2)}\n`,
    );
    fs.writeFileSync(
      path.join(dir, ".changeset", "product-change.md"),
      changeset('"componode": minor'),
    );

    const repoRoot = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../..",
    );
    execFileSync(
      process.execPath,
      [path.join(repoRoot, "node_modules", "@changesets", "cli", "bin.js"), "version"],
      { cwd: dir, stdio: "pipe" },
    );

    const rootPackage = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    const corePackage = JSON.parse(
      fs.readFileSync(path.join(dir, "packages", "core", "package.json"), "utf8"),
    );
    assert.equal(rootPackage.version, "1.4.0");
    assert.equal(corePackage.version, "1.2.0");
    assert.equal(fs.existsSync(path.join(dir, "packages", "core", "CHANGELOG.md")), false);
    assert.equal(fs.existsSync(path.join(dir, ".changeset", "product-change.md")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("validateComputedVersion accepts a strictly higher product version with no sub-package release files", () => {
  const result = validateComputedVersion({
    beforeVersion: "1.3.0",
    afterVersion: "1.3.1",
    changedFiles: ["package.json", "CHANGELOG.md", ".changeset/example.md"],
  });

  assert.deepEqual(result.errors, []);
});

test("validateComputedVersion rejects an unchanged product version", () => {
  const result = validateComputedVersion({
    beforeVersion: "1.3.0",
    afterVersion: "1.3.0",
    changedFiles: [],
  });

  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /not higher/i);
});

test("validateComputedVersion rejects a lower product version", () => {
  const result = validateComputedVersion({
    beforeVersion: "1.3.0",
    afterVersion: "1.2.9",
    changedFiles: ["package.json"],
  });

  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /not higher/i);
});

for (const filename of [
  "packages/agent/package.json",
  "packages/backend/CHANGELOG.md",
]) {
  test(`validateComputedVersion rejects sub-package release file ${filename}`, () => {
    const result = validateComputedVersion({
      beforeVersion: "1.3.0",
      afterVersion: "1.3.1",
      changedFiles: ["package.json", filename],
    });

    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0], /sub-package release file/i);
  });
}

test("validateComputedVersion rejects leading-zero computed versions as non-strict semver", () => {
  const result = validateComputedVersion({
    beforeVersion: "1.3.0",
    afterVersion: "1.03.1",
    changedFiles: ["package.json"],
  });

  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /stable X\.Y\.Z semver/i);
});

test("listWorkingTreeChangedFiles lists untracked sub-package release files", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "computed-version-"));
  try {
    execFileSync("git", ["init"], { cwd: dir, stdio: "ignore" });
    const untracked = path.join(dir, "packages", "agent");
    fs.mkdirSync(untracked, { recursive: true });
    fs.writeFileSync(path.join(untracked, "package.json"), "{}\n");

    assert.deepEqual(listWorkingTreeChangedFiles(dir), [
      "packages/agent/package.json",
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("versionAtRef reads the root product version from an exact git ref", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "release-git-"));
  try {
    execFileSync("git", ["init"], { cwd: dir, stdio: "ignore" });
    fs.writeFileSync(path.join(dir, "package.json"), '{"version":"1.3.0"}\n');
    execFileSync("git", ["add", "package.json"], { cwd: dir });
    execFileSync(
      "git",
      ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "initial"],
      { cwd: dir, stdio: "ignore" },
    );

    assert.equal(versionAtRef("HEAD", { cwd: dir }), "1.3.0");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
