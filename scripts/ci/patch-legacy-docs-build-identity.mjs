#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const failures = [];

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

function read(filePath) {
  return fs.readFileSync(filePath, "utf8");
}

function write(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf8");
}

function replaceOnce(content, target, replacement, label) {
  if (!content.includes(target)) {
    throw new Error(`${label} anchor not found`);
  }
  return content.replace(target, replacement);
}

function normalizeNewlines(content) {
  return content.replace(/\r\n/g, "\n");
}

function patchConfig(content) {
  let patched = content;
  const helperImport = 'import { formatDocsBuildIdentity } from "./docs-build";\n';
  if (!patched.includes(helperImport)) {
    patched = replaceOnce(
      patched,
      'import { withMermaid } from "vitepress-plugin-mermaid";\n',
      `import { withMermaid } from "vitepress-plugin-mermaid";\n${helperImport}`,
      "config helper import",
    );
  }

  const identityBlock = `const docsBuildIdentity = formatDocsBuildIdentity({
  track: process.env.VITE_DOCS_TRACK,
  version: process.env.VITE_DOCS_VERSION,
  source: process.env.VITE_DOCS_SOURCE,
});
`;
  if (!patched.includes("const docsBuildIdentity = formatDocsBuildIdentity({")) {
    patched = replaceOnce(
      patched,
      'const isDev = process.env.DOCS_DEV === "1";\n',
      `const isDev = process.env.DOCS_DEV === "1";\n${identityBlock}`,
      "config identity block",
    );
  }

  if (!patched.includes("`${docsBuildIdentity} — Released under the Apache 2.0 License.")) {
    const messagePattern = /(\n\s+message:\s*\n\s+)"Released under the Apache 2\.0 License\.([^`"]*)",/;
    if (!messagePattern.test(patched)) {
      throw new Error("config footer message anchor not found");
    }
    patched = patched.replace(
      messagePattern,
      '$1`${docsBuildIdentity} — Released under the Apache 2.0 License.$2`,',
    );
  }
  return patched;
}

function patchThemeIndex(content) {
  let patched = content;
  if (!patched.includes('import Layout from "./Layout.vue";\n')) {
    patched = replaceOnce(
      patched,
      'import DefaultTheme from "vitepress/theme";\n',
      'import DefaultTheme from "vitepress/theme";\nimport Layout from "./Layout.vue";\n',
      "theme layout import",
    );
  }
  if (!/^export default \{\n  extends: DefaultTheme,\n  Layout,/m.test(patched)) {
    patched = replaceOnce(
      patched,
      "export default {\n  extends: DefaultTheme,\n",
      "export default {\n  extends: DefaultTheme,\n  Layout,\n",
      "theme layout registration",
    );
  }
  return patched;
}

function patchCustomCss(content) {
  if (content.includes(".docs-build-identity")) return content;
  return `${content.replace(/\s*$/, "\n\n")}.docs-build-identity {
  margin: 0 0 16px;
  padding-top: 16px;
  border-top: 1px solid var(--vp-c-divider);
  color: var(--vp-c-text-2);
  font-size: 13px;
  line-height: 1.5;
}
`;
}

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const defaultCanonicalRoot = path.resolve(scriptDir, "../..");
const args = parseArgs(process.argv.slice(2));
if (!args["source-root"]) fail("--source-root is required");
if (failures.length > 0) {
  for (const message of failures) console.error(`FAIL ${message}`);
  process.exit(1);
}

const sourceRoot = path.resolve(process.cwd(), args["source-root"]);
const canonicalRoot = path.resolve(process.cwd(), args["canonical-root"] ?? defaultCanonicalRoot);
const relativeFiles = {
  config: "docs-site/.vitepress/config.ts",
  helper: "docs-site/.vitepress/docs-build.ts",
  layout: "docs-site/.vitepress/theme/Layout.vue",
  themeIndex: "docs-site/.vitepress/theme/index.ts",
  customCss: "docs-site/.vitepress/theme/custom.css",
};

const paths = Object.fromEntries(
  Object.entries(relativeFiles).map(([key, relative]) => [key, path.join(sourceRoot, relative)]),
);

for (const relative of [relativeFiles.config, relativeFiles.themeIndex, relativeFiles.customCss]) {
  if (!fs.existsSync(path.join(sourceRoot, relative))) {
    console.error(`FAIL source file exists: ${relative}`);
    process.exit(1);
  }
}
for (const relative of [relativeFiles.helper, relativeFiles.layout]) {
  if (!fs.existsSync(path.join(canonicalRoot, relative))) {
    console.error(`FAIL canonical implementation file exists: ${relative}`);
    process.exit(1);
  }
}

const nativeSignals = [
  fs.existsSync(paths.helper),
  fs.existsSync(paths.layout),
  read(paths.config).includes("formatDocsBuildIdentity"),
  read(paths.themeIndex).includes("Layout"),
  read(paths.customCss).includes(".docs-build-identity"),
];
if (nativeSignals.every(Boolean)) {
  console.log("legacy docs build identity patch already present; no changes needed");
  process.exit(0);
}
if (nativeSignals.some(Boolean)) {
  console.error("FAIL source checkout has partial docs build identity implementation; refusing to guess");
  process.exit(1);
}

try {
  const patched = {
    config: patchConfig(normalizeNewlines(read(paths.config))),
    themeIndex: patchThemeIndex(normalizeNewlines(read(paths.themeIndex))),
    customCss: patchCustomCss(normalizeNewlines(read(paths.customCss))),
  };

  write(paths.helper, read(path.join(canonicalRoot, relativeFiles.helper)));
  write(paths.layout, read(path.join(canonicalRoot, relativeFiles.layout)));
  write(paths.config, patched.config);
  write(paths.themeIndex, patched.themeIndex);
  write(paths.customCss, patched.customCss);

  const verifyConfig = read(paths.config);
  const verifyTheme = read(paths.themeIndex);
  const verifyCss = read(paths.customCss);
  if (!verifyConfig.includes("formatDocsBuildIdentity") || !verifyConfig.includes("${docsBuildIdentity}")) {
    throw new Error("patched config does not contain footer identity rendering");
  }
  if (!verifyTheme.includes('import Layout from "./Layout.vue";') || !verifyTheme.includes("  Layout,")) {
    throw new Error("patched theme does not register Layout.vue");
  }
  if (!verifyCss.includes(".docs-build-identity")) {
    throw new Error("patched stylesheet does not contain identity styling");
  }
  console.log("legacy docs build identity patch applied or already present");
} catch (error) {
  console.error(`FAIL ${error.message}`);
  process.exit(1);
}
