#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export function normalizeSpecPath(file) {
  const normalized = String(file ?? "").replace(/\\/g, "/").replace(/^\.\//, "");
  return normalized.startsWith("playwright/") ? normalized.slice("playwright/".length) : normalized;
}

export function parseShardArgs(argv) {
  const values = {};
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index];
    const raw = argv[index + 1];
    if (!["--index", "--count"].includes(key) || raw === undefined || raw.startsWith("--")) {
      throw new Error("usage: node scripts/ci/playwright-desktop-shard-files.mjs --index <one-based-index> --count <count>");
    }
    values[key.slice(2)] = Number(raw);
  }
  const { index, count } = values;
  if (!Number.isInteger(count) || count <= 0) throw new Error("count must be a positive integer");
  if (!Number.isInteger(index) || index < 1 || index > count) throw new Error("index must be a one-based integer within count");
  return { index, count };
}

export function assignShardFiles(files, count) {
  if (!Number.isInteger(count) || count <= 0) throw new Error("count must be a positive integer");
  const entries = files.map((entry) => ({
    path: normalizeSpecPath(entry.path),
    weight: Math.max(1, Number(entry.weight) || 1),
  }));
  const shards = Array.from({ length: count }, () => []);
  const totals = Array.from({ length: count }, () => 0);
  const sorted = [...entries].sort((left, right) => right.weight - left.weight || left.path.localeCompare(right.path));

  for (const entry of sorted) {
    let target = 0;
    for (let index = 1; index < count; index += 1) {
      if (
        totals[index] < totals[target] ||
        (totals[index] === totals[target] && shards[index].length < shards[target].length)
      ) {
        target = index;
      }
    }
    shards[target].push(entry);
    totals[target] += entry.weight;
  }

  for (const shard of shards) shard.sort((left, right) => left.path.localeCompare(right.path));
  return shards;
}

function lineCount(text) {
  if (text.length === 0) return 1;
  const lines = text.split(/\r?\n/).length;
  return text.endsWith("\n") ? lines - 1 : lines;
}

export function collectSpecFiles(playwrightDir) {
  const base = path.join(playwrightDir, "tests");
  const files = [];
  function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(absolute);
      } else if (entry.isFile() && entry.name.endsWith(".spec.ts")) {
        const relative = path.relative(playwrightDir, absolute).split(path.sep).join("/");
        files.push({ path: relative, weight: lineCount(fs.readFileSync(absolute, "utf8")) });
      }
    }
  }
  walk(base);
  return files.sort((left, right) => left.path.localeCompare(right.path));
}

function repoRoot() {
  return path.resolve(fileURLToPath(new URL(".", import.meta.url)), "..", "..");
}

export function resolveShardFiles(argv, root = repoRoot()) {
  const { index, count } = parseShardArgs(argv);
  const entries = collectSpecFiles(path.join(root, "playwright"));
  const shards = assignShardFiles(entries, count);
  const selected = shards[index - 1] ?? [];
  if (selected.length === 0) throw new Error(`shard ${index}/${count} has no assigned spec files`);
  return selected.map((entry) => entry.path);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(resolveShardFiles(process.argv.slice(2)).join("\n"));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
