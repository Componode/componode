import type * as React from "react";
import {
  DockerProfileFields,
  dockerFormErrors,
  dockerProfileFrom,
  emptyDockerTargetForm,
  type DockerTargetFormValue,
} from "./docker-target-form";

/**
 * Per-kind form override (spec 107 / ADR-139): used only when a kind's profile
 * cannot be rendered from its JSON Schema. `S` is the override's own state.
 */
export interface TargetFormOverride<S = unknown> {
  initial(): S;
  Fields: React.ComponentType<{ value: S; onChange: (v: S) => void; errors: Record<string, string> }>;
  /** Field errors keyed `profile.<key>`. */
  validate(value: S): Record<string, string>;
  toProfile(value: S): Record<string, unknown> | null;
}

const dockerOverride: TargetFormOverride<DockerTargetFormValue> = {
  initial: emptyDockerTargetForm,
  Fields: DockerProfileFields,
  // The common fields are validated separately; keep only profile errors.
  validate: (v) => Object.fromEntries(Object.entries(dockerFormErrors(v)).filter(([k]) => k.startsWith("profile."))),
  toProfile: dockerProfileFrom,
};

export const TARGET_FORM_OVERRIDES: Record<string, TargetFormOverride | undefined> = {
  DOCKER: dockerOverride as unknown as TargetFormOverride,
};
