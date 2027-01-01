import { execFileSync } from "node:child_process";

export function git(args, { cwd = process.cwd() } = {}) {
  return execFileSync("git", args, { encoding: "utf8", cwd }).trim();
}

export function versionAtRef(ref, { cwd = process.cwd() } = {}) {
  const raw = git(["show", `${ref}:package.json`], { cwd });
  const version = JSON.parse(raw).version;
  if (typeof version !== "string") {
    throw new Error(`${ref}:package.json does not contain a string version`);
  }
  return version;
}
