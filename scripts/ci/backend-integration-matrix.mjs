#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const configPath = path.join(process.cwd(), ".github/ci/backend-integration-shards.json");

function fail(message) {
  console.error(`::error::${message}`);
  process.exit(1);
}

let config;
try {
  config = JSON.parse(fs.readFileSync(configPath, "utf8"));
} catch (error) {
  fail(`Unable to read backend integration shard config: ${error.message}`);
}

const count = config.backendIntegrationShardCount;
if (!Number.isInteger(count) || count < 6 || count > 8) {
  fail(`backendIntegrationShardCount must be an integer from 6 through 8; got ${JSON.stringify(count)}`);
}

const include = Array.from({ length: count }, (_, offset) => ({
  index: offset + 1,
  count,
}));

process.stdout.write(JSON.stringify({ include }));
