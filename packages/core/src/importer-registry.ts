import type {
  Importer,
  ImporterSecretDeclaration,
} from "./contracts/importer.js";

// Importer registry shared by the hub backend and remote Import Agents
// (ADR-065 amendment; ADR-116). Core is a leaf package: callers inject the
// concrete importer package names, and manifests/impls are loaded lazily via
// dynamic import.
export interface ImporterManifest {
  name: string;
  label: string;
  description: string;
  version: string;
  implPath: string;
  configSchema: unknown;
  // Named secret keys the importer consumes from the resolved `secrets`
  // record; drives save-time coverage validation. Declare only keys the
  // importer actually reads (contracts/credentials-api.md).
  secrets?: ImporterSecretDeclaration[];
  // Names the config-scope key carrying the agent-local `targetId`
  // (ADR-056 A1, ADR-116 A5). Presence means remote execution with
  // agent-registry preflight; absent = no target resolution.
  targetRefKey?: string;
  // Optional executor-local profile validator for manifests that declare
  // targetRefKey. Hub-managed targets use it for save/preflight; Agents
  // keep provider-agnostic file-registry envelopes.
  targetProfileSchema?: unknown;
  // Which Hub registry kind the `targetRefKey` selector resolves against
  // (spec 104, ADR-122 Amendment 2). Absent = "DOCKER" (the original and
  // only kind before OpenShift).
  targetKind?: string;
  // Name of the typed config-scope field offered as an alternative to
  // selecting a target (exclusive with `targetRefKey` when
  // `targetRefOptional`), e.g. OpenShift's `endpoint` (spec 107, ADR-139).
  targetAlternativeKey?: string;
  // When true the target reference is an optional alternative to a
  // config-carried connection: a missing `scope[targetRefKey]` skips
  // resolution on the Hub and is never required on an Agent (spec 104,
  // ADR-138 Amendment 9). Absent/false = the key is required (Docker).
  targetRefOptional?: boolean;
  // Declares this importer calls `context.reportSourceIdentity` before
  // its first asset yield (ADR-056 A2). Absent/false = legacy
  // unattributed provenance until the importer's migration wave.
  reportsSourceIdentity?: boolean;
  // When true, configs for this importer MUST be bound to an Import
  // Agent — create/update with agentId null is rejected and in-process
  // dispatch refuses to run it (ADR-121). Absent = hub-or-agent.
  requiresAgent?: boolean;
  // Declares the importer adopts source-scoped auto ComponentGroups
  // (ADR-129, spec 067): the backend maintains at most one auto-managed
  // group per ImporterSource whose members are the components that source
  // exclusively reports. `"source"` is the only strategy in v1.
  // Absent = non-adopter, never evaluated.
  autoGroups?: "source";
  // Declares this importer adopts app-level auto ComponentGroups (spec 070,
  // ADR-129 amendment): the backend maintains one auto-managed group per
  // (source, app-boundary key) the importer strategy extracts from persisted
  // component details. Orthogonal to `autoGroups` — either may be adopted
  // independently. Absent = no app grouping.
  autoAppGroups?: boolean;
  // ADR-133 (spec 076) — names the config-scope key whose `true` value opts
  // a config into importer-declared edges (`relationships[]` on yielded
  // assets). Server-side gate: the edge pass collects relationships only
  // when this key is declared AND `scope[key] === true` on the run's
  // config. Absent = the importer cannot declare edges.
  declaredEdgesConfigKey?: string;
  // ADR-137 — when true the edge gate is open unless the config scope sets
  // the key to `false`, so stored scopes that predate the key keep working
  // without a migration. Absent = ADR-133 behaviour (`scope[key] === true`).
  declaredEdgesDefault?: boolean;
}

