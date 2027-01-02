import { describe, it, expect } from "vitest";
import {
  failureReason,
  redactRun,
  redactRunError,
} from "../../src/services/role-redaction.js";

describe("failureReason (spec 118)", () => {
  it.each([
    ["CREDENTIAL_REVOKED", "Credential problem"],
    ["SECRET_RESOLUTION_FAILED", "Credential problem"],
    ["AGENT_LOST", "Import Agent problem"],
    ["TARGET_RESOLUTION_FAILED", "Target problem"],
    ["VALIDATION_FAILED", "Invalid data from the importer"],
    ["CONTRACT_VIOLATION", "Invalid data from the importer"],
    ["ASSET_TOO_LARGE", "Invalid data from the importer"],
    ["CONFLICT", "Record conflict"],
    ["CONFIG_DELETED", "Importer configuration removed"],
    ["SKIPPED", "Asset skipped"],
    ["SOMETHING_NEW", "Import failed"],
    ["toString", "Import failed"],
    [null, "Import failed"],
    [undefined, "Import failed"],
  ])("maps %s", (errorType, reason) => {
    expect(failureReason(errorType)).toBe(reason);
  });
});

describe("redactRun", () => {
  const run = {
    id: "r1",
    errorType: "AGENT_LOST",
    errorMessage: 'Connection to agent "edge" was lost',
    errorStack: "stack",
    agentName: "edge",
  };

  it("replaces the text and drops the stack and agent name", () => {
    expect(redactRun(run)).toEqual({
      id: "r1",
      errorType: "AGENT_LOST",
      errorMessage: "Import Agent problem",
      errorStack: null,
      agentName: null,
    });
    expect(run.agentName).toBe("edge");
  });

  it("keeps a missing message missing and adds no agentName", () => {
    const row = { errorType: null, errorMessage: null, errorStack: null };
    expect(redactRun(row)).toEqual(row);
  });
});

describe("redactRunError", () => {
  it("replaces the text and drops the stack", () => {
    expect(
      redactRunError({ errorType: "SKIPPED", errorMessage: "named edge", errorStack: "s" }),
    ).toEqual({ errorType: "SKIPPED", errorMessage: "Asset skipped", errorStack: null });
  });
});
