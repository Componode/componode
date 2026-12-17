import type { Environment } from "@componode/core";

type Labels = Record<string, string> | undefined;

/**
 * Environment for an Instance (ADR-138 item 9): the configured label read
 * from the object, then from its Project, through the explicit value map;
 * the first mapped value wins; otherwise `OTHER`. Project names are never
 * parsed — they are convention, not fact.
 */
export function resolveEnvironment(
  label: string,
  map: Readonly<Record<string, Environment>>,
  objectLabels: Labels,
  projectLabels: Labels,
): Environment {
  for (const labels of [objectLabels, projectLabels]) {
    const value = labels && Object.hasOwn(labels, label) ? labels[label] : undefined;
    if (typeof value === "string" && Object.hasOwn(map, value)) {
      return map[value] as Environment;
    }
  }
  return "OTHER";
}
