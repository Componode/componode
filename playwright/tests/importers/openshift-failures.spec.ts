import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { apiLogin } from '../fixtures/auth.js';

// Spec 097 — OpenShift failure semantics (ADR-138 Amendment 1): a forbidden
// inventory kind fails the run without retiring anything, an unserved API
// group is authoritatively empty, TLS is fail-closed, credential errors never
// echo secrets, and optional cluster info degrades instead of failing.

const BASE = 'https://app.componode-pw.test';
const CTL = 'http://mock-control:9090';
const TOKEN = 'sha256~pw-mock-openshift-token';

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

test.describe.serial('openshift importer failure semantics (spec 097)', () => {
  const runTag = `f${Date.now().toString(36)}`;
  let api: any;
  let configId = '';
  const secretsText = () => [TOKEN, readFileSync('/pw-private/ca.crt', 'utf8').split('\n')[1] ?? 'CA'];

  async function createConfig(label: string, secrets: Record<string, string>, scope: Record<string, unknown>) {
    const cred = await api('POST', '/api/v1/credentials', { label, secrets });
    expect(cred.status, JSON.stringify(cred.body)).toBeLessThan(300);
    const cfg = await api('POST', '/api/v1/importer-configs', {
      importerName: 'openshift', label, scope, credentialIds: [(cred.body.credential ?? cred.body).id], enabled: true,
    });
    expect(cfg.status, JSON.stringify(cfg.body)).toBeLessThan(300);
    return (cfg.body.config ?? cfg.body).id as string;
  }

  test.beforeAll(async ({ request }) => {
    api = await apiLogin(request, BASE, 'ADMIN');
    await scenario('baseline');
    configId = await createConfig(
      `pw-openshift-fail-${runTag}`,
      { token: TOKEN, caCert: readFileSync('/pw-private/ca.crt', 'utf8') },
      { endpoint: 'https://mock-openshift:6443' },
    );
    expect((await triggerAndWait(api, configId)).status).toBe('COMPLETED');
  });

  test.afterAll(async () => {
    try { await scenario('baseline'); } catch { /* best-effort restore */ }
  });

  test('forbidden Routes fail the run and leave existing inventory ACTIVE', async () => {
    const before = (await components(api)).length;
    expect(before).toBeGreaterThan(0);
    await scenario('routes-forbidden');
    const run = await triggerAndWait(api, configId);
    expect(run.status).toBe('FAILED');
    const after = await components(api);
    expect(after).toHaveLength(before);
    expect(after.every((c) => c.lifecycle !== 'RETIRED')).toBe(true);
    const text = JSON.stringify(run);
    for (const s of secretsText()) expect(text).not.toContain(s);
  });

  test('an unserved Route API is authoritatively empty and retires prior Routes', async () => {
    await scenario('routes-absent');
    const run = await triggerAndWait(api, configId);
    expect(run.status, JSON.stringify(run)).toBe('COMPLETED');
    const list = await components(api);
    expect(list.filter((c) => c.resourceType === 'Route')).toHaveLength(0);
    expect(list.filter((c) => c.resourceType === 'Deployment').length).toBeGreaterThan(0);
    // The Cluster component records why Routes are missing.
    const cluster = list.find((c) => c.resourceType === 'Cluster')!;
    const detail = await api('GET', `/api/v1/components/${cluster.id}`);
    expect(detail.body.component.details.capabilities.routes.status).toBe('UNAVAILABLE');
  });

  test('an unauthorized token fails the run without echoing the token', async () => {
    await scenario('unauthorized');
    const run = await triggerAndWait(api, configId);
    expect(run.status).toBe('FAILED');
    for (const s of secretsText()) expect(JSON.stringify(run)).not.toContain(s);
  });

  test('a CA that does not sign the endpoint fails closed (no skip-verify)', async () => {
    await scenario('baseline');
    // `caCert` REPLACES system trust (the app container also trusts the
    // workload CA), so a certificate that is not the endpoint's issuer must
    // fail verification instead of falling back.
    const wrongCa = readFileSync('/pw-private/certs/dex.crt', 'utf8');
    const id = await createConfig(`pw-openshift-wrongca-${runTag}`, { token: TOKEN, caCert: wrongCa }, { endpoint: 'https://mock-openshift:6443' });
    const run = await triggerAndWait(api, id);
    expect(run.status).toBe('FAILED');
    expect(JSON.stringify(run).toLowerCase()).toMatch(/tls|certificate/);
    for (const s of secretsText()) expect(JSON.stringify(run)).not.toContain(s);
  });

  test('an http endpoint is rejected at save time', async () => {
    const cred = await api('POST', '/api/v1/credentials', { label: `pw-openshift-http-${runTag}`, secrets: { token: TOKEN } });
    const cfg = await api('POST', '/api/v1/importer-configs', {
      importerName: 'openshift',
      label: `pw-openshift-http-${runTag}`,
      scope: { endpoint: 'http://mock-openshift:6443' },
      credentialIds: [(cred.body.credential ?? cred.body).id],
      enabled: true,
    });
    expect(cfg.status).toBeGreaterThanOrEqual(400);
    expect(cfg.status).toBeLessThan(500);
  });

  test('unreadable cluster info degrades: run completes with identity from the pinned sourceKey', async () => {
    await scenario('no-cluster-info');
    const sourceKey = `pw-noinfo-${runTag}`;
    const id = await createConfig(
      `pw-openshift-noinfo-${runTag}`,
      { token: TOKEN, caCert: readFileSync('/pw-private/ca.crt', 'utf8') },
      { endpoint: 'https://mock-openshift-alt:6443', sourceKey },
    );
    const run = await triggerAndWait(api, id);
    expect(run.status, JSON.stringify(run)).toBe('COMPLETED');

    const sources = await api('GET', '/api/v1/importer-sources?importerName=openshift&pageSize=100');
    const list: any[] = sources.body.data ?? sources.body.items ?? sources.body;
    const pinned = list.find((s) => String(s.externalIdentity).includes(sourceKey));
    expect(pinned, 'Source keyed by the pinned sourceKey').toBeTruthy();

    // Clean up: this Source shares Project names with the real cluster, so
    // retire it (delete the config first — a bound Source cannot be retired)
    // to keep sibling specs' inventories unambiguous.
    expect((await api('DELETE', `/api/v1/importer-configs/${id}`)).status).toBeLessThan(300);
    const retired = await api('POST', `/api/v1/importer-sources/${pinned.id}/retire`, {});
    expect(retired.status, JSON.stringify(retired.body)).toBeLessThan(300);
  });
});
