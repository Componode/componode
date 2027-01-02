#!/usr/bin/env node
import { pathToFileURL } from "node:url";

import {
  appendClassificationSummary,
  createClassificationDocument,
  writeJsonDocument,
} from "./classify-change.mjs";

function usage() {
  return "usage: node scripts/ci/write-change-classification-bootstrap.mjs --event-name <event> [--output <path>]";
}

export function parseBootstrapCliArgs(argv) {
  const values = {};
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    const value = argv[index + 1];
    if (!["--event-name", "--output"].includes(key) || !value || value.startsWith("--")) {
      throw new Error(usage());
    }
    values[key.slice(2).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = value;
  }
  if (!values.eventName) throw new Error(usage());
  return values;
}

export function createBootstrapClassificationDocument({ eventName, env = {} }) {
  if (!eventName) {
    throw new Error("eventName is required");
  }
  return createClassificationDocument({
    eventName,
    changedFiles: null,
    classifierSource: "base-unavailable",
    diffStatus: "unavailable",
    reason: "base-classifier-unavailable",
    env,
  });
}

export function runBootstrapCli(argv = process.argv.slice(2), env = process.env) {
  const args = parseBootstrapCliArgs(argv);
  const document = createBootstrapClassificationDocument({ eventName: args.eventName, env });
  if (args.output) {
    writeJsonDocument(document, args.output);
  } else {
    console.log(JSON.stringify(document, null, 2));
  }
  if (env.GITHUB_STEP_SUMMARY) {
    appendClassificationSummary(document, env.GITHUB_STEP_SUMMARY);
  }
  return document;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    runBootstrapCli();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
