import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { apiLogin, loginPage, type ApiCall } from '../fixtures/auth.js';

// Spec 100 / ADR-137 Amendment 1 / ADR-138 Amendment 5 - importer-openshift
// Route TLS certificate tracking. The mock cluster's `route-certs*` scenarios
// serve Routes in `pw-shop` that declare public certificates (valid, expired),
// one edge Route with none, one passthrough Route and one with unreadable text;
// every Route also carries a private-key sentinel that must never reach the
// catalog.

const BASE = 'https://app.componode-pw.test';
const CTL = 'http://mock-control:9090';
const ENDPOINT = 'https://mock-openshift:6443';
const TOKEN = 'sha256~pw-mock-openshift-token';
const SENTINEL = 'SENTINEL-PRIVATE-KEY-BODY';
const WEB_CERT = { name: 'pw-shop/web certificate', slug: 'pw-shop-route-certificate-web' };
const EXPIRED_CERT = { name: 'pw-shop/expired certificate', slug: 'pw-shop-route-certificate-expired' };
const UNTRACKED = ['default', 'pass', 'broken'];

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

const certs = (list: any[]) => list.filter((c) => c.category === 'CERTIFICATE');

async function detailsOf(api: ApiCall, id: string): Promise<any> {
  const res = await api('GET', `/api/v1/components/${id}`);
  expect(res.status).toBe(200);
  return res.body.component;
}

async function attention(api: ApiCall): Promise<any[]> {
  // The kind-filtered worklist: the dashboard preview is short and shared by
  // every test on the stack, so other workloads' failures push this kind out.
  const res = await api('GET', '/api/v1/dashboard/attention?kind=CERTIFICATE_CHANGED&pageSize=100');
  expect(res.status).toBe(200);
  return res.body.data as any[];
}

