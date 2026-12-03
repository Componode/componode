#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const configPath = path.join(process.cwd(), ".github/ci/playwright-desktop-shards.json");

function fail(message) {
  console.error(`::error::${message}`);
  process.exit(1);
}

let config;
try {
  config = JSON.parse(fs.readFileSync(configPath, "utf8"));
} catch (error) {
  fail(`Unable to read Playwright desktop shard config: ${error.message}`);
}

const count = config.desktopShardCount;
if (!Number.isInteger(count) || count < 1 || count > 12) {
  fail(`desktopShardCount must be an integer from 1 through 12; got ${JSON.stringify(count)}`);
}

const include = Array.from({ length: count }, (_, offset) => ({
  index: offset + 1,
  count,
}));

process.stdout.write(JSON.stringify({ include }));
