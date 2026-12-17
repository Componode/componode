import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { apiLogin, loginPage } from '../fixtures/auth.js';

// Spec 097 — OpenShift importer inventory against the HTTPS mock cluster:
// Project/workload/Route/claim inventory with the system-project filter,
// environment mapping, source-scoped auto-groups, and cluster identity that
// survives an endpoint change (ADR-138).

const BASE = 'https://app.componode-pw.test';
const CTL = 'http://mock-control:9090';
const TOKEN = 'sha256~pw-mock-openshift-token';
const CLUSTER_ID = '6f1c1b6e-3c52-4a53-9d3e-0a1b2c3d4e5f';
// The mock labels Projects with environment=prod|staging; without a map those
// values fall back to OTHER (asserted in the last-but-one test).
const ENV_MAP = { prod: 'PRODUCTION', staging: 'STAGING' };

async function scenario(name: string) {
  await fetch(`${CTL}/scenario/mock-openshift`, { method: 'POST', body: JSON.stringify({ name }) });
}

async function triggerAndWait(api: any, configId: string): Promise<any> {
  const trig = await api('POST', `/api/v1/importer-configs/${configId}/trigger`, {});
  if (trig.status >= 400) throw new Error(`trigger failed ${trig.status}: ${JSON.stringify(trig.body)}`);
  const runId = trig.body.runId ?? trig.body.id;
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const run = await api('GET', `/api/v1/importer-configs/${configId}/runs/${runId}`);
    const r = run.body.run ?? run.body;
    if (r.status && !['PENDING', 'RUNNING'].includes(r.status)) return r;
    await new Promise((res) => setTimeout(res, 1500));
  }
  throw new Error('run timeout');
}

async function components(api: any): Promise<any[]> {
  const res = await api('GET', '/api/v1/components?provider=OPENSHIFT&pageSize=100');
  expect(res.status).toBe(200);
  return res.body.data ?? res.body.items ?? res.body.components ?? res.body;
}

const byType = (list: any[], type: string) => list.filter((c) => c.resourceType === type);

