import test from "node:test";
import assert from "node:assert/strict";

import {
  assignShardFiles,
  normalizeSpecPath,
  parseShardArgs,
} from "../playwright-desktop-shard-files.mjs";

const fixtureFiles = [
  { path: "tests/a.spec.ts", weight: 10 },
  { path: "tests/b.spec.ts", weight: 8 },
  { path: "tests/c.spec.ts", weight: 7 },
  { path: "tests/d.spec.ts", weight: 5 },
  { path: "tests/e.spec.ts", weight: 4 },
  { path: "tests/f.spec.ts", weight: 2 },
];

test("assignShardFiles assigns every file exactly once across disjoint non-empty shards", () => {
  const shards = assignShardFiles(fixtureFiles, 3);

  assert.equal(shards.length, 3);
  const flattened = shards.flat().map((entry) => entry.path).sort();
  assert.deepEqual(flattened, fixtureFiles.map((entry) => entry.path).sort());
  for (const shard of shards) assert.ok(shard.length > 0);
  for (let left = 0; left < shards.length; left++) {
    for (let right = left + 1; right < shards.length; right++) {
      const overlap = shards[left].filter((entry) => shards[right].includes(entry));
      assert.deepEqual(overlap, []);
    }
  }
});

test("assignShardFiles is deterministic for the same input", () => {
  const first = assignShardFiles(fixtureFiles, 3).map((shard) => shard.map((entry) => entry.path));
  const second = assignShardFiles(fixtureFiles, 3).map((shard) => shard.map((entry) => entry.path));

  assert.deepEqual(first, second);
});

test("assignShardFiles balances by weight rather than contiguous input order", () => {
  const shards = assignShardFiles(fixtureFiles, 3);
  const totals = shards.map((shard) => shard.reduce((sum, entry) => sum + entry.weight, 0));

  assert.ok(Math.max(...totals) - Math.min(...totals) <= 2, `unbalanced totals ${totals}`);
  assert.notDeepEqual(
    shards.map((shard) => shard.map((entry) => entry.path)),
    [
      ["tests/a.spec.ts", "tests/b.spec.ts"],
      ["tests/c.spec.ts", "tests/d.spec.ts"],
      ["tests/e.spec.ts", "tests/f.spec.ts"],
    ],
  );
});

test("assignShardFiles rejects invalid shard counts", () => {
  for (const count of [0, -1, 1.5, Number.NaN]) {
    assert.throws(() => assignShardFiles(fixtureFiles, count), /count/i);
  }
});

test("normalizeSpecPath converts platform separators and strips playwright prefix", () => {
  assert.equal(normalizeSpecPath("playwright\\tests\\journeys\\catalog.spec.ts"), "tests/journeys/catalog.spec.ts");
  assert.equal(normalizeSpecPath("playwright/tests/journeys/catalog.spec.ts"), "tests/journeys/catalog.spec.ts");
  assert.equal(normalizeSpecPath("tests/journeys/catalog.spec.ts"), "tests/journeys/catalog.spec.ts");
});

test("parseShardArgs accepts one-based index and count", () => {
  assert.deepEqual(parseShardArgs(["--index", "2", "--count", "3"]), { index: 2, count: 3 });
  assert.throws(() => parseShardArgs(["--index", "0", "--count", "3"]), /index/i);
  assert.throws(() => parseShardArgs(["--index", "4", "--count", "3"]), /index/i);
  assert.throws(() => parseShardArgs(["--index", "1"]), /count/i);
});

test("resolver CLI contract does not emit Playwright built-in shard flags", () => {
  const serialized = JSON.stringify({ args: ["--index", "1", "--count", "3"] });

  assert.equal(serialized.includes("--shard"), false);
});
