import test from "node:test";
import assert from "node:assert/strict";

import {
  REQUIRED_RELEASE_CHECKS,
  evaluateReleaseEvidence,
  selectLatestCheckRuns,
  waitForReleaseEvidence,
} from "../wait-for-release-evidence.mjs";

function run(name, id, status = "completed", conclusion = "success") {
  return {
    name,
    id,
    status,
    conclusion,
    started_at: new Date(id * 1000).toISOString(),
    html_url: `https://example.test/check-runs/${id}`,
  };
}

function successfulRuns() {
  return REQUIRED_RELEASE_CHECKS.map((name, index) =>
    run(name, index + 1),
  );
}

test("required release check names are the ratified aggregate and analysis gates", () => {
  assert.deepEqual(REQUIRED_RELEASE_CHECKS, [
    "check",
    "e2e",
    "Analyze (javascript-typescript)",
    "Analyze (actions)",
  ]);
});

test("selectLatestCheckRuns chooses the highest-id run for repeated check names", () => {
  const runs = [
    run("check", 10, "completed", "failure"),
    run("check", 12, "completed", "success"),
    run("check", 11, "completed", "cancelled"),
    run("e2e", 9),
  ];

  const latest = selectLatestCheckRuns(runs, ["check", "e2e"]);

  assert.equal(latest.get("check")?.id, 12);
  assert.equal(latest.get("e2e")?.id, 9);
});

test("evaluateReleaseEvidence succeeds only when every required latest run succeeded", () => {
  const result = evaluateReleaseEvidence(successfulRuns());

  assert.equal(result.state, "success");
  assert.deepEqual(result.failed, []);
  assert.deepEqual(result.pending, []);
  assert.deepEqual(result.missing, []);
});

test("evaluateReleaseEvidence treats absent required evidence as pending, not success", () => {
  const result = evaluateReleaseEvidence(successfulRuns().slice(0, 2));

  assert.equal(result.state, "pending");
  assert.deepEqual(result.missing, [
    "Analyze (javascript-typescript)",
    "Analyze (actions)",
  ]);
});

test("evaluateReleaseEvidence treats incomplete required evidence as pending", () => {
  const runs = successfulRuns();
  runs[1] = run("e2e", 99, "in_progress", null);
  const result = evaluateReleaseEvidence(runs);

  assert.equal(result.state, "pending");
  assert.deepEqual(result.pending, ["e2e"]);
});

test("evaluateReleaseEvidence uses latest repeated evidence rather than stale failure", () => {
  const runs = [
    ...successfulRuns(),
    run("check", 50, "completed", "failure"),
    run("check", 51, "completed", "success"),
  ];
  const result = evaluateReleaseEvidence(runs);

  assert.equal(result.state, "success");
});

test("evaluateReleaseEvidence uses latest repeated evidence rather than stale success", () => {
  const runs = [
    ...successfulRuns(),
    run("check", 50, "completed", "success"),
    run("check", 51, "completed", "failure"),
  ];
  const result = evaluateReleaseEvidence(runs);

  assert.equal(result.state, "failed");
  assert.deepEqual(result.failed, ["check"]);
});

for (const conclusion of [
  "failure",
  "cancelled",
  "timed_out",
  "action_required",
  "skipped",
  "neutral",
]) {
  test(`evaluateReleaseEvidence fails closed for completed ${conclusion}`, () => {
    const runs = successfulRuns();
    runs[0] = run("check", 99, "completed", conclusion);
    const result = evaluateReleaseEvidence(runs);

    assert.equal(result.state, "failed");
    assert.deepEqual(result.failed, ["check"]);
  });
}

test("waitForReleaseEvidence polls through missing evidence until success", async () => {
  const responses = [
    successfulRuns().slice(0, 1),
    successfulRuns(),
  ];
  const sleeps = [];
  const result = await waitForReleaseEvidence({
    repo: "owner/repo",
    sha: "a".repeat(40),
    token: "secret-token",
    timeoutMinutes: 1,
    pollIntervalMs: 5,
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ check_runs: responses.shift() ?? successfulRuns() }),
    }),
    sleepImpl: async (ms) => {
      sleeps.push(ms);
    },
    log: { info() {}, error() {} },
  });

  assert.equal(result.state, "success");
  assert.deepEqual(sleeps, [5]);
});

test("waitForReleaseEvidence stops immediately on failed evidence", async () => {
  let calls = 0;
  const runs = successfulRuns();
  runs[0] = run("check", 99, "completed", "cancelled");

  await assert.rejects(
    waitForReleaseEvidence({
      repo: "owner/repo",
      sha: "a".repeat(40),
      token: "secret-token",
      timeoutMinutes: 1,
      pollIntervalMs: 5,
      fetchImpl: async () => {
        calls += 1;
        return {
          ok: true,
          json: async () => ({ check_runs: runs }),
        };
      },
      sleepImpl: async () => {},
      log: { info() {}, error() {} },
    }),
    /failed/i,
  );
  assert.equal(calls, 1);
});

test("waitForReleaseEvidence times out nonzero when evidence remains pending", async () => {
  let now = 0;
  await assert.rejects(
    waitForReleaseEvidence({
      repo: "owner/repo",
      sha: "a".repeat(40),
      token: "secret-token",
      timeoutMinutes: 0.01,
      pollIntervalMs: 10,
      now: () => now,
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({ check_runs: [] }),
      }),
      sleepImpl: async () => {
        now += 1000;
      },
      log: { info() {}, error() {} },
    }),
    /timed out/i,
  );
});

test("waitForReleaseEvidence does not include the token in API errors", async () => {
  await assert.rejects(
    waitForReleaseEvidence({
      repo: "owner/repo",
      sha: "a".repeat(40),
      token: "secret-token",
      timeoutMinutes: 1,
      fetchImpl: async () => ({
        ok: false,
        status: 401,
        statusText: "secret-token unauthorized",
        text: async () => "bad secret-token credentials",
      }),
      sleepImpl: async () => {},
      log: { info() {}, error() {} },
    }),
    (error) => {
      assert.equal(error.message.includes("secret-token"), false);
      return true;
    },
  );
});
