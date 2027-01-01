import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const testDir = dirname(fileURLToPath(import.meta.url));
const nodeRequire = createRequire(import.meta.url);
const productPkg = nodeRequire("../../../package.json") as { version: string };

describe("built agent artifact", () => {
  it("reports the root product version as the informational agent version", async () => {
    const artifact = join(testDir, "../dist/client.js");
    expect(existsSync(artifact)).toBe(true);

    const mod = await import(pathToFileURL(artifact).href);
    expect(mod.PRODUCT_VERSION).toBe(productPkg.version);
  });
});
