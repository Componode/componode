#!/usr/bin/env node
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { git, versionAtRef } from "./release-git.mjs";
import { compareSemver, isStableSemver } from "./release-semver.mjs";

export { compareSemver };

function stableTags(tags) {
  return tags.filter((tag) => /^v\d+\.\d+\.\d+$/.test(tag));
}

export function highestApplicableTag(tags, branch) {
  let candidates = stableTags(tags);
  const line = /^release\/(\d+)\.(\d+)$/.exec(branch ?? "");
  if (line) {
    const prefix = `v${line[1]}.${line[2]}.`;
    candidates = candidates.filter((tag) => tag.startsWith(prefix));
  }
  if (candidates.length === 0) return null;
  return candidates.sort((a, b) => compareSemver(a.slice(1), b.slice(1)))[
    candidates.length - 1
  ];
}

function assertStableVersion(version, label = "package.json version") {
  if (!isStableSemver(version)) {
    throw new Error(`${label} '${version}' is not stable semver X.Y.Z.`);
  }
}

export function evaluatePushDetection({
  branch,
  currentVersion,
  parentVersion,
  tags,
  sha,
}) {
  if (branch !== "main" && !/^release\/\d+\.\d+$/.test(branch ?? "")) {
    throw new Error(`Unexpected release-publish branch '${branch}'.`);
  }
  assertStableVersion(currentVersion);
  assertStableVersion(parentVersion, "parent package.json version");

  const tag = `v${currentVersion}`;
  const line = /^release\/(\d+)\.(\d+)$/.exec(branch);
  if (line) {
    const patchLine = new RegExp(`^${line[1]}\\.${line[2]}\\.\\d+$`);
    if (!patchLine.test(currentVersion)) {
      throw new Error(
        `Declared version ${currentVersion} does not belong to patch line ${branch}.`,
      );
    }
  }

  const base = { publish: false, tag, version: currentVersion, sha };
  if (tags.includes(tag)) {
    return { ...base, reason: "tag-exists" };
  }

  const highest = highestApplicableTag(tags, branch);
  if (highest) {
    const comparison = compareSemver(currentVersion, highest.slice(1));
    if (comparison < 0) {
      throw new Error(
        `Declared version ${currentVersion} is behind highest applicable tag ${highest}; branch state is inconsistent.`,
      );
    }
  }

  if (parentVersion === currentVersion) {
    return { ...base, reason: "non-version-commit" };
  }

  return { ...base, publish: true, reason: "version-bump-commit" };
}

export function evaluateManualRepair({ inputTag, tagExists, tagSha, declaredVersion }) {
  if (!/^v\d+\.\d+\.\d+$/.test(inputTag ?? "")) {
    throw new Error(
      `Dispatch tag '${inputTag}' must be a stable semver tag vX.Y.Z.`,
    );
  }
  if (!tagExists) {
    throw new Error(
      `Dispatch tag '${inputTag}' does not exist. Refusing to create a manual release through the repair path.`,
    );
  }
  if (!/^[0-9a-f]{40}$/i.test(tagSha ?? "")) {
    throw new Error(`Dispatch tag '${inputTag}' did not resolve to an exact commit.`);
  }
  if (declaredVersion !== undefined && declaredVersion !== inputTag.slice(1)) {
    throw new Error(
      `Dispatch tag '${inputTag}' points at a commit that declares product version '${declaredVersion}', not '${inputTag.slice(1)}'.`,
    );
  }
  return {
    publish: true,
    tag: inputTag,
    version: inputTag.slice(1),
    sha: tagSha,
    reason: "manual-repair",
  };
}

function writeOutputs(result) {
  const lines = [
    `publish=${result.publish}`,
    `tag=${result.tag}`,
    `version=${result.version}`,
    `sha=${result.sha}`,
    `reason=${result.reason}`,
  ];
  const outputPath = process.env.GITHUB_OUTPUT;
  if (outputPath) {
    fs.appendFileSync(outputPath, `${lines.join("\n")}\n`);
  } else {
    console.log(lines.join("\n"));
  }
}

function detectFromEnvironment() {
  const eventName = process.env.EVENT_NAME ?? process.env.GITHUB_EVENT_NAME;
  if (eventName === "workflow_dispatch") {
    const inputTag = process.env.INPUT_TAG ?? "";
    let tagExists = false;
    try {
      git(["rev-parse", "--quiet", "--verify", `refs/tags/${inputTag}`]);
      tagExists = true;
    } catch {
      tagExists = false;
    }
    const tagSha = tagExists ? git(["rev-list", "-n", "1", inputTag]) : "";
    const declaredVersion = tagExists ? versionAtRef(tagSha) : undefined;
    return evaluateManualRepair({ inputTag, tagExists, tagSha, declaredVersion });
  }

  const sha = process.env.PUSH_SHA ?? process.env.GITHUB_SHA ?? git(["rev-parse", "HEAD"]);
  const branch = process.env.BRANCH ?? process.env.GITHUB_REF_NAME ?? "";
  const currentVersion = versionAtRef(sha);
  let parentVersion;
  try {
    parentVersion = versionAtRef(`${sha}^`);
  } catch (error) {
    throw new Error(
      `Cannot read parent package.json version for ${sha}; release detection requires a parent commit (${error.message})`,
    );
  }
  const tags = git(["tag", "-l", "v*"]).split("\n").filter(Boolean);
  return evaluatePushDetection({
    branch,
    currentVersion,
    parentVersion,
    tags,
    sha,
  });
}

function main() {
  const result = detectFromEnvironment();
  writeOutputs(result);
  console.log(
    result.publish
      ? `Release ${result.tag} is pending publication at ${result.sha}.`
      : `No release pending for ${result.tag}: ${result.reason}.`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
