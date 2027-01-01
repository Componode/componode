#!/usr/bin/env node
import { pathToFileURL } from "node:url";

import {
  compareSemver,
  highestApplicableTag,
} from "./detect-release.mjs";
import { git } from "./release-git.mjs";
import { isStableSemver } from "./release-semver.mjs";

export function isLatestRelease(version, tags) {
  if (!isStableSemver(version)) {
    throw new Error(`release version '${version}' is not stable semver X.Y.Z`);
  }
  const highest = highestApplicableTag(tags, "main");
  return highest === null || compareSemver(version, highest.slice(1)) >= 0;
}

function main() {
  const version = process.argv[2];
  if (!version) {
    throw new Error("usage: node scripts/ci/release-image-tags.mjs <version>");
  }
  const tags = git(["tag", "-l", "v*"]).split("\n").filter(Boolean);
  console.log(isLatestRelease(version, tags) ? "true" : "false");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
