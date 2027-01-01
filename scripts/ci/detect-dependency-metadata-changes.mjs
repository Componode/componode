#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const DEPENDENCY_BASENAMES = new Set([
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  ".npmrc",
]);

function normalizePath(file) {
  return String(file ?? "").replace(/\\/g, "/").replace(/^\.\//, "");
}

export function isDependencyMetadataPath(file) {
  const normalized = normalizePath(file);
  const basename = normalized.split("/").at(-1);
  return DEPENDENCY_BASENAMES.has(basename);
}

export function classifyChangedFiles(changedFiles) {
  if (!Array.isArray(changedFiles)) {
    return {
      required: true,
      reason: "diff-unavailable",
      dependencyFiles: [],
    };
  }
  const dependencyFiles = changedFiles.filter(isDependencyMetadataPath);
  return {
    required: dependencyFiles.length > 0,
    reason: dependencyFiles.length > 0 ? "dependency-metadata-changed" : "no-dependency-metadata",
    dependencyFiles,
  };
}

export function evaluateAuditRequirement({ eventName, changedFiles }) {
  if (eventName !== "pull_request") {
    return {
      required: true,
      reason: "non-pull-request-event",
      dependencyFiles: [],
    };
  }
  return classifyChangedFiles(changedFiles);
}

export function buildDiffArgs(baseSha, headSha) {
  return ["diff", "--no-renames", "--name-only", `${baseSha}...${headSha}`];
}

function usage() {
  return "usage: node scripts/ci/detect-dependency-metadata-changes.mjs --event-name <event> [--base-sha <sha> --head-sha <sha>]";
}

export function parseCliArgs(argv) {
  const values = {};
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    const value = argv[index + 1];
    if (!["--event-name", "--base-sha", "--head-sha"].includes(key) || !value || value.startsWith("--")) {
      throw new Error(usage());
    }
    values[key.slice(2).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = value;
  }
  if (!values.eventName) throw new Error(usage());
  if (values.eventName === "pull_request") {
    for (const key of ["baseSha", "headSha"]) {
      if (!/^[0-9a-f]{40}$/i.test(values[key] ?? "")) {
        throw new Error(`${usage()}; pull_request requires full base/head SHAs`);
      }
    }
  }
  return values;
}

function changedFilesForPullRequest(baseSha, headSha) {
  const output = execFileSync("git", buildDiffArgs(baseSha, headSha), {
    cwd: process.cwd(),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function writeOutputs(result) {
  const files = result.dependencyFiles.join("\n");
  const lines = [
    `required=${result.required}`,
    `reason=${result.reason}`,
    `files<<componode-dependency-files\n${files}\ncomponode-dependency-files`,
  ];
  const outputPath = process.env.GITHUB_OUTPUT;
  if (outputPath) {
    fs.appendFileSync(outputPath, `${lines.join("\n")}\n`);
  } else {
    console.log(lines.join("\n"));
  }
}

export function detectDependencyMetadataChanges(argv = process.argv.slice(2)) {
  const args = parseCliArgs(argv);
  let changedFiles = null;
  if (args.eventName === "pull_request") {
    try {
      changedFiles = changedFilesForPullRequest(args.baseSha, args.headSha);
    } catch {
      changedFiles = null;
    }
  }
  return evaluateAuditRequirement({ eventName: args.eventName, changedFiles });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    writeOutputs(detectDependencyMetadataChanges());
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
