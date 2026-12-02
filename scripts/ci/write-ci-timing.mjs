#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

function parseArgs(argv) {
  const args = {};
  for (let index = 2; index < argv.length; index += 1) {
    const key = argv[index];
    if (!key.startsWith("--")) {
      throw new Error(`Unexpected positional argument '${key}'`);
    }
    const value = argv[index + 1];
    if (value == null || value.startsWith("--")) {
      throw new Error(`Missing value for ${key}`);
    }
    args[key.slice(2)] = value;
    index += 1;
  }
  return args;
}

function required(args, key) {
  const value = args[key];
  if (!value) {
    throw new Error(`--${key} is required`);
  }
  return value;
}

function isoFromEpoch(epochMs) {
  return new Date(epochMs).toISOString();
}

try {
  const args = parseArgs(process.argv);
  const job = required(args, "job");
  const lane = required(args, "lane");
  const outcome = required(args, "outcome");
  const startedAt = required(args, "started-at");
  const startedAtMs = Number(required(args, "started-at-ms"));

  if (!Number.isFinite(startedAtMs) || startedAtMs < 0) {
    throw new Error(`--started-at-ms must be a non-negative number; got ${args["started-at-ms"]}`);
  }
  if (Number.isNaN(Date.parse(startedAt))) {
    throw new Error(`--started-at must be an ISO timestamp; got ${startedAt}`);
  }

  const endedAtMs = Date.now();
  const durationMs = endedAtMs - startedAtMs;
  if (!Number.isFinite(durationMs) || durationMs < 0) {
    throw new Error(`computed duration must be non-negative; got ${durationMs}`);
  }

  const output = args.output ?? path.join("ci-timing", `${lane}.json`);
  const document = {
    schema_version: 1,
    workflow: process.env.GITHUB_WORKFLOW ?? "local",
    run_id: process.env.GITHUB_RUN_ID ?? "local",
    run_attempt: process.env.GITHUB_RUN_ATTEMPT ?? "local",
    event_name: process.env.GITHUB_EVENT_NAME ?? "local",
    ref: process.env.GITHUB_REF ?? "local",
    sha: process.env.GITHUB_SHA ?? "local",
    job,
    lane,
    outcome,
    started_at: startedAt,
    ended_at: isoFromEpoch(endedAtMs),
    duration_ms: Math.round(durationMs),
    duration_seconds: Number((durationMs / 1000).toFixed(3)),
  };

  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, `${JSON.stringify(document, null, 2)}\n`, "utf8");

  if (process.env.GITHUB_STEP_SUMMARY) {
    const seconds = document.duration_seconds.toFixed(1);
    fs.appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `\n## CI timing\n\n| Job | Lane | Outcome | Duration | Started | Ended |\n| --- | --- | --- | ---: | --- | --- |\n| ${job} | ${lane} | ${outcome} | ${seconds}s | ${document.started_at} | ${document.ended_at} |\n`,
      "utf8",
    );
  }

  console.log(`Wrote CI timing for ${job}/${lane} to ${output}`);
} catch (error) {
  console.error(`::error::${error.message}`);
  process.exit(1);
}
