import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { apiLogin, loginPage } from '../fixtures/auth.js';

// Spec 096 / ADR-137: TLS certificate tracking in the Web URL importer —
// inventory, no-write-when-unchanged, change → Needs attention, acknowledge.
// The mock `tls-fixture.mock.test:9443` serves certificate A normally and a
// different certificate B under the `tls-rotated` scenario.

const BASE = 'https://app.componode-pw.test';
const CTL = 'http://mock-control:9090';
const TLS_URL = 'https://tls-fixture.mock.test:9443/';

async function scenario(name: string) {
  const res = await fetch(`${CTL}/scenario/mock-url-importers`, { method: 'POST', body: JSON.stringify({ name }) });
  expect(res.status).toBe(200);
}

async function triggerAndWait(api: any, configId: string): Promise<string> {
  const trig = await api('POST', `/api/v1/importer-configs/${configId}/trigger`, {});
  if (trig.status >= 400) throw new Error(`trigger failed ${trig.status}: ${JSON.stringify(trig.body)}`);
  const runId = trig.body.runId ?? trig.body.id;
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const run = await api('GET', `/api/v1/importer-configs/${configId}/runs/${runId}`);
    const status = run.body.status ?? run.body.run?.status;
    if (status && !['PENDING', 'RUNNING'].includes(status)) return status;
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error('run timeout');
}

function scope(profileName: string, track: boolean | undefined) {
  return {
    sourceKey: randomUUID(),
    components: [
      {
        componentKey: randomUUID(),
        name: profileName,
        instances: [
          {
            instanceKey: randomUUID(),
            environment: 'PRODUCTION',
            url: TLS_URL,
            ...(track === false ? { trackTlsCertificate: false } : {}),
            check: { checkKey: randomUUID(), name: 'Availability', method: 'GET', enabled: true, authMode: 'NONE' },
          },
        ],
      },
    ],
  };
}

async function findComponent(api: any, name: string): Promise<any | undefined> {
  const res = await api('GET', `/api/v1/components?search=${encodeURIComponent(name)}&includeRetired=true&pageSize=50`);
  expect(res.status).toBe(200);
  const items = res.body.items ?? res.body.data ?? [];
  return items.find((c: any) => c.name === name);
}

// The kind-filtered worklist: the dashboard preview is short and shared by
// every test on the stack, so other workloads' failures push this kind out.
async function certificateAttention(api: any, certName: string): Promise<any[]> {
  const res = await api('GET', `/api/v1/dashboard/attention?kind=CERTIFICATE_CHANGED&pageSize=100&search=${encodeURIComponent(certName)}`);
  expect(res.status).toBe(200);
  return res.body.data;
}

const detail = async (api: any, id: string) => (await api('GET', `/api/v1/components/${id}`)).body.component;

test.describe.serial('tls certificate tracking', () => {
  const suffix = randomUUID().slice(0, 8);
  const profile = `TLS Fixture ${suffix}`;
  const certName = `${profile} — PRODUCTION certificate`;
  let configId: string;
  let certId: string;

  test('inventories the certificate and wires the endpoint dependency', async ({ request }) => {
    await scenario('baseline');
    const api = await apiLogin(request, BASE, 'ADMIN');
    const created = await api('POST', '/api/v1/importer-configs', {
      importerName: 'web-url', label: `tls-${suffix}`, scope: scope(profile, undefined),
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    configId = created.body.config.id;
    expect(await triggerAndWait(api, configId)).toBe('COMPLETED');

    const cert = await findComponent(api, certName);
    expect(cert, 'certificate component').toBeTruthy();
    certId = cert.id;
    expect(cert.category).toBe('CERTIFICATE');
    const d = (await detail(api, certId)).details;
    expect(d.certificate.fingerprintSha256).toMatch(/^[0-9A-F:]{95}$/);
    expect(d.certificate.sans).toContain('tls-fixture.mock.test');
    expect(typeof d.certificate.trusted).toBe('boolean'); // trust depends on the Hub's CA bundle (the workload CA is mounted)
    expect(d.changedAt).toBeUndefined();

    const endpoint = await findComponent(api, profile);
    const rel = await api('GET', `/api/v1/components/${endpoint.id}/relationships`);
    expect(rel.status).toBe(200);
    const deps = (rel.body.relationships?.dependsOn ?? []).map((c: any) => c.id);
    expect(deps).toContain(certId);

    expect(await certificateAttention(api, certName)).toHaveLength(0);
  });

  test('an unchanged certificate leaves the record untouched', async ({ request }) => {
    const api = await apiLogin(request, BASE, 'ADMIN');
    const before = await detail(api, certId);
    expect(await triggerAndWait(api, configId)).toBe('COMPLETED');
    const after = await detail(api, certId);
    expect(after.details).toEqual(before.details);
    expect(after.updatedAt).toBe(before.updatedAt);
  });

  test('a rotated certificate raises a Needs-attention entry that can be acknowledged', async ({ request, page }) => {
    const api = await apiLogin(request, BASE, 'ADMIN');
    const before = (await detail(api, certId)).details.certificate.fingerprintSha256;
    await scenario('tls-rotated');
    expect(await triggerAndWait(api, configId)).toBe('COMPLETED');

    const d = (await detail(api, certId)).details;
    expect(d.certificate.fingerprintSha256).not.toBe(before);
    expect(d.previous.fingerprintSha256).toBe(before);
    expect(d.previous.classification).toBe('RENEWED');
    expect(d.changedAt).toBeTruthy();

    // Worklist entry, then acknowledge from the component page (EDITOR).
    const worklist = `/attention?kind=CERTIFICATE_CHANGED&q=${encodeURIComponent(certName)}`;
    await loginPage(page, 'EDITOR');
    await page.goto(worklist);
    const entry = page.getByRole('link', { name: certName, exact: true });
    await expect(entry).toBeVisible();
    await entry.click();
    await expect(page.getByText('TLS certificate')).toBeVisible();
    await page.getByRole('button', { name: /acknowledge/i }).click();
    await expect(page.getByRole('button', { name: /acknowledge/i })).toHaveCount(0);

    await page.goto(worklist);
    await expect(page.getByText('No items match')).toBeVisible();
    await expect(entry).toHaveCount(0);
    const audit = await api('GET', `/api/v1/audit/entities/component/${certId}`);
    expect(JSON.stringify(audit.body)).toContain('certificate.acknowledged');

    // A further rotation re-raises it.
    await scenario('baseline');
    expect(await triggerAndWait(api, configId)).toBe('COMPLETED');
    expect(await certificateAttention(api, certName)).toHaveLength(1);
  });

  test('a viewer cannot acknowledge', async ({ request }) => {
    const viewer = await apiLogin(request, BASE, 'VIEWER');
    const res = await viewer('POST', `/api/v1/components/${certId}/certificate/acknowledge`, {});
    expect(res.status).toBe(403);
  });

  test('opting an instance out retires its certificate component', async ({ request }) => {
    const api = await apiLogin(request, BASE, 'ADMIN');
    const cfg = (await api('GET', `/api/v1/importer-configs/${configId}`)).body.config;
    const next = structuredClone(cfg.scope);
    next.components[0].instances[0].trackTlsCertificate = false;
    const patched = await api('PATCH', `/api/v1/importer-configs/${configId}`, { scope: next });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    expect(await triggerAndWait(api, configId)).toBe('COMPLETED');
    expect((await detail(api, certId)).lifecycle).toBe('RETIRED');
    await scenario('baseline');
  });
});
