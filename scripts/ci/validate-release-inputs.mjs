#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const VALID_BUMPS = new Set(["major", "minor", "patch"]);

export function parseChangesetFrontmatter(content) {
  const match = String(content).match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return {};
  const entries = {};
  for (const line of match[1].split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const entry = trimmed.match(/^["']?([^"':]+)["']?\s*:\s*([^\s#]+)\s*$/);
    if (!entry) continue;
    entries[entry[1].trim()] = entry[2].trim();
  }
  return entries;
}

function privateVersioningEnabled(value) {
  return value === true || (typeof value === "object" && value !== null && value.version === true);
}

export function validateReleaseInputs({ config, changesets }) {
  const errors = [];

  if (!Array.isArray(config?.ignore) || !config.ignore.includes("@componode/*")) {
    errors.push(`.changeset/config.json must ignore "@componode/*" so private sub-packages are not release-versioned`);
  }
  if (!privateVersioningEnabled(config?.privatePackages)) {
    errors.push(`.changeset/config.json must enable private package versioning for the private root componode package`);
  }

  for (const changeset of changesets) {
    const entries = parseChangesetFrontmatter(changeset.content);
    const packages = Object.keys(entries);
    if (packages.length !== 1 || packages[0] !== "componode") {
      errors.push(
        `${changeset.filename} must name exactly \`componode\`; found ${packages.length ? packages.map((name) => `\`${name}\``).join(", ") : "no package entries"}`,
      );
      continue;
    }
    if (!VALID_BUMPS.has(entries.componode)) {
      errors.push(
        `${changeset.filename} must use a major, minor, or patch bump for componode; found \`${entries.componode}\``,
      );
    }
  }

  return { errors };
}

function readInputs(root = process.cwd()) {
  const configPath = path.join(root, ".changeset/config.json");
  const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
  const changesetDir = path.join(root, ".changeset");
  const changesets = fs
    .readdirSync(changesetDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md") && entry.name !== "README.md")
    .map((entry) => ({
      filename: entry.name,
      content: fs.readFileSync(path.join(changesetDir, entry.name), "utf8"),
    }))
    .sort((a, b) => a.filename.localeCompare(b.filename));
  return { config, changesets };
}

function main() {
  const result = validateReleaseInputs(readInputs());
  if (result.errors.length > 0) {
    for (const error of result.errors) console.error(`::error::${error}`);
    process.exit(1);
  }
  console.log("release input validation passed");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