/** ADR-133 server-side edge gate, with the ADR-137 default-on refinement. */
export function isDeclaredEdgesEnabled(
  manifest: Pick<ImporterManifest, "declaredEdgesConfigKey" | "declaredEdgesDefault">,
  scope: Record<string, unknown> | null | undefined,
): boolean {
  const key = manifest.declaredEdgesConfigKey;
  if (key === undefined) return false;
  const value = scope?.[key];
  if (value === true) return true;
  return manifest.declaredEdgesDefault === true && value !== false;
}

export interface ImporterRegistry {
  getManifests(): Promise<ImporterManifest[]>;
  getManifest(name: string): Promise<ImporterManifest>;
  getImporter(name: string): Promise<Importer>;
  getConfigSchema(name: string): Promise<unknown>;
}

// Dynamic-import loader evaluated in the CALLER's package context — core is
// a leaf and cannot resolve `@componode/importer-*` itself (ADR-065).
export type ModuleLoader = (specifier: string) => Promise<unknown>;

// The in-tree importer package set — single source of truth for the
// lockstep handshake (hub and agent must agree exactly, ADR-116 #7).
export const IMPORTER_PACKAGES = [
  "@componode/importer-github",
  "@componode/importer-aws",
  "@componode/importer-azure",
  "@componode/importer-kubernetes",
  "@componode/importer-web-url",
  "@componode/importer-api-url",
  "@componode/importer-mcp-server",
  "@componode/importer-alibaba-cloud",
  "@componode/importer-docker",
  "@componode/importer-sbom-file",
  "@componode/importer-openshift",
];

export function createImporterRegistry(
  packageNames: string[] = IMPORTER_PACKAGES,
  load: ModuleLoader,
  onError?: (pkg: string, err: Error) => void,
): ImporterRegistry {
  const manifestCache = new Map<string, ImporterManifest>();
  const importerCache = new Map<string, Importer>();

  async function getManifests(): Promise<ImporterManifest[]> {
    const manifests: ImporterManifest[] = [];

    for (const pkg of packageNames) {
      if (manifestCache.has(pkg)) {
        manifests.push(manifestCache.get(pkg)!);
        continue;
      }

      try {
        const mod = (await load(`${pkg}/manifest`)) as {
          manifest: ImporterManifest;
        };
        if (mod.manifest) {
          manifestCache.set(pkg, mod.manifest);
          manifests.push(mod.manifest);
        }
      } catch (err) {
        // If the package is not built yet, skip it; callers decide how to
        // surface the failure (no console.* in production paths).
        onError?.(pkg, err as Error);
      }
    }

    return manifests;
  }

  async function getManifest(name: string): Promise<ImporterManifest> {
    const manifests = await getManifests();
    const manifest = manifests.find((m) => m.name === name);
    if (!manifest) {
      throw Object.assign(new Error(`Importer not found: ${name}`), {
        statusCode: 404,
        code: "NOT_FOUND",
      });
    }
    return manifest;
  }

  async function getImporter(name: string): Promise<Importer> {
    if (importerCache.has(name)) {
      return importerCache.get(name)!;
    }

    const manifest = await getManifest(name);
    const mod = (await load(manifest.implPath)) as Record<string, unknown>;

    // Derive the named class from the importer name (e.g., "web-url" -> "WebUrlImporter").
    const className =
      name
        .split("-")
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join("") + "Importer";

    // Support both named and default exports of the importer class.
    const ImporterClass =
      mod[className] ?? (mod as { default?: unknown }).default;
    if (!ImporterClass || typeof ImporterClass !== "function") {
      throw new Error(`Importer ${name} does not export a valid class`);
    }

    const instance = new (ImporterClass as new () => Importer)();
    if (instance.name !== name) {
      throw new Error(
        `Importer class name mismatch: expected ${name}, got ${instance.name}`,
      );
    }

    importerCache.set(name, instance);
    return instance;
  }

  async function getConfigSchema(name: string): Promise<unknown> {
    const manifest = await getManifest(name);
    return manifest.configSchema;
  }

  return { getManifests, getManifest, getImporter, getConfigSchema };
}
