#!/usr/bin/env node
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { git } from "./release-git.mjs";
import { compareSemver, isStableSemver } from "./release-semver.mjs";

const SUBPACKAGE_RELEASE_FILE = /^packages\/[^/]+\/(package\.json|CHANGELOG\.md)$/;

export function validateComputedVersion({
  beforeVersion,
  afterVersion,
  changedFiles,
}) {
  const errors = [];

  if (!isStableSemver(beforeVersion) || !isStableSemver(afterVersion)) {
    errors.push(
      `computed product versions must be stable X.Y.Z semver; before=\`${beforeVersion}\`, after=\`${afterVersion}\``,
    );
  } else if (compareSemver(afterVersion, beforeVersion) <= 0) {
    errors.push(
      `computed product version ${afterVersion} is not higher than the current product version ${beforeVersion}`,
    );
  }

  const subpackageFiles = changedFiles.filter((filename) =>
    SUBPACKAGE_RELEASE_FILE.test(filename),
  );
  if (subpackageFiles.length > 0) {
    errors.push(
      `sub-package release file changes are not allowed in product versioning: ${subpackageFiles.join(", ")}`,
    );
  }

  return { errors };
}

export function listWorkingTreeChangedFiles(cwd = process.cwd()) {
  const changed = new Set();
  for (const args of [
    ["diff", "--name-only"],
    ["diff", "--cached", "--name-only"],
    ["ls-files", "--others", "--exclude-standard"],
  ]) {
    for (const line of git(args, { cwd }).split("\n")) {
      const filename = line.trim();
      if (filename) changed.add(filename);
    }
  }
  return [...changed].sort();
}

function versionFromPackageJson(raw, label) {
  const version = JSON.parse(raw).version;
  if (typeof version !== "string") {
    throw new Error(`${label} does not contain a string version`);
  }
  return version;
}

function readComputedState() {
  const beforeVersion = versionFromPackageJson(
    git(["show", "HEAD:package.json"]),
    "HEAD:package.json",
  );
  const afterVersion = versionFromPackageJson(
    fs.readFileSync("package.json", "utf8"),
    "working-tree package.json",
  );
  const changedFiles = listWorkingTreeChangedFiles();
  return { beforeVersion, afterVersion, changedFiles };
}

function main() {
  const result = validateComputedVersion(readComputedState());
  if (result.errors.length > 0) {
    for (const error of result.errors) console.error(`::error::${error}`);
    process.exit(1);
  }
  console.log("computed product version validation passed");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
