import { test, expect } from '@playwright/test';
import { apiLogin, loginPage } from '../fixtures/auth.js';

// Spec 106 — Agent-local OpenShift target registry (ADR-138 Amendment 11):
// an Agent-run configuration selects a registry ID the Hub cannot resolve, and
// the spec 105 workspace policy now covers Agent-run configurations. The run
// path (resolution on the Agent host) is covered by the agent and backend
// suites; the e2e stack runs no real Agent, so this spec covers the save,
// policy, count and form surfaces.

const BASE = 'https://app.componode-pw.test';
const ENDPOINT = 'https://mock-openshift:6443';

test.describe.serial('openshift agent-local targets (spec 106)', () => {
  const tag = Date.now().toString(36);
  let api: any;
  let agentId = '';
  let credentialId = '';
  const created: string[] = [];

  test.beforeAll(async ({ request }) => {
    api = await apiLogin(request, BASE, 'ADMIN');
    await api('PATCH', '/api/v1/settings', { requireOpenshiftTarget: false });
    const agent = await api('POST', '/api/v1/agents', { name: `pw-ocp-agent-${tag}` });
    expect(agent.status, JSON.stringify(agent.body)).toBe(201);
    agentId = agent.body.agent.id;
    const cred = await api('POST', '/api/v1/credentials', {
      kind: 'AGENT_MANAGED',
      label: `pw-ocp-agent-cred-${tag}`,
      secretRefMap: { token: { env: 'OS_TOKEN' } },
    });
    expect(cred.status, JSON.stringify(cred.body)).toBe(201);
    credentialId = cred.body.credential.id;
  });

  test.afterAll(async () => {
    try { await api('PATCH', '/api/v1/settings', { requireOpenshiftTarget: false }); } catch { /* best-effort */ }
    for (const id of created) {
      try { await api('DELETE', `/api/v1/importer-configs/${id}`); } catch { /* best-effort */ }
    }
  });

  const save = (label: string, scope: Record<string, unknown>) =>
    api('POST', '/api/v1/importer-configs', {
      importerName: 'openshift', label: `pw-ocp-agent-${label}-${tag}`, scope, agentId, credentialIds: [credentialId],
    });

  test('an Agent-run configuration can select an Agent registry ID without any Hub target', async () => {
    const res = await save('id', { targetId: `agent-only-${tag}` });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.config.scope).toEqual({ targetId: `agent-only-${tag}` });
    created.push(res.body.config.id);
  });

  test('exactly one connection source is accepted for an Agent-run configuration', async () => {
    for (const scope of [{ endpoint: ENDPOINT, targetId: 'x' }, {}, { targetId: '' }]) {
      const res = await save('bad', scope);
      expect(res.status, JSON.stringify(scope)).toBe(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    }
  });

  test('the typed address still works with the policy off', async () => {
    const res = await save('addr', { endpoint: ENDPOINT });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    created.push(res.body.config.id);
  });

  test('policy on: an Agent-run typed address is refused, an ID is accepted, existing ones are counted and editable', async () => {
    const addr = created[created.length - 1]!;
    expect((await api('PATCH', '/api/v1/settings', { requireOpenshiftTarget: true })).status).toBe(200);
    const pol = await api('GET', '/api/v1/settings/importer-policy');
    expect(pol.body.policy.nonCompliantConfigCount).toBeGreaterThanOrEqual(1);

    const refused = await save('refused', { endpoint: ENDPOINT });
    expect(refused.status).toBe(400);
    expect(refused.body.code).toBe('TARGET_REQUIRED');
    const accepted = await save('id2', { targetId: `agent-only-2-${tag}` });
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(201);
    created.push(accepted.body.config.id);

    const rename = await api('PATCH', `/api/v1/importer-configs/${addr}`, { label: `pw-ocp-agent-renamed-${tag}` });
    expect(rename.status).toBe(200);
    const moved = await api('PATCH', `/api/v1/importer-configs/${addr}`, { scope: { endpoint: 'https://other.example.com:6443' } });
    expect(moved.status).toBe(400);
    expect(moved.body.code).toBe('TARGET_REQUIRED');
  });

  test('converting the grandfathered config to an ID clears it from the count', async () => {
    const before = (await api('GET', '/api/v1/settings/importer-policy')).body.policy.nonCompliantConfigCount as number;
    const addr = created[1]!;
    const convert = await api('PATCH', `/api/v1/importer-configs/${addr}`, { scope: { targetId: `converted-${tag}` } });
    expect(convert.status, JSON.stringify(convert.body)).toBe(200);
    const after = (await api('GET', '/api/v1/settings/importer-policy')).body.policy.nonCompliantConfigCount as number;
    expect(after).toBe(before - 1);
  });

  test('admin UI: the setting copy no longer exempts Agent-run configurations', async ({ page }) => {
    await loginPage(page, 'ADMIN');
    await page.goto('/settings/workspace');
    await expect(page.getByRole('switch', { name: /Require Hub-managed targets for OpenShift/ })).toBeChecked();
    await expect(page.getByText(/Agent-run configurations are exempt/)).toHaveCount(0);
    await expect(page.getByText(/entry in the Agent's own registry/)).toBeVisible();
  });

  test('importer form: an Agent-run configuration shows the Agent target ID field', async ({ page }) => {
    const id = created[0]!;
    await loginPage(page, 'ADMIN');
    await page.goto(`/importers/${id}/edit`);
    await expect(page.locator('#i-agent-target')).toHaveValue(`agent-only-${tag}`);
    await expect(page.getByText(/openshift-targets\.json/)).toBeVisible();
  });

  test('policy off again restores typed addresses on Agent-run configurations', async () => {
    expect((await api('PATCH', '/api/v1/settings', { requireOpenshiftTarget: false })).status).toBe(200);
    const res = await save('again', { endpoint: ENDPOINT });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    created.push(res.body.config.id);
  });
});
