import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { apiLogin, loginPage, type ApiCall } from '../fixtures/auth.js';

// Spec 098 / ADR-138 Amendment 3 / ADR-133 - importer-openshift as the fifth
// declared-edge carrier. The mock cluster's `sbom` scenario runs pods whose
// pod-reported digest resolves to the pw-web image that the docker-engine
// mock's registry listener serves a CycloneDX attestation for (workload ->
// packages, express -> accepts). Covers: the config-form switches (flag gated,
// dependent toggle), BOM entries on all five workload kinds, importer-added
// edges and importer-native libraries, idempotent re-runs, Hide, and that
// enrichment failures never retire data.

const BASE = 'https://app.componode-pw.test';
const CTL = 'http://mock-control:9090';
const ENDPOINT = 'https://mock-openshift:6443';
const TOKEN = 'sha256~pw-mock-openshift-token';
const WORKLOAD = 'pw-shop/web';
// The relationships graph shows four dependents and folds the rest into "+N more";
// this workload sorts first, so UI assertions never depend on expanding that.
const UI_WORKLOAD = 'pw-billing/agent';
const EXPRESS_SLUG = 'pkg-npm-express';
const ACCEPTS_SLUG = 'pkg-npm-accepts';
const HIDE_SLUG = 'pkg-npm-pw-hide-target';
const HIDE_NAME = 'pw-hide-target';
const EVIDENCE = 'openshift:pod-spec:image:';
// Every imported workload kind runs the SBOM image in the `sbom` scenario.
const WORKLOAD_NAMES = ['pw-shop/web', 'pw-billing/api', 'pw-billing/legacy', 'pw-shop/db', 'pw-billing/agent', 'pw-shop/nightly'];

async function scenario(target: string, name: string) {
  await fetch(`${CTL}/scenario/${target}`, { method: 'POST', body: JSON.stringify({ name }) });
}

async function triggerAndWait(api: ApiCall, configId: string): Promise<any> {
  const trig = await api('POST', `/api/v1/importer-configs/${configId}/trigger`, {});
  if (trig.status >= 400) throw new Error(`trigger failed ${trig.status}: ${JSON.stringify(trig.body)}`);
  const runId: string = trig.body.runId ?? trig.body.id;
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const run = await api('GET', `/api/v1/importer-configs/${configId}/runs/${runId}`);
    const r = run.body.run ?? run.body;
    if (r.status && !['PENDING', 'RUNNING'].includes(r.status)) return r;
    await new Promise((res) => setTimeout(res, 1500));
  }
  throw new Error('run timeout');
}

async function openshiftComponents(api: ApiCall): Promise<any[]> {
  const res = await api('GET', '/api/v1/components?provider=OPENSHIFT&pageSize=100');
  expect(res.status).toBe(200);
  return res.body.data ?? res.body.items ?? res.body.components ?? [];
}

async function library(api: ApiCall, fragment: string, slug: string) {
  const res = await api('GET', `/api/v1/components?search=${encodeURIComponent(fragment)}&libraries=true&pageSize=50`);
  const items = res.body.data ?? res.body.components ?? res.body.items ?? [];
  return items.find((c: any) => c.slug === slug);
}

/** A workload by name - a Route may share the `{project}/{name}` of its Deployment. */
const workloadNamed = (list: any[], name: string) => list.find((c) => c.name === name && c.category === 'CONTAINER');

/** Importer-attributed `dependedOnBy` rows of a library that this config wrote. */
async function dependedOnByThisConfig(api: ApiCall, libraryId: string, configId: string): Promise<any[]> {
  const res = await api('GET', `/api/v1/components/${libraryId}/relationships`);
  expect(res.status).toBe(200);
  const rows: any[] = res.body.relationships?.dependedOnBy ?? [];
  return rows.filter((r) => r.edgeProvenance === 'IMPORTER' && r.edgeImporterConfigId === configId);
}

