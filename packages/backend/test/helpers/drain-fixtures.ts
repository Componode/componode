import type { DiscoveredAsset, Importer, ImporterContext } from "@componode/core";
import { uuidv7 } from "uuidv7";
import type { TestDb } from "./testcontainers.js";

// Shared fixtures for the spec-114 drain regression suites
// (import-run-drain.test.ts, import-run-drain-cleanup.test.ts). Centralized
// because both suites drive the same probe shape: an sbom-file mock whose
// BOM entries exactly match seeded library components, producing a large,
// unambiguous batch of staged suggestions in the post-completion match pass.

export const PROBE_PURL_IDENTITY = "pkg:npm/drain-probe";
export const PADDING_COUNT = 150;

export function probeNow(): string {
  return new Date().toISOString();
}

export interface ProbeImporterOptions {
  // When set, the generator parks on this promise before any write — no
  // ingestion transaction exists yet, so the parked worker holds no table
  // locks (the property the truncation/cleanup contract tests rely on).
  gate?: Promise<void>;
  // Fires synchronously when the generator reaches the gate — the exact
  // observable proof that the worker is parked, unlike the RUNNING status
  // which only proves the worker entered pre-importer pre-work.
  onParked?: () => void;
}

export function makeProbeImporter(assets: DiscoveredAsset[], options: ProbeImporterOptions = {}): Importer {
  return {
    name: "sbom-file",
    version: "1.0.0",
    async *run(
      _config: Record<string, unknown>,
      _secrets: Record<string, string>,
      context: ImporterContext,
    ) {
      if (options.gate) {
        options.onParked?.();
        await options.gate;
      }
      await context.reportSourceIdentity({ externalIdentity: "sbom-file:drain-test" });
      for (const asset of assets) yield asset;
    },
  };
}

export function probeAssets(tag: string): DiscoveredAsset[] {
  return [
    {
      category: "REPOSITORY",
      provider: "GITHUB",
      resourceType: "sbom:document",
      name: `drain-target-${tag}`,
      externalId: `octo/drain-target-${tag}`,
      slug: `drain-target-${tag}`,
      instances: [],
      bomEntries: [
        {
          purl: `${PROBE_PURL_IDENTITY}@1.0.0`,
          name: "drain-probe",
          evidenceSource: "SBOM_DOCUMENT",
        },
        // Padding entries exactly match the seeded library components, so the
        // post-completion match pass produces a large, unambiguous batch of
        // suggestion rows — in the broken world (no drain) they all land after
        // the truncation and make the red signal strong instead of marginal.
        ...Array.from({ length: PADDING_COUNT }, (_, i) => ({
          purl: `pkg:npm/drain-pad-${tag}-${i}@1.0.0`,
          name: `drain-pad-${tag}-${i}`,
          evidenceSource: "SBOM_DOCUMENT" as const,
        })),
      ],
    } as DiscoveredAsset,
  ];
}

export function componentRow(fields: {
  name: string;
  slug: string;
  category: string;
  externalId: string;
}): Record<string, unknown> {
  return {
    id: uuidv7(),
    name: fields.name,
    slug: fields.slug,
    category: fields.category,
    provider: "GITHUB",
    resourceType: "test",
    lifecycle: "ACTIVE",
    teamOwnerId: null,
    externalId: fields.externalId,
    details: null,
    sunsetAt: null,
    lastSeenAt: null,
    lastSeenInRunId: null,
    createdBy: null,
    updatedBy: null,
    createdAt: probeNow(),
    updatedAt: probeNow(),
  };
}

export async function insertProbeComponent(
  db: TestDb["db"],
  fields: { name: string; slug: string; category: string; externalId: string },
): Promise<void> {
  await db.insertInto("components").values(componentRow(fields) as never).execute();
}

export async function seedProbeLibrary(db: TestDb["db"]): Promise<void> {
  const id = uuidv7();
  await insertProbeComponent(db, {
    name: "drain-probe-lib",
    slug: `drain-probe-lib-${id.slice(-8)}`,
    category: "LIBRARY",
    externalId: PROBE_PURL_IDENTITY,
  });
}

export async function seedPaddingLibraries(db: TestDb["db"], tag: string): Promise<void> {
  const rows = Array.from({ length: PADDING_COUNT }, (_, i) =>
    componentRow({
      name: `drain-pad-${tag}-${i}`,
      slug: `drain-pad-${tag}-${i}`,
      category: "LIBRARY",
      externalId: `pkg:npm/drain-pad-${tag}-${i}`,
    }),
  );
  await db.insertInto("components").values(rows as never).execute();
}

export async function seedProbeTarget(db: TestDb["db"], tag: string): Promise<void> {
  await insertProbeComponent(db, {
    name: `drain-target-${tag}`,
    slug: `drain-target-${tag}`,
    category: "REPOSITORY",
    externalId: `octo/drain-target-${tag}`,
  });
}

// Shared create-config-and-trigger flow for the probe importer shape. The
// caller wires the module mock itself because vi.mock registration is
// per-file; this helper is the HTTP duplication both drain suites share.
export async function triggerProbeRun(
  app: { inject: (opts: unknown) => Promise<{ statusCode: number; json: () => any }> },
  auth: { cookies: Record<string, string>; headers: Record<string, string> },
  tag: string,
): Promise<string> {
  const createRes = await app.inject({
    method: "POST",
    url: "/api/v1/importer-configs",
    ...auth,
    payload: {
      importerName: "sbom-file",
      label: `drain-${tag}`,
      scope: { sbomUrl: "https://sbom.example.com/doc.json", componentSlug: `drain-target-${tag}` },
      secretRefs: [],
    },
  });
  if (createRes.statusCode !== 201) {
    throw new Error(`config creation failed: ${createRes.statusCode}`);
  }
  const configId = createRes.json().config.id;
  const trigger = await app.inject({
    method: "POST",
    url: `/api/v1/importer-configs/${configId}/trigger`,
    ...auth,
  });
  if (trigger.statusCode !== 202) {
    throw new Error(`trigger failed: ${trigger.statusCode}`);
  }
  return trigger.json().runId;
}

// Counts every staged BOM suggestion row. Honest scope: the suites truncate
// before each scenario, so an unfiltered count is equivalent to a per-probe
// count while staying immune to tagging mistakes.
export async function countAllBomSuggestions(db: TestDb["db"]): Promise<number> {
  const rows = await db.selectFrom("bom_component_suggestions").selectAll().execute();
  return rows.length;
}