test.describe.serial('openshift route certificates (spec 100)', () => {
  const runTag = Date.now().toString(36);
  let api: ApiCall;
  let configId = '';
  let scope: Record<string, unknown> = {};
  let webCertId = '';

  const setScope = async (patch: Record<string, unknown>) => {
    scope = { ...scope, ...patch };
    const res = await api('PATCH', `/api/v1/importer-configs/${configId}`, { scope });
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  };

  test.beforeAll(async ({ request }) => {
    api = await apiLogin(request, BASE, 'ADMIN');
    const cred = await api('POST', '/api/v1/credentials', {
      label: `pw-openshift-certs-${runTag}`,
      secrets: { token: TOKEN, caCert: readFileSync('/pw-private/ca.crt', 'utf8') },
    });
    expect(cred.status, JSON.stringify(cred.body)).toBeLessThan(300);
    const credentialId = (cred.body.credential ?? cred.body).id;
    scope = { endpoint: ENDPOINT };
    const cfg = await api('POST', '/api/v1/importer-configs', {
      importerName: 'openshift',
      label: `pw-openshift-certs-${runTag}`,
      scope,
      credentialIds: [credentialId],
      enabled: true,
    });
    expect(cfg.status, JSON.stringify(cfg.body)).toBeLessThan(300);
    configId = (cfg.body.config ?? cfg.body).id;
    await scenario('route-certs');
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

  test('option off (default): no certificate components and no key text anywhere', async () => {
    const run = await triggerAndWait(api, configId);
    expect(run.status, JSON.stringify(run)).toBe('COMPLETED');
    const list = await openshiftComponents(api);
    expect(certs(list)).toHaveLength(0);
    expect(JSON.stringify(list)).not.toContain(SENTINEL);
  });

  test('the importer form shows the Route certificate switch off by default', async ({ page }) => {
    await loginPage(page, 'ADMIN');
    await page.goto('/importers/new');
    await page.locator('#i-provider').click();
    await page.getByRole('option', { name: 'OpenShift' }).click();
    await expect(page.getByText(/Record the public certificate each Route declares/)).toBeVisible();
    const toggle = page.getByRole('switch', { name: /trackRouteCertificates|Route certificates/i }).first();
    await expect(toggle).toBeVisible();
    await expect(toggle).not.toBeChecked();
  });

  test('option on: only Routes that declare a readable certificate get a Certificate Component', async () => {
    await setScope({ trackRouteCertificates: true, importDeclaredEdges: true });
    const run = await triggerAndWait(api, configId);
    expect(run.status, JSON.stringify(run)).toBe('COMPLETED');

    const list = await openshiftComponents(api);
    const found = certs(list);
    expect(found.map((c) => c.slug).sort()).toEqual([EXPIRED_CERT.slug, WEB_CERT.slug].sort());
    for (const name of UNTRACKED) expect(found.some((c) => c.slug.endsWith(`-${name}`))).toBe(false);
    webCertId = found.find((c) => c.slug === WEB_CERT.slug).id;

    const web = await detailsOf(api, webCertId);
    expect(web.details.certificate.subject).toContain('CN=localhost');
    expect(web.details.certificate.trusted).toBeNull();
    expect(web.details.certificate.authorizationError).toBe('NOT_ASSESSED');
    expect(web.details.changedAt).toBeUndefined();

    const expired = await detailsOf(api, found.find((c) => c.slug === EXPIRED_CERT.slug).id);
    expect(new Date(expired.details.certificate.notAfter).getTime()).toBeLessThan(Date.now());

    // The unreadable Route is imported normally and carries the marker; the Cluster reports it too.
    const broken = list.find((c) => c.slug === 'pw-shop-route-broken');
    expect(broken).toBeTruthy();
    expect((await detailsOf(api, broken.id)).details.capabilities.routeCertificates.status).toBe('UNAVAILABLE');
    const cluster = list.find((c) => c.resourceType === 'Cluster');
    expect((await detailsOf(api, cluster.id)).details.capabilities.routeCertificates.status).toBe('UNAVAILABLE');

    expect(JSON.stringify(list)).not.toContain(SENTINEL);
    expect(JSON.stringify(web)).not.toContain(SENTINEL);
  });

  test('the certificate page shows details with trust not assessed and no key text', async ({ page }) => {
    await loginPage(page, 'VIEWER');
    await page.goto(`/components/${WEB_CERT.slug}`);
    await expect(page.getByText('TLS certificate').first()).toBeVisible();
    await expect(page.getByText('CN=localhost').first()).toBeVisible();
    await expect(page.getByText('Trust not assessed')).toBeVisible();
    await expect(page.getByText('Untrusted')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /acknowledge/i })).toHaveCount(0);
    expect(await page.content()).not.toContain(SENTINEL);
  });

  test('an unchanged cluster stays quiet across reruns', async () => {
    const before = await detailsOf(api, webCertId);
    for (let i = 0; i < 2; i++) expect((await triggerAndWait(api, configId)).status).toBe('COMPLETED');
    const after = await detailsOf(api, webCertId);
    expect(after.updatedAt).toBe(before.updatedAt);
    expect(after.details).toEqual(before.details);
    expect((await attention(api)).filter((a) => a.href === `/components/${WEB_CERT.slug}`)).toHaveLength(0);
  });

  test('a replaced certificate is classified and surfaced, and acknowledging clears it', async ({ page }) => {
    await scenario('route-certs-renewed');
    expect((await triggerAndWait(api, configId)).status).toBe('COMPLETED');
    const web = await detailsOf(api, webCertId);
    expect(web.details.changedAt).toBeTruthy();
    expect(['RENEWED', 'ISSUER_CHANGED', 'IDENTITY_CHANGED']).toContain(web.details.previous.classification);
    expect((await attention(api)).filter((a) => a.href === `/components/${WEB_CERT.slug}`)).toHaveLength(1);

    await loginPage(page, 'ADMIN');
    await page.goto(`/components/${WEB_CERT.slug}`);
    await page.getByRole('button', { name: /acknowledge/i }).click();
    await expect(page.getByRole('button', { name: /acknowledge/i })).toHaveCount(0);
    expect((await attention(api)).filter((a) => a.href === `/components/${WEB_CERT.slug}`)).toHaveLength(0);
  });

  test('a Route that stops declaring a certificate is classified "no longer declared" and kept', async ({ page }) => {
    await scenario('route-certs-removed');
    expect((await triggerAndWait(api, configId)).status).toBe('COMPLETED');
    const web = await detailsOf(api, webCertId);
    expect(web.lifecycle).toBe('ACTIVE');
    expect(web.details.previous.classification).toBe('CERTIFICATE_NOT_DECLARED');
    const items = (await attention(api)).filter((a) => a.href === `/components/${WEB_CERT.slug}`);
    expect(items).toHaveLength(1);
    expect(items[0].detail).toMatch(/Certificate no longer declared/);

    await loginPage(page, 'VIEWER');
    await page.goto(`/components/${WEB_CERT.slug}`);
    await expect(page.getByText(/no longer declares its own certificate/i)).toBeVisible();
    await expect(page.getByText(/no longer serves TLS/i)).toHaveCount(0);
  });

  test('no private key text ever reached any component after all runs', async () => {
    const list = await openshiftComponents(api);
    expect(JSON.stringify(list)).not.toContain(SENTINEL);
    for (const c of list) expect(JSON.stringify(await detailsOf(api, c.id))).not.toContain(SENTINEL);
  });

  test('turning tracking off stops showing the certificates without failing the run', async () => {
    await scenario('route-certs');
    // importDeclaredEdges needs an edge source, so it goes off with the option.
    await setScope({ trackRouteCertificates: false, importDeclaredEdges: false });
    expect((await triggerAndWait(api, configId)).status).toBe('COMPLETED');
    expect(certs(await openshiftComponents(api))).toHaveLength(0);
  });
});
