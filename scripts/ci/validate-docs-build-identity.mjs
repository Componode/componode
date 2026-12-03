#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const failures = [];
const passes = [];

function pass(message) {
  passes.push(message);
}

function fail(message) {
  failures.push(message);
}

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (!key.startsWith("--")) {
      fail(`unexpected positional argument: ${key}`);
      continue;
    }
    const name = key.slice(2);
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) {
      fail(`missing value for --${name}`);
      continue;
    }
    args[name] = value;
    index += 1;
  }
  return args;
}

function decodeHtml(text) {
  return text
    .replace(/&bull;/g, "•")
    .replace(/&#x2022;/gi, "•")
    .replace(/&#8226;/g, "•")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function validateInputs(args) {
  const track = args.track;
  if (!["local", "production", "development"].includes(track)) {
    fail("--track must be one of local, production, development");
    return null;
  }

  if (!args.dist) {
    fail("--dist is required");
    return null;
  }

  if (track === "local") {
    return {
      track,
      dist: args.dist,
      expected: "Local documentation build",
      forbidden: ["Production documentation •", "Development documentation •"],
    };
  }

  if (!args.version || !/^\d+\.\d+\.\d+$/.test(args.version)) {
    fail(`--version must be strict X.Y.Z for ${track} validation`);
    return null;
  }
  if (!args.source) {
    fail(`--source is required for ${track} validation`);
    return null;
  }

  if (track === "production") {
    if (!/^v\d+\.\d+\.\d+$/.test(args.source)) {
      fail("production --source must be a strict vX.Y.Z release tag");
      return null;
    }
    if (args.source !== `v${args.version}`) {
      fail(`production version/tag mismatch: package version ${args.version} does not match source ${args.source}`);
      return null;
    }
    return {
      track,
      dist: args.dist,
      expected: `Production documentation • Componode v${args.version} • source ${args.source}`,
      forbidden: ["Development documentation •", "Local documentation build"],
    };
  }

  if (!/^main@[0-9a-f]{12}$/.test(args.source)) {
    fail("development --source must be shaped as main@<sha12> using lowercase hexadecimal");
    return null;
  }
  return {
    track,
    dist: args.dist,
    expected: `Development documentation • declared app v${args.version} • source ${args.source}`,
    forbidden: ["Production documentation •", "Local documentation build"],
  };
}

function stripTags(markup) {
  let text = "";
  let insideTag = false;
  for (const character of markup) {
    if (character === "<") {
      insideTag = true;
      continue;
    }
    if (insideTag) {
      if (character === ">") insideTag = false;
      continue;
    }
    text += character;
  }
  return text;
}

function textContent(markup) {
  return decodeHtml(stripTags(markup)).replace(/\s+/g, " ").trim();
}

function footerMessageContains(html, expected) {
  for (const match of html.matchAll(/<p\b[^>]*class="message"[^>]*>([\s\S]*?)<\/p>/gi)) {
    if (textContent(match[1]).includes(expected)) return true;
  }
  return false;
}

function docFooterIdentityContains(html, expected) {
  for (const match of html.matchAll(/<p\b[^>]*class="docs-build-identity"[^>]*>([\s\S]*?)<\/p>/gi)) {
    if (textContent(match[1]).includes(expected)) return true;
  }
  return false;
}

function validateOutput(input) {
  const dist = path.resolve(process.cwd(), input.dist);
  if (!fs.existsSync(dist)) {
    fail(`dist directory exists: ${input.dist}`);
    return;
  }
  pass(`dist directory exists: ${input.dist}`);

  for (const relativeFile of ["index.html", "quickstart.html"]) {
    const filePath = path.join(dist, relativeFile);
    if (!fs.existsSync(filePath)) {
      fail(`${relativeFile} exists in generated output`);
      continue;
    }
    const html = decodeHtml(fs.readFileSync(filePath, "utf8"));
    const visible = relativeFile === "index.html"
      ? footerMessageContains(html, input.expected)
      : docFooterIdentityContains(html, input.expected);
    const placement = relativeFile === "index.html" ? "visible landing footer" : "documentation footer slot";
    if (visible) {
      pass(`${relativeFile} contains exact ${input.track} build identity in ${placement}`);
    } else {
      fail(`${relativeFile} contains exact ${input.track} build identity in ${placement}: ${input.expected}`);
    }
    for (const forbidden of input.forbidden) {
      if (html.includes(forbidden)) {
        fail(`${relativeFile} does not contain wrong-track identity marker: ${forbidden}`);
      } else {
        pass(`${relativeFile} does not contain wrong-track identity marker: ${forbidden}`);
      }
    }
  }
}

const args = parseArgs(process.argv.slice(2));
const input = failures.length === 0 ? validateInputs(args) : null;
if (input) validateOutput(input);

for (const message of passes) console.log(`PASS ${message}`);
for (const message of failures) console.error(`FAIL ${message}`);

if (failures.length > 0) {
  console.error(`docs build identity validation failed with ${failures.length} finding(s)`);
  process.exit(1);
}
console.log("docs build identity validation passed");
