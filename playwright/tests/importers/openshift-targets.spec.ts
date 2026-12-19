import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { apiLogin, loginPage } from '../fixtures/auth.js';

// Spec 104 — Hub-managed OpenShift targets against the HTTPS mock cluster:
// registry CRUD with kind separation, importing through a selected target
// with the same Source as an address-carrying config, test, disable and
// delete guards, audit without secrets, and the admin UI (ADR-122 A2,
// ADR-138 A9).

const BASE = 'https://app.componode-pw.test';
const CTL = 'http://mock-control:9090';
const ENDPOINT = 'https://mock-openshift:6443';
const TOKEN = 'sha256~pw-mock-openshift-token';
const CLUSTER_ID = '6f1c1b6e-3c52-4a53-9d3e-0a1b2c3d4e5f';

async function scenario(name: string) {
  await fetch(`${CTL}/scenario/mock-openshift`, { method: 'POST', body: JSON.stringify({ name }) });
}

async function triggerAndWait(api: any, configId: string): Promise<any> {
  const trig = await api('POST', `/api/v1/importer-configs/${configId}/trigger`, {});
  if (trig.status >= 400) return { httpStatus: trig.status, body: trig.body };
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

test.describe.serial('openshift hub targets (spec 104)', () => {
  const tag = Date.now().toString(36);
  const targetId = `pw-os-${tag}`;
  let api: any;
  let credentialId = '';
  let target: any;
  let targetConfigId = '';
  let addressConfigId = '';

  test.beforeAll(async ({ request }) => {
    api = await apiLogin(request, BASE, 'ADMIN');
    await scenario('baseline');
    const cred = await api('POST', '/api/v1/credentials', {
      label: `pw-os-target-${tag}`,
      secrets: { token: TOKEN, caCert: readFileSync('/pw-private/ca.crt', 'utf8') },
    });
    expect(cred.status, JSON.stringify(cred.body)).toBeLessThan(300);
    credentialId = (cred.body.credential ?? cred.body).id;
  });

  test.afterAll(async () => {
    try { await scenario('baseline'); } catch { /* best-effort restore */ }
  });

  test('registers a target and keeps it out of the Docker registry', async () => {
    const bad = await api('POST', '/api/v1/openshift-targets', { targetId: `bad-${tag}`, label: 'bad', profile: { endpoint: 'http://mock-openshift:6443' } });
    expect(bad.status).toBe(400);
    const created = await api('POST', '/api/v1/openshift-targets', { targetId, label: `PW ${tag}`, profile: { endpoint: ENDPOINT } });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    target = created.body.target;
    expect(target).toMatchObject({ kind: 'OPENSHIFT', enabled: true, profile: { endpoint: ENDPOINT } });
    const dup = await api('POST', '/api/v1/openshift-targets', { targetId, label: 'dup', profile: { endpoint: ENDPOINT } });
    expect(dup.status).toBe(409);
    const docker = await api('GET', '/api/v1/docker-targets?pageSize=100');
    expect((docker.body.data as any[]).some((t) => t.targetId === targetId)).toBe(false);
    const viaDocker = await api('GET', `/api/v1/docker-targets/${target.id}`);
    expect(viaDocker.status).toBe(404);
    // The combined read-only list shows the target with its kind and narrows by kind.
    const combined = await api('GET', '/api/v1/hub-targets?pageSize=100');
    expect(combined.status).toBe(200);
    expect((combined.body.data as any[]).find((t) => t.targetId === targetId)?.kind).toBe('OPENSHIFT');
    const dockerOnly = await api('GET', '/api/v1/hub-targets?kind=DOCKER&pageSize=100');
    expect((dockerOnly.body.data as any[]).some((t) => t.targetId === targetId)).toBe(false);
    const openshiftOnly = await api('GET', '/api/v1/hub-targets?kind=OPENSHIFT&pageSize=100');
    expect((openshiftOnly.body.data as any[]).some((t) => t.targetId === targetId)).toBe(true);
  });

  test('imports through the target with the same Source as an address-carrying config', async () => {
    const viaTarget = await api('POST', '/api/v1/importer-configs', {
      importerName: 'openshift', label: `pw-os-via-target-${tag}`, scope: { targetId },
      credentialIds: [credentialId], enabled: true,
    });
    expect(viaTarget.status, JSON.stringify(viaTarget.body)).toBeLessThan(300);
    targetConfigId = (viaTarget.body.config ?? viaTarget.body).id;
    const both = await api('POST', '/api/v1/importer-configs', {
      importerName: 'openshift', label: `pw-os-both-${tag}`, scope: { targetId, endpoint: ENDPOINT }, credentialIds: [credentialId],
    });
    expect(both.status).toBe(400);

    const run1 = await triggerAndWait(api, targetConfigId);
    expect(run1.status, JSON.stringify(run1)).toBe('COMPLETED');

    const viaAddress = await api('POST', '/api/v1/importer-configs', {
      importerName: 'openshift', label: `pw-os-via-address-${tag}`, scope: { endpoint: ENDPOINT },
      credentialIds: [credentialId], enabled: true,
    });
    expect(viaAddress.status, JSON.stringify(viaAddress.body)).toBeLessThan(300);
    addressConfigId = (viaAddress.body.config ?? viaAddress.body).id;
    expect((await triggerAndWait(api, addressConfigId)).status).toBe('COMPLETED');

    const sources = await api('GET', '/api/v1/importer-sources?importerName=openshift&pageSize=50');
    const mine = ((sources.body.data ?? sources.body.items ?? sources.body) as any[]).filter((s) => s.externalIdentity === CLUSTER_ID);
    expect(mine).toHaveLength(1);
    const comps = await api('GET', '/api/v1/components?provider=OPENSHIFT&pageSize=100');
    const list = (comps.body.data ?? comps.body.items ?? comps.body) as any[];
    expect(list.filter((c) => c.resourceType === 'Cluster')).toHaveLength(1);
    expect(list.every((c) => c.lifecycle === 'ACTIVE')).toBe(true);
  });

  test('tests the target with the configuration credentials; sanitized failure when unreachable', async () => {
    const ok = await api('POST', `/api/v1/openshift-targets/${target.id}/test`, { configId: targetConfigId });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ ok: true });
    const foreign = await api('POST', `/api/v1/openshift-targets/${target.id}/test`, { configId: addressConfigId });
    expect(foreign.body).toMatchObject({ ok: false, error: 'TARGET_RESOLUTION_FAILED' });
    expect(JSON.stringify(ok.body) + JSON.stringify(foreign.body)).not.toContain(TOKEN);
  });

  test('delete is blocked while referenced; disable blocks runs; enable restores them', async () => {
    const blocked = await api('DELETE', `/api/v1/openshift-targets/${target.id}`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('TARGET_IN_USE');

    expect((await api('POST', `/api/v1/openshift-targets/${target.id}/disable`)).status).toBe(200);
    const denied = await triggerAndWait(api, targetConfigId);
    expect(denied.httpStatus ?? denied.errorType).toBeTruthy();
    const afterDisable = await api('POST', '/api/v1/importer-configs', {
      importerName: 'openshift', label: `pw-os-disabled-${tag}`, scope: { targetId }, credentialIds: [credentialId],
    });
    expect(afterDisable.status).toBe(409);
    expect(afterDisable.body.code).toBe('TARGET_DISABLED');

    expect((await api('POST', `/api/v1/openshift-targets/${target.id}/enable`)).status).toBe(200);
    expect((await triggerAndWait(api, targetConfigId)).status).toBe('COMPLETED');
  });

  test('audits lifecycle actions without secrets', async () => {
    const feed = await api('GET', '/api/v1/audit/activity?pageSize=100');
    expect(feed.status).toBe(200);
    const rows = (feed.body.data as any[]).filter((r) => r.entityType === 'openshift_target' && r.entityId === target.id);
    const actions = rows.map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['created', 'tested', 'disabled', 'enabled']));
    expect(JSON.stringify(rows)).not.toContain(TOKEN);
  });

  test('admin UI lists the target and exposes its detail with usage', async ({ page }) => {
    await loginPage(page, 'ADMIN');
    await page.goto('/targets?kind=OPENSHIFT');
    await expect(page.getByRole('heading', { name: 'Targets' })).toBeVisible();
    await expect(page.getByRole('link', { name: `PW ${tag}` })).toBeVisible();
    // Spec 107: the per-kind admin path redirects to the generic Targets page.
    await page.goto('/openshift-targets');
    await expect(page).toHaveURL(/\/targets\?kind=OPENSHIFT/);
    await expect(page.getByRole('heading', { name: 'Targets' })).toBeVisible();
    await expect(page.getByRole('link', { name: `PW ${tag}` })).toBeVisible();
    await page.getByRole('link', { name: `PW ${tag}` }).click();
    await expect(page.getByText(ENDPOINT)).toBeVisible();
    await expect(page.getByText(/Used by/)).toBeVisible();
    await page.goto('/importers/new');
    await expect(page.getByLabel('Importer')).toBeVisible();
  });

  test('editors and viewers cannot manage targets', async ({ request }) => {
    for (const role of ['EDITOR', 'VIEWER'] as const) {
      const r = await apiLogin(request, BASE, role);
      const create = await r('POST', '/api/v1/openshift-targets', { targetId: `deny-${tag}`, label: 'x', profile: { endpoint: ENDPOINT } });
      expect(create.status, `${role} create`).toBe(403);
      const del = await r('DELETE', `/api/v1/openshift-targets/${target.id}`);
      expect(del.status, `${role} delete`).toBe(403);
      expect((await r('GET', '/api/v1/hub-targets')).status, `${role} combined list`).toBe(403);
    }
  });

  test('cleanup: deletes the target once no configuration references it', async () => {
    await api('DELETE', `/api/v1/importer-configs/${targetConfigId}`);
    await api('DELETE', `/api/v1/importer-configs/${addressConfigId}`);
    const del = await api('DELETE', `/api/v1/openshift-targets/${target.id}`);
    expect(del.status).toBe(204);
  });
});
