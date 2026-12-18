import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { apiLogin, type ApiCall } from '../fixtures/auth.js';

// Spec 103 / ADR-138 Amendment 8 - an explicit registry credential for
// private-registry image SBOMs. The docker-engine mock's registry listener
// answers its `sbom-private` scenario only to Basic credentials; the cluster
// mock serves the same running pods as its `sbom` scenario.

const BASE = 'https://app.componode-pw.test';
const CTL = 'http://mock-control:9090';
const ENDPOINT = 'https://mock-openshift:6443';
const TOKEN = 'sha256~pw-mock-openshift-token';
const REGISTRY_HOST = 'mock-docker-engine:5000';
const REGISTRY_USER = 'pw-registry-user';
const REGISTRY_SECRET = 'pw-registry-secret-canary';
const WORKLOAD = 'pw-shop/web';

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

async function bomCount(api: ApiCall): Promise<number> {
  const list = await api('GET', '/api/v1/components?provider=OPENSHIFT&pageSize=100');
  const items: any[] = list.body.data ?? list.body.items ?? list.body.components ?? [];
  const web = items.find((c) => c.name === WORKLOAD && c.category === 'CONTAINER');
  if (!web) return -1;
  const bom = await api('GET', `/api/v1/components/${web.id}/bom?pageSize=100`);
  return (bom.body.data ?? bom.body.items ?? bom.body.entries ?? []).length;
}

async function registryActions(): Promise<string[]> {
  const log = await (await fetch(`${CTL}/requests/mock-docker-engine`)).json();
  return log.requests.filter((r: any) => r.action).map((r: any) => r.action);
}

test.describe.serial('openshift registry credential (spec 103)', () => {
  const runTag = Date.now().toString(36);
  let api: ApiCall;
  let configId = '';
  let credentialId = '';
  const scope = { endpoint: ENDPOINT, includePodImageSbom: true };

  test.beforeAll(async ({ request }) => {
    api = await apiLogin(request, BASE, 'ADMIN');
    const cred = await api('POST', '/api/v1/credentials', {
      label: `pw-openshift-registry-${runTag}`,
      secrets: {
        token: TOKEN,
        caCert: readFileSync('/pw-private/ca.crt', 'utf8'),
        registryUsername: REGISTRY_USER,
        registryPassword: REGISTRY_SECRET,
      },
    });
    expect(cred.status, JSON.stringify(cred.body)).toBeLessThan(300);
    credentialId = (cred.body.credential ?? cred.body).id;
    const cfg = await api('POST', '/api/v1/importer-configs', {
      importerName: 'openshift',
      label: `pw-openshift-registry-${runTag}`,
      scope,
      credentialIds: [credentialId],
      enabled: true,
    });
    expect(cfg.status, JSON.stringify(cfg.body)).toBeLessThan(300);
    configId = (cfg.body.config ?? cfg.body).id;
    await scenario('mock-openshift', 'sbom-private');
    await scenario('mock-docker-engine', 'sbom-private');
    await fetch(`${CTL}/reset/mock-docker-engine`, { method: 'POST' });
  });

  test.afterAll(async () => {
    try {
      await scenario('mock-openshift', 'baseline');
      await scenario('mock-docker-engine', 'baseline');
      await fetch(`${CTL}/reset/mock-openshift`, { method: 'POST' });
      await fetch(`${CTL}/reset/mock-docker-engine`, { method: 'POST' });
    } catch {
      /* best-effort restore */
    }
  });

  test('credential stored but no host listed: registry stays anonymous, run completes, no bill of materials', async () => {
    const run = await triggerAndWait(api, configId);
    expect(run.status, JSON.stringify(run)).toBe('COMPLETED');
    const actions = await registryActions();
    expect(actions.length).toBeGreaterThan(0);
    expect(actions.every((a) => a === 'anonymous')).toBe(true);
    expect(await bomCount(api)).toBe(0);
  });

  test('credential with an unlisted host: the registry never sees it', async () => {
    await fetch(`${CTL}/reset/mock-docker-engine`, { method: 'POST' });
    const patch = await api('PATCH', `/api/v1/importer-configs/${configId}`, {
      scope: { ...scope, registryCredentialHosts: ['other-registry.example.com'] },
    });
    expect(patch.status, JSON.stringify(patch.body)).toBeLessThan(300);
    const run = await triggerAndWait(api, configId);
    expect(run.status, JSON.stringify(run)).toBe('COMPLETED');
    expect((await registryActions()).every((a) => a === 'anonymous')).toBe(true);
    expect(await bomCount(api)).toBe(0);
  });

  test('credential with the registry listed: the workload gets its bill of materials', async () => {
    await fetch(`${CTL}/reset/mock-docker-engine`, { method: 'POST' });
    const patch = await api('PATCH', `/api/v1/importer-configs/${configId}`, {
      scope: { ...scope, registryCredentialHosts: [REGISTRY_HOST] },
    });
    expect(patch.status, JSON.stringify(patch.body)).toBeLessThan(300);
    const run = await triggerAndWait(api, configId);
    expect(run.status, JSON.stringify(run)).toBe('COMPLETED');
    expect(await registryActions()).toContain('basic-ok');
    expect(await bomCount(api)).toBeGreaterThan(0);
  });

  test('the credential is write-only and never appears in the catalog', async () => {
    const cred = await api('GET', `/api/v1/credentials/${credentialId}`);
    expect(JSON.stringify(cred.body)).not.toContain(REGISTRY_SECRET);
    const cfg = await api('GET', `/api/v1/importer-configs/${configId}`);
    expect(JSON.stringify(cfg.body)).not.toContain(REGISTRY_SECRET);
    const list = await api('GET', '/api/v1/components?provider=OPENSHIFT&pageSize=100');
    expect(JSON.stringify(list.body)).not.toContain(REGISTRY_SECRET);
    expect(JSON.stringify(list.body)).not.toContain(REGISTRY_USER);
  });
});
