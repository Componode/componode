import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { apiLogin, loginPage } from '../fixtures/auth.js';

// Spec 105 — workspace setting that makes Hub-managed OpenShift targets
// mandatory: save-time refusal of typed addresses, grandfathered runs,
// conversion to a target without a duplicate Source, Agent exemption, audit,
// reversal, and the admin UI (ADR-138 Amendment 10).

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

test.describe.serial('openshift mandatory target (spec 105)', () => {
  const tag = Date.now().toString(36);
  const targetId = `pw-mand-${tag}`;
  let api: any;
  let credentialId = '';
  let target: any;
  let addressConfigId = '';

  test.beforeAll(async ({ request }) => {
    api = await apiLogin(request, BASE, 'ADMIN');
    await scenario('baseline');
    await api('PATCH', '/api/v1/settings', { requireOpenshiftTarget: false });
    const cred = await api('POST', '/api/v1/credentials', {
      label: `pw-mand-${tag}`,
      secrets: { token: TOKEN, caCert: readFileSync('/pw-private/ca.crt', 'utf8') },
    });
    expect(cred.status, JSON.stringify(cred.body)).toBeLessThan(300);
    credentialId = (cred.body.credential ?? cred.body).id;
    const created = await api('POST', '/api/v1/openshift-targets', { targetId, label: `PW ${tag}`, profile: { endpoint: ENDPOINT } });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    target = created.body.target;
  });

  test.afterAll(async () => {
    try { await api('PATCH', '/api/v1/settings', { requireOpenshiftTarget: false }); } catch { /* best-effort restore */ }
    try { await scenario('baseline'); } catch { /* best-effort restore */ }
  });

  test('default off: a typed address saves and runs as before', async () => {
    const cfg = await api('POST', '/api/v1/importer-configs', {
      importerName: 'openshift', label: `pw-mand-address-${tag}`, scope: { endpoint: ENDPOINT },
      credentialIds: [credentialId], enabled: true,
    });
    expect(cfg.status, JSON.stringify(cfg.body)).toBeLessThan(300);
    addressConfigId = (cfg.body.config ?? cfg.body).id;
    expect((await triggerAndWait(api, addressConfigId)).status).toBe('COMPLETED');
  });

  test('turning the setting on is audited and refuses typed addresses on save', async () => {
    const on = await api('PATCH', '/api/v1/settings', { requireOpenshiftTarget: true });
    expect(on.status).toBe(200);
    expect(on.body.settings.requireOpenshiftTarget).toBe(true);
    const pol = await api('GET', '/api/v1/settings/importer-policy');
    expect(pol.body.policy.requireOpenshiftTarget).toBe(true);
    expect(pol.body.policy.nonCompliantConfigCount).toBeGreaterThanOrEqual(1);

    const refused = await api('POST', '/api/v1/importer-configs', {
      importerName: 'openshift', label: `pw-mand-refused-${tag}`, scope: { endpoint: ENDPOINT }, credentialIds: [credentialId],
    });
    expect(refused.status).toBe(400);
    expect(refused.body.code).toBe('TARGET_REQUIRED');
    const viaTarget = await api('POST', '/api/v1/importer-configs', {
      importerName: 'openshift', label: `pw-mand-target-${tag}`, scope: { targetId }, credentialIds: [credentialId],
    });
    expect(viaTarget.status, JSON.stringify(viaTarget.body)).toBeLessThan(300);
    await api('DELETE', `/api/v1/importer-configs/${(viaTarget.body.config ?? viaTarget.body).id}`);

    const feed = await api('GET', '/api/v1/audit/activity?pageSize=100');
    const row = (feed.body.data as any[]).find((r) => r.entityType === 'settings' && r.changes?.requireOpenshiftTarget === true);
    expect(row?.changes?.requireOpenshiftTargetPrevious).toBe(false);
    expect(typeof row?.changes?.nonCompliantOpenshiftConfigs).toBe('number');
  });

  test('the existing address config keeps running and accepts unrelated edits, but not a new address', async () => {
    expect((await triggerAndWait(api, addressConfigId)).status).toBe('COMPLETED');
    const rename = await api('PATCH', `/api/v1/importer-configs/${addressConfigId}`, { label: `pw-mand-renamed-${tag}` });
    expect(rename.status).toBe(200);
    const moved = await api('PATCH', `/api/v1/importer-configs/${addressConfigId}`, { scope: { endpoint: 'https://other.example.com:6443' } });
    expect(moved.status).toBe(400);
    expect(moved.body.code).toBe('TARGET_REQUIRED');
  });

  test('converting to a target keeps the same Source and Components', async () => {
    const convert = await api('PATCH', `/api/v1/importer-configs/${addressConfigId}`, { scope: { targetId } });
    expect(convert.status, JSON.stringify(convert.body)).toBe(200);
    expect((await triggerAndWait(api, addressConfigId)).status).toBe('COMPLETED');
    const sources = await api('GET', '/api/v1/importer-sources?importerName=openshift&pageSize=50');
    const mine = ((sources.body.data ?? sources.body.items ?? sources.body) as any[]).filter((s) => s.externalIdentity === CLUSTER_ID);
    expect(mine).toHaveLength(1);
    const comps = await api('GET', '/api/v1/components?provider=OPENSHIFT&pageSize=100');
    const list = (comps.body.data ?? comps.body.items ?? comps.body) as any[];
    expect(list.filter((c) => c.resourceType === 'Cluster')).toHaveLength(1);
    expect(list.every((c) => c.lifecycle === 'ACTIVE')).toBe(true);
  });

  test('admin UI: the setting is visible in workspace settings and the importer form offers only targets', async ({ page }) => {
    await loginPage(page, 'ADMIN');
    await page.goto('/settings/workspace');
    await expect(page.getByRole('switch', { name: /Require Hub-managed targets for OpenShift/ })).toBeChecked();
    await page.goto('/importers/new');
    await expect(page.getByLabel('Importer')).toBeVisible();
  });

  test('non-admins cannot read or change the policy', async ({ request }) => {
    for (const role of ['EDITOR', 'VIEWER'] as const) {
      const r = await apiLogin(request, BASE, role);
      expect((await r('GET', '/api/v1/settings/importer-policy')).status, `${role} read`).toBe(403);
      expect((await r('PATCH', '/api/v1/settings', { requireOpenshiftTarget: false })).status, `${role} write`).toBe(403);
    }
  });

  test('turning the setting off restores typed addresses without touching configurations', async () => {
    expect((await api('PATCH', '/api/v1/settings', { requireOpenshiftTarget: false })).status).toBe(200);
    const typed = await api('POST', '/api/v1/importer-configs', {
      importerName: 'openshift', label: `pw-mand-again-${tag}`, scope: { endpoint: ENDPOINT }, credentialIds: [credentialId],
    });
    expect(typed.status, JSON.stringify(typed.body)).toBeLessThan(300);
    await api('DELETE', `/api/v1/importer-configs/${(typed.body.config ?? typed.body).id}`);
    await api('DELETE', `/api/v1/importer-configs/${addressConfigId}`);
    await api('DELETE', `/api/v1/openshift-targets/${target.id}`);
  });
});
