// Project scoping (ADR-138 item 10). Hand-written glob matcher — no regex is
// ever built from user input, so there is no ReDoS surface and no new
// dependency. Supported syntax: `*` (any run), `?` (one character).

/** Platform Projects skipped unless `includeSystemProjects` is true. */
export const SYSTEM_PROJECT_GLOBS = ["openshift-*", "kube-*", "default"] as const;

/** Iterative two-pointer wildcard match: O(pattern × text) worst case, no recursion. */
export function globMatch(pattern: string, text: string): boolean {
  let p = 0;
  let t = 0;
  let star = -1;
  let resume = 0;
  while (t < text.length) {
    if (p < pattern.length && (pattern[p] === "?" || pattern[p] === text[t])) {
      p += 1;
      t += 1;
    } else if (p < pattern.length && pattern[p] === "*") {
      star = p;
      resume = t;
      p += 1;
    } else if (star !== -1) {
      p = star + 1;
      resume += 1;
      t = resume;
    } else {
      return false;
    }
  }
  while (p < pattern.length && pattern[p] === "*") p += 1;
  return p === pattern.length;
}

const matchesAny = (globs: readonly string[], name: string) =>
  globs.some((g) => globMatch(g, name));

export interface ProjectSelection {
  include: readonly string[];
  exclude: readonly string[];
  includeSystem: boolean;
}

/**
 * Names to import, in input order. Empty `include` means every Project;
 * `exclude` always wins; platform Projects need `includeSystem` even when an
 * include glob names them.
 */
export function selectProjects(names: readonly string[], sel: ProjectSelection): string[] {
  return names.filter((name) => {
    if (!sel.includeSystem && matchesAny(SYSTEM_PROJECT_GLOBS, name)) return false;
    if (matchesAny(sel.exclude, name)) return false;
    return sel.include.length === 0 || matchesAny(sel.include, name);
  });
}
