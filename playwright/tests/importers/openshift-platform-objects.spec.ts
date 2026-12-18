import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { apiLogin, type ApiCall } from '../fixtures/auth.js';

// Spec 102 / ADR-138 Amendment 7 - Operators, ImageStreams and BuildConfigs.
// The mock cluster's `platform-objects` scenario serves an OLM Subscription with
// its installed ClusterServiceVersion, an ImageStream whose recorded digest the
// `web` pods run, a BuildConfig that builds into it (canary secrets in every
// secret-bearing field) and a `web` Deployment owned by the ClusterServiceVersion.

const BASE = 'https://app.componode-pw.test';
const CTL = 'http://mock-control:9090';
const ENDPOINT = 'https://mock-openshift:6443';
const TOKEN = 'sha256~pw-mock-openshift-token';
const CANARY = 'PW-PLATFORM-CANARY-SECRET';
const SLUGS = {
  operator: 'pw-shop-operator-pw-operator',
  imageStream: 'pw-shop-imagestream-web',
  buildConfig: 'pw-shop-buildconfig-web-build',
  workload: 'pw-shop-deployment-web',
};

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

async function components(api: ApiCall): Promise<any[]> {
  const res = await api('GET', '/api/v1/components?provider=OPENSHIFT&pageSize=100');
  expect(res.status).toBe(200);
  return res.body.data ?? res.body.items ?? res.body.components ?? [];
}

const bySlug = (list: any[], slug: string) => list.find((c) => c.slug === slug);

test.describe.serial('openshift Operators, ImageStreams and BuildConfigs (spec 102)', () => {
  const runTag = Date.now().toString(36);
  let api: ApiCall;
  let configId = '';
  let scope: Record<string, unknown> = {};

  test.beforeAll(async ({ request }) => {
    api = await apiLogin(request, BASE, 'ADMIN');
    const cred = await api('POST', '/api/v1/credentials', {
      label: `pw-openshift-platform-${runTag}`,
      secrets: { token: TOKEN, caCert: readFileSync('/pw-private/ca.crt', 'utf8') },
    });
    expect(cred.status, JSON.stringify(cred.body)).toBeLessThan(300);
    const credentialId = (cred.body.credential ?? cred.body).id;
    scope = { endpoint: ENDPOINT };
    const cfg = await api('POST', '/api/v1/importer-configs', {
      importerName: 'openshift',
      label: `pw-openshift-platform-${runTag}`,
      scope,
      credentialIds: [credentialId],
      enabled: true,
    });
    expect(cfg.status, JSON.stringify(cfg.body)).toBeLessThan(300);
    configId = (cfg.body.config ?? cfg.body).id;
    await scenario('platform-objects');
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

  test('option off (default): no Operator, ImageStream or BuildConfig and no OLM/image/build request', async () => {
    const run = await triggerAndWait(api, configId);
    expect(run.status, JSON.stringify(run)).toBe('COMPLETED');
    const list = await components(api);
    for (const slug of [SLUGS.operator, SLUGS.imageStream, SLUGS.buildConfig]) expect(bySlug(list, slug)).toBeUndefined();
    const log = await (await fetch(`${CTL}/requests/mock-openshift`)).json();
    const paths: string[] = log.requests.map((r: any) => r.path);
    expect(paths.some((p) => /operators\.coreos\.com|imagestreams|buildconfigs/.test(p))).toBe(false);
  });

  test('option on: the three kinds are imported, linked through details, and no secret reaches the catalog', async () => {
    const patch = await api('PATCH', `/api/v1/importer-configs/${configId}`, {
      scope: { ...scope, importPlatformObjects: true },
    });
    expect(patch.status, JSON.stringify(patch.body)).toBeLessThan(300);
    const run = await triggerAndWait(api, configId);
    expect(run.status, JSON.stringify(run)).toBe('COMPLETED');

    const list = await components(api);
    const operator = bySlug(list, SLUGS.operator);
    const stream = bySlug(list, SLUGS.imageStream);
    const build = bySlug(list, SLUGS.buildConfig);
    const workload = bySlug(list, SLUGS.workload);
    expect(operator?.category).toBe('CONTAINER_ORCHESTRATION');
    expect(stream?.category).toBe('PACKAGE_REGISTRY');
    expect(build?.category).toBe('JOB');
    expect(workload).toBeTruthy();

    const detail = async (id: string) => (await api('GET', `/api/v1/components/${id}`)).body.component;
    const web = await detail(workload.id);
    expect(web.details.managedBy).toContain('pw-operator');
    expect(web.details.imageStreams).toEqual(['pw-shop/web']);
    const bc = await detail(build.id);
    expect(bc.details).toMatchObject({ strategy: 'Docker', outputImageStream: 'pw-shop/web', gitSource: 'https://git.example.com/pw/web.git', lastVersion: 4 });
    const op = await detail(operator.id);
    expect(op.details).toMatchObject({ package: 'pw-operator', installedVersion: '1.0.0', phase: 'Succeeded' });

    for (const c of [operator, stream, build, workload]) {
      expect(JSON.stringify(await detail(c.id))).not.toContain(CANARY);
    }
    // Without importDeclaredEdges no catalog edge is written.
    const rel = await api('GET', `/api/v1/components/${workload.id}/relationships`);
    expect(JSON.stringify(rel.body.relationships?.dependsOn ?? [])).not.toContain(SLUGS.imageStream);
  });

  test('with importDeclaredEdges the workload depends on its Operator and ImageStream', async () => {
    const patch = await api('PATCH', `/api/v1/importer-configs/${configId}`, {
      scope: { ...scope, importPlatformObjects: true, importDeclaredEdges: true },
    });
    expect(patch.status, JSON.stringify(patch.body)).toBeLessThan(300);
    expect((await triggerAndWait(api, configId)).status).toBe('COMPLETED');
    const list = await components(api);
    const workload = bySlug(list, SLUGS.workload);
    const rel = await api('GET', `/api/v1/components/${workload.id}/relationships`);
    expect(rel.status).toBe(200);
    const text = JSON.stringify(rel.body.relationships?.dependsOn ?? []);
    expect(text).toContain(SLUGS.imageStream);
    expect(text).toContain(SLUGS.operator);
  });

  test('a cluster that does not serve the groups imports as empty without failing the run', async () => {
    await scenario('baseline');
    const run = await triggerAndWait(api, configId);
    expect(run.status, JSON.stringify(run)).toBe('COMPLETED');
    const cluster = (await components(api)).find((c) => c.resourceType === 'Cluster');
    const detail = (await api('GET', `/api/v1/components/${cluster.id}`)).body.component;
    expect(detail.details?.capabilities?.platformObjects?.status).toBe('UNAVAILABLE');
    await scenario('platform-objects');
  });
});
