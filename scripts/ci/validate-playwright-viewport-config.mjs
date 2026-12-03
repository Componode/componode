#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const failures = [];
const passes = [];

function pass(message) {
  passes.push(message);
}

function fail(message) {
  failures.push(message);
}

function check(condition, message) {
  if (condition) pass(message);
  else fail(message);
}

function readText(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function listFiles(dir, predicate) {
  const absolute = path.join(root, dir);
  const out = [];
  function walk(current) {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (predicate(full)) out.push(full);
    }
  }
  walk(absolute);
  return out;
}

function projectBlock(config, name) {
  const marker = `name: '${name}'`;
  const index = config.indexOf(marker);
  if (index < 0) return "";
  return config.slice(index, index + 900);
}

const configPath = "playwright/playwright.config.ts";
const config = readText(configPath);

check(!config.includes("chromium-narrow"), `${configPath} does not define chromium-narrow`);

const projectNames = [...config.matchAll(/name:\s*'([^']+)'/g)].map((match) => match[1]);
for (const required of ["chromium-desktop", "firefox-smoke", "webkit-smoke"]) {
  check(projectNames.includes(required), `${configPath} retains ${required}`);
}
check(
  projectNames.filter((name) => name.startsWith("chromium")).length === 1,
  `${configPath} has exactly one Chromium project`,
);
check(projectNames.length === 3, `${configPath} has exactly the desktop plus two smoke projects`);

for (const smoke of ["firefox-smoke", "webkit-smoke"]) {
  check(
    projectBlock(config, smoke).includes("grep: /@smoke/"),
    `${smoke} retains @smoke grep selection`,
  );
}

check(/workers:\s*1/.test(config), "Playwright workers remain serial (workers: 1)");
check(/fullyParallel:\s*false/.test(config), "Playwright fullyParallel remains false");
check(/retries:\s*1/.test(config), "Playwright retry count remains 1");
check(!config.includes("--shard"), `${configPath} introduces no sharding`);

const testFiles = listFiles("playwright/tests", (file) => file.endsWith(".ts"));
const narrowReferences = [];
for (const file of testFiles) {
  const text = fs.readFileSync(file, "utf8");
  if (text.includes("chromium-narrow")) {
    narrowReferences.push(path.relative(root, file));
  }
}
check(
  narrowReferences.length === 0,
  narrowReferences.length === 0
    ? "active Playwright tests contain no chromium-narrow references"
    : `active Playwright tests contain chromium-narrow references: ${narrowReferences.join(", ")}`,
);

const productMap = readText("playwright/tests/journeys/product-map.spec.ts");
const componentRelationships = readText("playwright/tests/journeys/component-relationships.spec.ts");
const appShell = readText("playwright/tests/journeys/app-shell.spec.ts");

check(
  /setViewportSize\(\{\s*width:\s*768/.test(productMap),
  "product-map horizontal-overflow coverage explicitly exercises 768px",
);
check(
  /setViewportSize\(\{\s*width:\s*768/.test(componentRelationships),
  "component-relationships horizontal-overflow coverage explicitly exercises 768px",
);
check(
  /setViewportSize\(\{\s*width:\s*767/.test(appShell),
  "app-shell navigation-drawer coverage explicitly exercises the sub-md viewport",
);
check(
  /navigation drawer/i.test(appShell),
  "targeted shell/navigation-drawer test is identifiable",
);
check(
  /horizontal overflow/i.test(productMap) && /horizontal overflow/i.test(componentRelationships),
  "horizontal-overflow responsive coverage remains identifiable on both topology surfaces",
);

for (const message of passes) console.log(`PASS ${message}`);
for (const message of failures) console.error(`FAIL ${message}`);
if (failures.length) {
  console.error(`playwright viewport config validation failed (${failures.length} finding${failures.length === 1 ? "" : "s"})`);
  process.exit(1);
}
console.log(`playwright viewport config validation passed (${passes.length} checks)`);
