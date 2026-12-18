import { test, expect } from '@playwright/test';
import pg from 'pg';
import { uuidv7 } from 'uuidv7';
import { readFileSync } from 'node:fs';
import { apiLogin, loginPage, type ApiCall } from '../fixtures/auth.js';

// Spec 099 / ADR-136 Amendment 3 / ADR-138 Amendment 4 - importer-openshift as
// the second observed-topology carrier. The mock cluster's `topology` scenario
// serves labelled running pods, their owning controllers and Services, so the
// Route `pw-shop/web` -> Service `web` -> pods of Deployment `pw-shop/web`
// chain resolves; the `db` StatefulSet has a Service but no Route, so it
// reports an empty set. Covers: opt-off inertness, opt-in emission on the
// workload and Route Topology tabs, the Product Supporting-infrastructure
// disclosure, hide-not-delete when the option is disabled, and that a
// forbidden Services list never fails a run or removes anything.

const BASE = 'https://app.componode-pw.test';
const CTL = 'http://mock-control:9090';
const ENDPOINT = 'https://mock-openshift:6443';
const TOKEN = 'sha256~pw-mock-openshift-token';
const WORKLOAD = { name: 'pw-shop/web', slug: 'pw-shop-deployment-web' };
const ROUTE = { name: 'pw-shop/web', slug: 'pw-shop-route-web' };
const DB = { name: 'pw-shop/db', slug: 'pw-shop-statefulset-db' };
const CLAIM = { slug: 'pw-shop-pvc-db-data' };

function pgClient() {
  const secrets = Object.fromEntries(
    readFileSync('/pw-private/env', 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => l.split('=', 2) as [string, string]),
  );
  return new pg.Client({
    connectionString: `postgres://postgres:${encodeURIComponent(secrets.PWP_POSTGRES_PASSWORD ?? '')}@postgres:5432/componode_pw`,
  });
}

