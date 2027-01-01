#!/usr/bin/env node
import { pathToFileURL } from "node:url";

export const REQUIRED_RELEASE_CHECKS = [
  "check",
  "e2e",
  "Analyze (javascript-typescript)",
  "Analyze (actions)",
];

const COMPLETED = "completed";

export function selectLatestCheckRuns(
  checkRuns,
  requiredNames = REQUIRED_RELEASE_CHECKS,
) {
  const latest = new Map();
  for (const name of requiredNames) {
    const candidates = checkRuns.filter((run) => run?.name === name);
    if (candidates.length === 0) continue;
    candidates.sort((a, b) => Number(a.id ?? 0) - Number(b.id ?? 0));
    latest.set(name, candidates[candidates.length - 1]);
  }
  return latest;
}

export function evaluateReleaseEvidence(
  checkRuns,
  requiredNames = REQUIRED_RELEASE_CHECKS,
) {
  const latest = selectLatestCheckRuns(checkRuns, requiredNames);
  const checks = [];
  const missing = [];
  const pending = [];
  const failed = [];

  for (const name of requiredNames) {
    const run = latest.get(name);
    if (!run) {
      missing.push(name);
      checks.push({ name, state: "missing" });
      continue;
    }

    if (run.status !== COMPLETED) {
      pending.push(name);
      checks.push({
        name,
        state: "pending",
        id: run.id,
        status: run.status,
        conclusion: run.conclusion ?? null,
        url: run.html_url,
      });
      continue;
    }

    if (run.conclusion === "success") {
      checks.push({
        name,
        state: "success",
        id: run.id,
        status: run.status,
        conclusion: run.conclusion,
        url: run.html_url,
      });
    } else {
      failed.push(name);
      checks.push({
        name,
        state: "failed",
        id: run.id,
        status: run.status,
        conclusion: run.conclusion ?? null,
        url: run.html_url,
      });
    }
  }

  return {
    state: failed.length > 0 ? "failed" : missing.length + pending.length > 0 ? "pending" : "success",
    checks,
    missing,
    pending,
    failed,
  };
}

function nextLink(headers) {
  const link = headers?.get?.("link");
  if (!link) return null;
  for (const part of link.split(",")) {
    const match = part.match(/<([^>]+)>\s*;\s*rel="next"/);
    if (match) return match[1];
  }
  return null;
}

export async function fetchCheckRuns({ repo, sha, token, fetchImpl = fetch }) {
  const runs = [];
  let url = `https://api.github.com/repos/${repo}/commits/${sha}/check-runs?per_page=100`;
  while (url) {
    const response = await fetchImpl(url, {
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${token}`,
        "x-github-api-version": "2022-11-28",
      },
    });
    if (!response.ok) {
      throw new Error(
        `GitHub check-runs API request failed with status ${response.status}`,
      );
    }
    const data = await response.json();
    runs.push(...(data.check_runs ?? []));
    url = nextLink(response.headers);
  }
  return runs;
}

function formatCheckStates(result) {
  return result.checks
    .map((check) => {
      if (check.state === "missing") return `${check.name}=missing`;
      return `${check.name}=${check.state}(${check.status ?? "completed"}/${check.conclusion ?? "pending"})`;
    })
    .join(", ");
}

export async function waitForReleaseEvidence({
  repo,
  sha,
  token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN,
  timeoutMinutes = 60,
  pollIntervalMs = 30_000,
  fetchImpl = fetch,
  sleepImpl = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = Date.now,
  log = console,
  requiredNames = REQUIRED_RELEASE_CHECKS,
}) {
  if (!repo) throw new Error("repository is required");
  if (!/^[0-9a-f]{40}$/i.test(sha ?? "")) {
    throw new Error("exact 40-character commit sha is required");
  }
  if (!token) throw new Error("GH_TOKEN or GITHUB_TOKEN is required");

  const deadline = now() + timeoutMinutes * 60_000;
  for (;;) {
    const checkRuns = await fetchCheckRuns({ repo, sha, token, fetchImpl });
    const result = evaluateReleaseEvidence(checkRuns, requiredNames);
    const summary = formatCheckStates(result);

    if (result.state === "success") {
      log.info(`release evidence succeeded for ${sha}: ${summary}`);
      return result;
    }
    if (result.state === "failed") {
      log.error(`release evidence failed for ${sha}: ${summary}`);
      throw new Error(`Required release evidence failed for ${sha}: ${result.failed.join(", ")}`);
    }

    if (now() >= deadline) {
      log.error(`release evidence timed out for ${sha}: ${summary}`);
      throw new Error(`Timed out waiting for required release evidence for ${sha}`);
    }

    log.info(`release evidence pending for ${sha}: ${summary}`);
    await sleepImpl(pollIntervalMs);
  }
}

function parseArgs(argv) {
  const args = { timeoutMinutes: 60 };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--repo") args.repo = argv[++index];
    else if (arg === "--sha") args.sha = argv[++index];
    else if (arg === "--timeout-minutes") args.timeoutMinutes = Number(argv[++index]);
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (!Number.isFinite(args.timeoutMinutes) || args.timeoutMinutes <= 0) {
    throw new Error("--timeout-minutes must be a positive number");
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  await waitForReleaseEvidence(args);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`::error::${error.message}`);
    process.exit(1);
  });
}
