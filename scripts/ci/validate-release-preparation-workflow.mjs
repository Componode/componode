export function validateReleasePreparationWorkflow(workflow) {
  const errors = [];
  const prepare = workflow?.jobs?.prepare;
  const steps = Array.isArray(prepare?.steps) ? prepare.steps : [];

  const permissions = prepare?.permissions ?? {};
  if (permissions.contents !== "read") {
    errors.push("release preparation must declare contents: read permission");
  }
  if (permissions.checks !== "read") {
    errors.push("release preparation must declare checks: read permission");
  }
  if (permissions["pull-requests"] !== "read") {
    errors.push("release preparation must declare pull-requests: read permission");
  }

  const masksPullLookupFailure = steps.some((step) => {
    const run = String(step?.run ?? "");
    return (
      run.includes("gh api") &&
      run.includes("/pulls") &&
      (/\|\|\s*true\b/.test(run) || /2>\/dev\/null\s*\|\|/.test(run))
    );
  });
  if (masksPullLookupFailure) {
    errors.push(
      "release preparation pull-request lookups must fail closed instead of masking gh api errors",
    );
  }

  const runIndex = (needle) =>
    steps.findIndex((step) => String(step?.run ?? "").includes(needle));
  const mutationIndex = steps.findIndex((step) => {
    const run = String(step?.run ?? "");
    return run.includes("git push") || run.includes("gh pr create");
  });

  const inputIndex = runIndex("validate-release-inputs.mjs");
  const versionIndex = runIndex("pnpm changeset version");
  const computedIndex = runIndex("validate-computed-version.mjs");

  if (inputIndex < 0) {
    errors.push("release preparation does not run validate-release-inputs.mjs");
  }
  if (versionIndex < 0) {
    errors.push("release preparation does not run pnpm changeset version");
  }
  if (computedIndex < 0) {
    errors.push("release preparation does not run validate-computed-version.mjs");
  }
  if (mutationIndex < 0) {
    errors.push("release preparation remote-mutation step was not found");
  }

  if (inputIndex >= 0 && versionIndex >= 0 && inputIndex > versionIndex) {
    errors.push(
      "validate-release-inputs.mjs must run before `pnpm changeset version`",
    );
  }
  if (computedIndex >= 0 && versionIndex >= 0) {
    if (computedIndex < versionIndex) {
      errors.push(
        "validate-computed-version.mjs must run after `pnpm changeset version`",
      );
    } else if (computedIndex !== versionIndex + 1) {
      errors.push(
        "validate-computed-version.mjs must run immediately after `pnpm changeset version`",
      );
    }
  }
  if (computedIndex >= 0 && mutationIndex >= 0 && computedIndex > mutationIndex) {
    errors.push(
      "validate-computed-version.mjs must run before remote mutation",
    );
  }
  if (inputIndex >= 0 && mutationIndex >= 0 && inputIndex > mutationIndex) {
    errors.push("validate-release-inputs.mjs must run before remote mutation");
  }

  return errors;
}