async function scenario(name: string) {
  await fetch(`${CTL}/scenario/mock-openshift`, { method: 'POST', body: JSON.stringify({ name }) });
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

const find = (list: any[], category: string, slug: string) => list.find((c) => c.category === category && c.slug === slug);

async function forward(api: ApiCall, id: string, direction: 'forward' | 'reverse' = 'forward') {
  const res = await api('GET', `/api/v1/components/${id}/observed-topology?direction=${direction}&pageSize=100`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as { data: any[]; visibility: { hiddenClaimCount: number } };
}

async function requestedPaths(): Promise<string[]> {
  const log = await (await fetch(`${CTL}/requests/mock-openshift`)).json();
  return log.requests.map((r: any) => r.path);
}

test.describe.serial('openshift observed topology (spec 099)', () => {
  const runTag = Date.now().toString(36);
  let api: ApiCall;
  let configId = '';
  let scope: Record<string, unknown> = {};
  let workloadId = '';
  let routeId = '';
  let dbId = '';
  let claimId = '';
  let clusterId = '';

  const setTopology = async (on: boolean) => {
    const patch = await api('PATCH', `/api/v1/importer-configs/${configId}`, {
      scope: { ...scope, importObservedTopology: on },
    });
    expect(patch.status, JSON.stringify(patch.body)).toBeLessThan(300);
  };

  test.beforeAll(async ({ request }) => {
    api = await apiLogin(request, BASE, 'ADMIN');
    const cred = await api('POST', '/api/v1/credentials', {
      label: `pw-openshift-topology-${runTag}`,
      secrets: { token: TOKEN, caCert: readFileSync('/pw-private/ca.crt', 'utf8') },
    });
    expect(cred.status, JSON.stringify(cred.body)).toBeLessThan(300);
    const credentialId = (cred.body.credential ?? cred.body).id;
    scope = { endpoint: ENDPOINT };
    const cfg = await api('POST', '/api/v1/importer-configs', {
      importerName: 'openshift',
      label: `pw-openshift-topology-${runTag}`,
      scope,
      credentialIds: [credentialId],
      enabled: true,
    });
    expect(cfg.status, JSON.stringify(cfg.body)).toBeLessThan(300);
    configId = (cfg.body.config ?? cfg.body).id;
    await scenario('topology');
    // The 097 inventory spec asserts the cluster never saw a pod request over
    // the whole log; start this spec's request log clean.
    await fetch(`${CTL}/reset/mock-openshift`, { method: 'POST' });
  });

  test.afterAll(async () => {
    try {
      await scenario('baseline');
      await fetch(`${CTL}/reset/mock-openshift`, { method: 'POST' });
    } catch {
      /* best-effort restore */
    }
  });

  test('option off (default): no Services or pod request, no topology', async () => {
    const run = await triggerAndWait(api, configId);
    expect(run.status, JSON.stringify(run)).toBe('COMPLETED');
    const list = await openshiftComponents(api);
    workloadId = find(list, 'CONTAINER', WORKLOAD.slug)?.id;
    routeId = find(list, 'NETWORK', ROUTE.slug)?.id;
    dbId = find(list, 'CONTAINER', DB.slug)?.id;
    claimId = find(list, 'STORAGE', CLAIM.slug)?.id;
    clusterId = list.find((c) => c.resourceType === 'Cluster')?.id;
    expect(claimId && clusterId, 'claim and Cluster components imported').toBeTruthy();
    expect(workloadId && routeId && dbId, 'workload, Route and db components imported').toBeTruthy();

    expect((await forward(api, workloadId)).data).toHaveLength(0);
    expect((await forward(api, routeId, 'reverse')).data).toHaveLength(0);
    const paths = await requestedPaths();
    expect(paths.some((p) => /\/(services|pods)$/.test(p))).toBe(false);
  });

  test('the importer form shows the observed-topology switch off by default with accurate help', async ({ page }) => {
    await loginPage(page, 'ADMIN');
    await page.goto('/importers/new');
    await page.locator('#i-provider').click();
    await page.getByRole('option', { name: 'OpenShift' }).click();
    await expect(page.getByText(/Report observed topology for each workload/)).toBeVisible();
    const toggle = page.getByRole('switch', { name: /importObservedTopology|observed topology/i }).first();
    await expect(toggle).toBeVisible();
    await expect(toggle).not.toBeChecked();
  });

  test('option on: the workload reports its Route and its cluster placement, the StatefulSet its claim mount', async () => {
    await setTopology(true);
    const run = await triggerAndWait(api, configId);
    expect(run.status, JSON.stringify(run)).toBe('COMPLETED');

    const fwd = await forward(api, workloadId);
    expect(fwd.data.map((r: any) => [r.relation, r.targetComponent.id]).sort()).toEqual(
      [['ATTACHED_TO', routeId], ['RUNS_ON', clusterId]].sort(),
    );
    expect(fwd.data.every((r: any) => r.subjectComponent.id === workloadId)).toBe(true);

    // Spec 101: the StatefulSet's Service has no Route (no attachment), it runs
    // on the Cluster and mounts its claim at the pod's path; the emptyDir volume
    // never appears.
    const db = await forward(api, dbId);
    expect(db.data.map((r: any) => [r.relation, r.targetComponent.id, r.destination ?? null]).sort()).toEqual(
      [['MOUNTS', claimId, '/var/lib/db'], ['RUNS_ON', clusterId, null]].sort(),
    );
    expect(JSON.stringify(db.data)).not.toContain('scratch');

    const claimRev = await forward(api, claimId, 'reverse');
    expect(claimRev.data.map((r: any) => r.subjectComponent.id)).toEqual([dbId]);
    const clusterRev = await forward(api, clusterId, 'reverse');
    expect(clusterRev.data.map((r: any) => r.subjectComponent.id)).toEqual(expect.arrayContaining([workloadId, dbId]));

    const rev = await forward(api, routeId, 'reverse');
    expect(rev.data.map((r: any) => r.subjectComponent.id)).toEqual([workloadId]);

    const paths = await requestedPaths();
    expect(paths.some((p) => p.endsWith('/services'))).toBe(true);
    expect(paths.some((p) => /\/(secrets|configmaps)(\/|$)/.test(p))).toBe(false);
  });

  test('re-running an unchanged cluster keeps exactly one fact per attachment', async () => {
    expect((await triggerAndWait(api, configId)).status).toBe('COMPLETED');
    expect((await forward(api, workloadId)).data).toHaveLength(2);
    expect((await forward(api, dbId)).data).toHaveLength(2);
  });

  test('workload Topology tab lists the Route with provenance; the Route tab lists the workload', async ({ page }) => {
    await loginPage(page, 'VIEWER');
    await page.goto(`/components/${WORKLOAD.slug}?tab=topology`);
    await expect(page.getByRole('radio', { name: 'Instance topology' })).toBeChecked();
    await expect(page.getByText('attached to').first()).toBeVisible();
    await expect(page.getByText('runs on').first()).toBeVisible();
    // The Route shares its name with the workload (`pw-shop/web`), so match by href.
    const routeLink = page.locator(`a[href$="/components/${ROUTE.slug}"]`).first();
    await expect(routeLink).toBeVisible();
    await page.getByRole('button', { name: /1 provenance entry/i }).first().click();
    await expect(page.getByRole('link', { name: 'Source', exact: true })).toBeVisible();
    // Factual surface only: no authoring, suppression or traversal controls.
    await expect(page.getByRole('button', { name: /suppress|hide edge|infer|impact|author/i })).toHaveCount(0);

    await page.goto(`/components/${ROUTE.slug}?tab=topology`);
    const reverse = page.getByRole('radio', { name: 'Observed workloads' });
    await reverse.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('attached to').first()).toBeVisible();
    await expect(page.getByText(/1–1 of 1|1 of 1/).first()).toBeVisible();
  });

  test('the StatefulSet Topology tab shows the claim mount with its path', async ({ page }) => {
    await loginPage(page, 'VIEWER');
    await page.goto(`/components/${DB.slug}?tab=topology`);
    await expect(page.getByText('mounts').first()).toBeVisible();
    await expect(page.getByText('/var/lib/db').first()).toBeVisible();
    await expect(page.locator(`a[href$="/components/${CLAIM.slug}"]`).first()).toBeVisible();
  });

  test('a Product depending on the workload shows the Route under Supporting infrastructure', async ({ page }) => {
    const client = pgClient();
    await client.connect();
    const productId = uuidv7();
    const slug = `pw099-product-${runTag}`;
    try {
      await client.query(
        `INSERT INTO digital_products
           (id, name, slug, description, type, lifecycle, "lobOwnerId", "teamOwnerId", "sunsetAt", "createdBy", "updatedBy", "createdAt", "updatedAt")
         VALUES ($1,$2,$3,NULL,'BUSINESS_CAPABILITY','ACTIVE',NULL,NULL,NULL,NULL,NULL,NOW(),NOW())`,
        [productId, `PW 099 ${runTag}`, slug],
      );
      await client.query(`INSERT INTO product_depends_on_component ("productId", "componentId") VALUES ($1,$2)`, [productId, workloadId]);

      await loginPage(page, 'VIEWER');
      await page.goto(`/products/${slug}?tab=components`);
      await expect(page.getByText(/1 of 1 reachable Components? has visible reported support/)).toBeVisible();
      const toggle = page.getByRole('button', { name: /Supporting infrastructure \(2\) for/ });
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(page.getByText('attached to').first()).toBeVisible();
      await expect(page.locator(`a[href$="/components/${ROUTE.slug}"]`).first()).toBeVisible();
    } finally {
      await client.query(`DELETE FROM product_depends_on_component WHERE "productId" = $1`, [productId]);
      await client.query(`DELETE FROM digital_products WHERE id = $1`, [productId]);
      await client.end();
    }
  });

  test('a forbidden Services list never fails the run or removes data; prior facts and a marker remain', async () => {
    await scenario('services-forbidden');
    const run = await triggerAndWait(api, configId);
    expect(run.status, JSON.stringify(run)).toBe('COMPLETED');

    // Inventory intact, prior claims preserved (field omitted = keep).
    const list = await openshiftComponents(api);
    expect(find(list, 'CONTAINER', WORKLOAD.slug)).toBeTruthy();
    expect(find(list, 'NETWORK', ROUTE.slug)).toBeTruthy();
    expect((await forward(api, workloadId)).data).toHaveLength(2);

    const detail = await api('GET', `/api/v1/components/${workloadId}`);
    const caps = detail.body.component.details?.capabilities ?? {};
    expect(caps.observedTopology?.status).toBe('FORBIDDEN');
    expect(JSON.stringify(caps)).not.toMatch(/sha256~|bearer/i);

    const cluster = list.find((c) => c.resourceType === 'Cluster');
    const clusterDetail = await api('GET', `/api/v1/components/${cluster.id}`);
    expect(clusterDetail.body.component.details?.capabilities?.observedTopology?.status).toBe('FORBIDDEN');
    await scenario('topology');
  });

  test('a mounted claim the run never imported withholds only that workload; prior facts and a content-free marker remain', async () => {
    await scenario('claim-unresolved');
    const run = await triggerAndWait(api, configId);
    expect(run.status, JSON.stringify(run)).toBe('COMPLETED');

    // db-0 mounts `ghost-data`: the StatefulSet keeps its previous facts and says why.
    const db = await forward(api, dbId);
    expect(db.data.map((r: any) => r.relation).sort()).toEqual(['MOUNTS', 'RUNS_ON']);
    const dbDetail = await api('GET', `/api/v1/components/${dbId}`);
    const marker = dbDetail.body.component.details?.capabilities?.observedTopology;
    expect(marker?.status).toBe('UNAVAILABLE');
    expect(JSON.stringify(marker)).not.toContain('ghost-data');

    // The sibling workload is unaffected and still reports a full set.
    expect((await forward(api, workloadId)).data).toHaveLength(2);
    await scenario('topology');
  });

  test('disabling the option hides the rows without deleting them; re-enabling restores them', async () => {
    await setTopology(false);
    const hidden = await forward(api, workloadId);
    expect(hidden.data).toHaveLength(0);
    expect(hidden.visibility.hiddenClaimCount).toBeGreaterThan(0);

    // Disabled runs write nothing and keep inventory.
    expect((await triggerAndWait(api, configId)).status).toBe('COMPLETED');
    expect((await forward(api, workloadId)).data).toHaveLength(0);

    await setTopology(true);
    expect((await forward(api, workloadId)).data).toHaveLength(2);
  });
});