test.describe.serial('openshift pod-image SBOM and declared edges (spec 098)', () => {
  const runTag = Date.now().toString(36);
  let api: ApiCall;
  let configId = '';
  let expressId = '';

  test.beforeAll(async ({ request }) => {
    // Importer-config writes are ADMIN-only.
    api = await apiLogin(request, BASE, 'ADMIN');
    const cred = await api('POST', '/api/v1/credentials', {
      label: `pw-openshift-sbom-${runTag}`,
      secrets: { token: TOKEN, caCert: readFileSync('/pw-private/ca.crt', 'utf8') },
    });
    expect(cred.status, JSON.stringify(cred.body)).toBeLessThan(300);
    const credentialId = (cred.body.credential ?? cred.body).id;
    const cfg = await api('POST', '/api/v1/importer-configs', {
      importerName: 'openshift',
      label: `pw-openshift-sbom-${runTag}`,
      scope: { endpoint: ENDPOINT, includePodImageSbom: true, importDeclaredEdges: true },
      credentialIds: [credentialId],
      enabled: true,
    });
    expect(cfg.status, JSON.stringify(cfg.body)).toBeLessThan(300);
    configId = (cfg.body.config ?? cfg.body).id;

    // Two mocks in the chain: the cluster serves the running pods; the image's
    // SBOM comes from the docker-engine registry listener, which only answers
    // in its own `sbom` scenario.
    await scenario('mock-openshift', 'sbom');
    await scenario('mock-docker-engine', 'sbom');
    const run = await triggerAndWait(api, configId);
    expect(run.status, JSON.stringify(run)).toBe('COMPLETED');

    // The importer-native libraries land with the post-completion edge pass.
    const deadline = Date.now() + 30_000;
    let express: any = null;
    while (Date.now() < deadline && !express) {
      express = await library(api, 'express', EXPRESS_SLUG);
      if (!express) await new Promise((r) => setTimeout(r, 1500));
    }
    expect(express, 'importer-native library pkg-npm-express').toBeTruthy();
    expressId = express.id;
  });

  test.afterAll(async () => {
    try {
      await scenario('mock-openshift', 'baseline');
      await scenario('mock-docker-engine', 'baseline');
      // The 097 inventory spec asserts the cluster never saw a pod request
      // over the whole log; clear what this spec's opted-in runs produced.
      await fetch(`${CTL}/reset/mock-openshift`, { method: 'POST' });
    } catch {
      /* best-effort restore */
    }
  });

  test('config form shows both switches with the review-bypass copy; the edge switch hides with the flag; edges without SBOM is rejected', async ({ page, request }) => {
    const admin = await apiLogin(request, BASE, 'ADMIN');
    const rejected = await admin('POST', '/api/v1/importer-configs', {
      importerName: 'openshift',
      label: `pw-openshift-sbom-invalid-${runTag}`,
      scope: { endpoint: ENDPOINT, includePodImageSbom: false, importDeclaredEdges: true },
      enabled: false,
    });
    expect(rejected.status).toBe(400);

    await loginPage(page, 'ADMIN');
    await page.goto('/importers/new');
    await page.locator('#i-provider').click();
    await page.getByRole('option', { name: 'OpenShift' }).click();
    await page.locator('#i-scope-endpoint').fill(ENDPOINT);
    await expect(page.locator('#i-scope-includePodImageSbom')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Import declared edges')).toBeVisible();
    await expect(page.getByText(/added to the catalog without review/)).toBeVisible();

    await page.evaluate(() => window.localStorage.setItem('componode.flag.bomImporterEdges', 'false'));
    await page.reload();
    await page.locator('#i-provider').click();
    await page.getByRole('option', { name: 'OpenShift' }).click();
    await expect(page.locator('#i-scope-includePodImageSbom')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Import declared edges')).not.toBeVisible();
    await page.evaluate(() => window.localStorage.removeItem('componode.flag.bomImporterEdges'));
  });

  test('every workload kind carries the pod image bill of materials, evidenced by its pod-spec image', async () => {
    const list = await openshiftComponents(api);
    for (const name of WORKLOAD_NAMES) {
      const c = workloadNamed(list, name);
      expect(c, `component ${name}`).toBeTruthy();
      const bom = await api('GET', `/api/v1/components/${c.id}/bom?pageSize=100`);
      expect(bom.status, `${name} bom`).toBe(200);
      const text = JSON.stringify(bom.body);
      expect(text, `${name} evidence`).toContain(EVIDENCE);
      expect(text, `${name} packages`).toContain('express');
    }
    // Project, Route and Cluster assets never carry BOM data.
    const cluster = list.find((c) => c.resourceType === 'Cluster');
    const clusterBom = await api('GET', `/api/v1/components/${cluster.id}/bom?pageSize=100`);
    expect(JSON.stringify(clusterBom.body)).not.toContain(EVIDENCE);
  });

  test('workloads depend on importer-native libraries with importer provenance, and libraries depend on libraries', async () => {
    const rows = await dependedOnByThisConfig(api, expressId, configId);
    const names = rows.map((r) => r.name).sort();
    // One edge per SBOM-bearing workload - never duplicated.
    expect(names).toEqual([...WORKLOAD_NAMES].sort());
    for (const r of rows) {
      expect(r.edgeImporterSourceId).toBeTruthy();
      expect(r.edgeImportRunId).toBeTruthy();
    }

    // express -> accepts: library -> library, counted rather than listed.
    const rel = await api('GET', `/api/v1/components/${expressId}/relationships`);
    expect(rel.body.relationships.libraryCounts.dependsOn).toBeGreaterThanOrEqual(1);
    const accepts = await library(api, 'accepts', ACCEPTS_SLUG);
    expect(accepts).toBeTruthy();
  });

  test('viewer sees the workload edge with provenance on the library page', async ({ page }) => {
    await loginPage(page, 'VIEWER');
    await page.goto(`/components/${EXPRESS_SLUG}?tab=relationships`);
    const row = page.getByRole('button', { name: new RegExp(`${UI_WORKLOAD}, depends on express.*Added by importer`, 'i') });
    await expect(row).toBeVisible({ timeout: 30_000 });
    await row.click();
    await expect(page.getByTestId('edge-provenance-importer')).toBeVisible();
    await expect(page.getByTestId('hide-edge')).not.toBeVisible();
  });

  test('an identical re-run adds no duplicate edges', async () => {
    test.setTimeout(180_000);
    const run = await triggerAndWait(api, configId);
    expect(run.status).toBe('COMPLETED');
    const rows = await dependedOnByThisConfig(api, expressId, configId);
    expect(rows.map((r) => r.name).sort()).toEqual([...WORKLOAD_NAMES].sort());
  });

  test('an editor hides an importer edge and the next run does not recreate it', async ({ page, request }) => {
    test.setTimeout(180_000);
    const editor = await apiLogin(request, BASE, 'EDITOR');
    await loginPage(page, 'EDITOR');
    await page.goto(`/components/${HIDE_SLUG}?tab=relationships`);
    const row = page.getByRole('button', { name: new RegExp(`${UI_WORKLOAD}, depends on ${HIDE_NAME}.*Added by importer`, 'i') });
    await expect(row).toBeVisible({ timeout: 30_000 });
    await row.click();
    await page.getByTestId('hide-edge').click();
    await expect(page.getByText(/won't be recreated by future imports/i)).toBeVisible();
    await page.getByTestId('hide-edge-confirm').click();
    await expect(page.getByText('Edge hidden')).toBeVisible({ timeout: 15_000 });

    await scenario('mock-docker-engine', 'sbom');
    const run = await triggerAndWait(api, configId);
    expect(run.status).toBe('COMPLETED');
    await page.reload();
    await expect(page.getByRole('button', { name: new RegExp(`${UI_WORKLOAD}, depends on ${HIDE_NAME}`, 'i') })).not.toBeVisible({ timeout: 30_000 });
    // Only the hidden pair is gone; every other edge is untouched.
    const hideLib = await library(editor, HIDE_NAME, HIDE_SLUG);
    const hideRows = await dependedOnByThisConfig(editor, hideLib.id, configId);
    expect(hideRows.map((r) => r.name)).not.toContain(UI_WORKLOAD);
    expect(hideRows.map((r) => r.name)).toContain(WORKLOAD);
    const rows = await dependedOnByThisConfig(editor, expressId, configId);
    expect(rows.map((r) => r.name).sort()).toEqual([...WORKLOAD_NAMES].sort());
  });

  test('forbidden pod reads degrade: the run completes and no row or edge is removed', async () => {
    test.setTimeout(180_000);
    await scenario('mock-openshift', 'pods-forbidden');
    const run = await triggerAndWait(api, configId);
    expect(run.status, JSON.stringify(run)).toBe('COMPLETED');

    // Inventory is untouched ...
    const list = await openshiftComponents(api);
    for (const name of WORKLOAD_NAMES) expect(workloadNamed(list, name), name).toBeTruthy();
    // ... and so are the previously imported BOM rows and edges.
    const web = workloadNamed(list, WORKLOAD)!;
    const bom = await api('GET', `/api/v1/components/${web.id}/bom?pageSize=100`);
    expect(JSON.stringify(bom.body)).toContain(EVIDENCE);
    const rows = await dependedOnByThisConfig(api, expressId, configId);
    expect(rows.map((r) => r.name).sort()).toEqual([...WORKLOAD_NAMES].sort());

    // The Cluster component records why - without any secret.
    const cluster = list.find((c) => c.resourceType === 'Cluster')!;
    const detail = await api('GET', `/api/v1/components/${cluster.id}`);
    const text = JSON.stringify(detail.body);
    expect(text).toContain('podImageSbom');
    expect(text).toContain('FORBIDDEN');
    expect(text).not.toContain(TOKEN);
  });

  test('a cluster without running pods retires nothing (workloads yield no BOM fields)', async () => {
    test.setTimeout(180_000);
    await scenario('mock-openshift', 'baseline'); // inventory unchanged, pod lists empty
    const run = await triggerAndWait(api, configId);
    expect(run.status).toBe('COMPLETED');
    const rows = await dependedOnByThisConfig(api, expressId, configId);
    expect(rows.map((r) => r.name).sort()).toEqual([...WORKLOAD_NAMES].sort());
  });

  test('turning the declared-edge opt-in off leaves existing importer edges untouched', async () => {
    test.setTimeout(180_000);
    const cfg = await api('GET', `/api/v1/importer-configs/${configId}`);
    const scope = cfg.body.config?.scope ?? cfg.body.scope ?? {};
    const patch = await api('PATCH', `/api/v1/importer-configs/${configId}`, {
      scope: { ...scope, importDeclaredEdges: false },
    });
    expect(patch.status).toBe(200);
    await scenario('mock-openshift', 'sbom');
    await scenario('mock-docker-engine', 'sbom');
    const run = await triggerAndWait(api, configId);
    expect(run.status).toBe('COMPLETED');
    const rows = await dependedOnByThisConfig(api, expressId, configId);
    expect(rows.map((r) => r.name).sort()).toEqual([...WORKLOAD_NAMES].sort());
  });

  test('with both opt-ins off an OpenShift run makes no pod request', async () => {
    test.setTimeout(180_000);
    const cfg = await api('GET', `/api/v1/importer-configs/${configId}`);
    const scope = cfg.body.config?.scope ?? cfg.body.scope ?? {};
    await api('PATCH', `/api/v1/importer-configs/${configId}`, {
      scope: { ...scope, importDeclaredEdges: false, includePodImageSbom: false },
    });
    await scenario('mock-openshift', 'baseline');
    await fetch(`${CTL}/reset/mock-openshift`, { method: 'POST' });
    const run = await triggerAndWait(api, configId);
    expect(run.status).toBe('COMPLETED');
    const log = await (await fetch(`${CTL}/requests/mock-openshift`)).json();
    const paths: string[] = log.requests.map((r: any) => r.path);
    expect(paths.length).toBeGreaterThan(0);
    for (const p of paths) expect(p).not.toMatch(/\/(pods|replicasets|replicationcontrollers|jobs)$/);
  });
});
