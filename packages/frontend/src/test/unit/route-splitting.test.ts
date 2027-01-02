import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Spec 119 FR-016/FR-017: a page's code is fetched when its route is opened.
const source = readFileSync(resolve(process.cwd(), "src/routes.tsx"), "utf8");

describe("route splitting", () => {
  it("imports no ux/app page module statically", () => {
    const statics = source.match(/^import\s+(?!type\b)[^;]*?from\s+"(@\/ux\/app\/|\.\/ux\/app\/)[^"]*";/gms);
    expect(statics ?? []).toEqual([]);
  });

  it("loads pages through dynamic imports", () => {
    expect(source.match(/import\("@\/ux\/app\//g)?.length ?? 0).toBeGreaterThan(50);
  });
});