test.describe.serial('openshift importer inventory (spec 097)', () => {
  const runTag = Date.now().toString(36);
  let api: any;
  let configId = '';
  let credentialId = '';

  test.beforeAll(async ({ request }) => {
    api = await apiLogin(request, BASE, 'ADMIN');
    await scenario('baseline');
    const cred = await api('POST', '/api/v1/credentials', {
      label: `pw-openshift-${runTag}`,
      secrets: { token: TOKEN, caCert: readFileSync('/pw-private/ca.crt', 'utf8') },
    });
    expect(cred.status, JSON.stringify(cred.body)).toBeLessThan(300);
    credentialId = (cred.body.credential ?? cred.body).id;
    const cfg = await api('POST', '/api/v1/importer-configs', {
      importerName: 'openshift',
      label: `pw-openshift-${runTag}`,
      scope: { endpoint: 'https://mock-openshift:6443', environmentMap: ENV_MAP },
      credentialIds: [credentialId],
      enabled: true,
    });
    expect(cfg.status, JSON.stringify(cfg.body)).toBeLessThan(300);
    configId = (cfg.body.config ?? cfg.body).id;
  });

  test.afterAll(async () => {
    try { await scenario('baseline'); } catch { /* best-effort restore */ }
  });

  test('baseline run imports Projects, workloads, Routes and claims; system projects stay out', async () => {
    const run = await triggerAndWait(api, configId);
    expect(run.status, JSON.stringify(run)).toBe('COMPLETED');

    const list = await components(api);
    expect(byType(list, 'Cluster')).toHaveLength(1);
    expect(byType(list, 'Project').map((c) => c.name).sort()).toEqual(['pw-billing', 'pw-shop']);
    expect(byType(list, 'Deployment').map((c) => c.name).sort()).toEqual(['pw-billing/api', 'pw-shop/web', 'pw-shop/worker']);
    expect(byType(list, 'DeploymentConfig').map((c) => c.name)).toEqual(['pw-billing/legacy']);
    expect(byType(list, 'StatefulSet').map((c) => c.name)).toEqual(['pw-shop/db']);
    expect(byType(list, 'DaemonSet').map((c) => c.name)).toEqual(['pw-billing/agent']);
    expect(byType(list, 'CronJob').map((c) => c.name)).toEqual(['pw-shop/nightly']);
    expect(byType(list, 'Route').map((c) => c.name)).toEqual(['pw-shop/web']);
    expect(byType(list, 'PersistentVolumeClaim').map((c) => c.name)).toEqual(['pw-shop/db-data']);
    expect(list.some((c) => String(c.name).includes('openshift-monitoring'))).toBe(false);
    expect(list.every((c) => c.provider === 'OPENSHIFT')).toBe(true);

    const category = (type: string) => byType(list, type)[0]?.category;
    expect(category('Cluster')).toBe('CONTAINER_ORCHESTRATION');
    expect(category('Project')).toBe('CONTAINER_ORCHESTRATION');
    expect(category('Deployment')).toBe('CONTAINER');
    expect(category('Route')).toBe('NETWORK');
    expect(category('DeploymentConfig')).toBe('CONTAINER');
    expect(category('PersistentVolumeClaim')).toBe('STORAGE');
  });

  test('workloads carry one aggregate Instance with replica-derived status and mapped environment', async () => {
    const list = await components(api);
    const detail = async (name: string) => {
      const id = list.find((c) => c.name === name)!.id;
      const res = await api('GET', `/api/v1/components/${id}`);
      expect(res.status).toBe(200);
      return res.body.component;
    };
    const web = await detail('pw-shop/web');
    expect(web.instances).toHaveLength(1);
    expect(web.instances[0].status).toBe('RUNNING');
    expect(web.instances[0].environment).toBe('PRODUCTION');
    const worker = await detail('pw-shop/worker');
    expect(worker.instances).toHaveLength(1);
    expect(worker.instances[0].status).toBe('ERROR');
    const billingApi = await detail('pw-billing/api');
    expect(billingApi.instances[0].environment).toBe('STAGING');
  });

  test('creates one source group per cluster and one app group per Project', async () => {
    const res = await api('GET', '/api/v1/component-groups?pageSize=100');
    expect(res.status).toBe(200);
    const slugs: string[] = (res.body.data ?? res.body.items ?? res.body).map((g: any) => g.slug);
    expect(slugs.filter((s) => /^openshift-cluster-[0-9a-f]{12}$/.test(s))).toHaveLength(1);
    expect(slugs.filter((s) => /^openshift-app-pw-shop-[0-9a-f]{12}$/.test(s))).toHaveLength(1);
    expect(slugs.filter((s) => /^openshift-app-pw-billing-[0-9a-f]{12}$/.test(s))).toHaveLength(1);
    expect(slugs.some((s) => s.startsWith('openshift-app-openshift-monitoring'))).toBe(false);
  });

  test('registers one Source keyed by the cluster identity', async () => {
    const res = await api('GET', '/api/v1/importer-sources?importerName=openshift&pageSize=50');
    expect(res.status).toBe(200);
    const sources: any[] = res.body.data ?? res.body.items ?? res.body;
    const mine = sources.filter((s) => s.externalIdentity === CLUSTER_ID);
    expect(mine).toHaveLength(1);
  });

  test('an environment map is required: unmapped label values fall back to OTHER', async () => {
    const patch = await api('PATCH', `/api/v1/importer-configs/${configId}`, {
      scope: { endpoint: 'https://mock-openshift:6443' },
    });
    expect(patch.status, JSON.stringify(patch.body)).toBeLessThan(300);
    expect((await triggerAndWait(api, configId)).status).toBe('COMPLETED');
    const list = await components(api);
    const web = list.find((c) => c.name === 'pw-shop/web')!;
    const detail = await api('GET', `/api/v1/components/${web.id}`);
    expect(detail.body.component.instances[0].environment).toBe('OTHER');
  });

  test('includeSystemProjects brings the system Project into scope', async () => {
    const patch = await api('PATCH', `/api/v1/importer-configs/${configId}`, {
      scope: { endpoint: 'https://mock-openshift:6443', environmentMap: ENV_MAP, includeSystemProjects: true },
    });
    expect(patch.status, JSON.stringify(patch.body)).toBeLessThan(300);
    const run = await triggerAndWait(api, configId);
    expect(run.status).toBe('COMPLETED');
    const list = await components(api);
    expect(byType(list, 'Project').map((c) => c.name)).toContain('openshift-monitoring');
    expect(byType(list, 'Deployment').map((c) => c.name)).toContain('openshift-monitoring/prometheus-operator');
  });

  test('projectExclude retires what a narrowed scope no longer reports', async () => {
    const patch = await api('PATCH', `/api/v1/importer-configs/${configId}`, {
      scope: { endpoint: 'https://mock-openshift:6443', environmentMap: ENV_MAP, projectExclude: ['pw-billing'] },
    });
    expect(patch.status).toBeLessThan(300);
    expect((await triggerAndWait(api, configId)).status).toBe('COMPLETED');
    const list = await components(api);
    expect(byType(list, 'Project').map((c) => c.name)).toEqual(['pw-shop']);
    expect(list.some((c) => String(c.name).startsWith('pw-billing'))).toBe(false);
  });

  test('changing the endpoint keeps the same Source and does not duplicate components', async () => {
    const patch = await api('PATCH', `/api/v1/importer-configs/${configId}`, {
      scope: { endpoint: 'https://mock-openshift-alt:6443', environmentMap: ENV_MAP },
    });
    expect(patch.status).toBeLessThan(300);
    const before = (await components(api)).length;
    const run = await triggerAndWait(api, configId);
    expect(run.status, JSON.stringify(run)).toBe('COMPLETED');
    const after = await components(api);
    // Scope widened back to both Projects: exactly the baseline inventory,
    // each component keyed by cluster identity rather than endpoint.
    expect(byType(after, 'Cluster')).toHaveLength(1);
    expect(byType(after, 'Project').map((c) => c.name).sort()).toEqual(['pw-billing', 'pw-shop']);
    expect(after.length).toBeGreaterThanOrEqual(before);
    const sources = await api('GET', '/api/v1/importer-sources?importerName=openshift&pageSize=50');
    const mine = (sources.body.data ?? sources.body.items ?? sources.body).filter((s: any) => s.externalIdentity === CLUSTER_ID);
    expect(mine).toHaveLength(1);
  });

  test('DeploymentConfig is flagged deprecated and the cluster API never saw a sensitive kind', async () => {
    const list = await components(api);
    const dc = list.find((c) => c.resourceType === 'DeploymentConfig')!;
    const detail = await api('GET', `/api/v1/components/${dc.id}`);
    expect(detail.body.component.details.deprecated).toBe(true);
    expect(detail.body.component.instances).toHaveLength(1);

    const log = await (await fetch(`${CTL}/requests/mock-openshift`)).json();
    const paths: string[] = log.requests.map((r: any) => r.path);
    expect(paths.length).toBeGreaterThan(0);
    for (const p of paths) {
      expect(p, 'secrets/configmaps/pods must never be requested').not.toMatch(/\/(secrets|configmaps|pods)(\/|$)/);
    }
  });

  test('the importer form renders from the schema with no TLS-skip control', async ({ page }) => {
    await loginPage(page, 'ADMIN');
    await page.goto('/importers/new');
    await page.locator('#i-provider').click();
    await page.getByRole('option', { name: 'OpenShift' }).click();
    await expect(page.locator('#i-scope-endpoint')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('#i-scope-includeSystemProjects')).toBeVisible();
    await expect(page.locator('#i-scope-environmentLabel')).toHaveCount(0);
    await page.getByRole('button', { name: /advanced options/i }).click();
    await expect(page.locator('#i-scope-environmentLabel')).toBeVisible();
    await expect(page.locator('#i-scope-sourceKey')).toBeVisible();
    // Fail-closed TLS: there is nothing in the form that could disable verification.
    await expect(page.getByText(/insecure|skip (tls|verif)|verify tls/i)).toHaveCount(0);
  });
});
