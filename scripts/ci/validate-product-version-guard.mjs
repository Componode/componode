#!/usr/bin/env node
import { pathToFileURL } from "node:url";
import { versionAtRef } from "./release-git.mjs";
import { isStableSemver } from "./release-semver.mjs";

const RELEASE_PREP_AUTHOR = "componode-release-prep[bot]";

export function evaluateProductVersionGuard({
  eventName,
  baseVersion,
  headVersion,
  prAuthor = "",
  headRef = "",
}) {
  if (!isStableSemver(baseVersion) || !isStableSemver(headVersion)) {
    return { ok: false, reason: "invalid-version" };
  }

  if (baseVersion === headVersion) {
    return { ok: true, reason: "version-unchanged" };
  }

  if (eventName === "push") {
    return { ok: true, reason: "push-event" };
  }

  if (eventName !== "pull_request") {
    return { ok: false, reason: "unsupported-event" };
  }

  const expectedBranch = `chore/version-v${headVersion}`;
  if (prAuthor === RELEASE_PREP_AUTHOR && headRef === expectedBranch) {
    return { ok: true, reason: "authorized-version-pr" };
  }

  return { ok: false, reason: "unauthorized-version-change" };
}

function guardFromEnvironment() {
  const eventName = process.env.EVENT_NAME ?? process.env.GITHUB_EVENT_NAME ?? "";
  const headSha = process.env.HEAD_SHA ?? process.env.GITHUB_SHA ?? "HEAD";
  const headVersion = versionAtRef(headSha);
  let baseVersion = headVersion;

  if (eventName === "pull_request") {
    const baseSha = process.env.BASE_SHA;
    if (!baseSha) throw new Error("BASE_SHA is required for pull_request validation");
    baseVersion = versionAtRef(baseSha);
  }

  return {
    result: evaluateProductVersionGuard({
      eventName,
      baseVersion,
      headVersion,
      prAuthor: process.env.PR_AUTHOR ?? "",
      headRef: process.env.HEAD_REF ?? "",
    }),
    headVersion,
  };
}

function messageFor(result, headVersion) {
  if (result.ok) return `product version guard passed: ${result.reason}`;
  return `product version guard failed: ${result.reason}; only ${RELEASE_PREP_AUTHOR} using chore/version-v${headVersion || "X.Y.Z"} may change the root product version`;
}

function main() {
  const { result, headVersion } = guardFromEnvironment();
  const message = messageFor(result, headVersion);
  if (!result.ok) {
    console.error(`::error::${message}`);
    process.exit(1);
  }
  console.log(message);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
