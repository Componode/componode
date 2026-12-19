import { test, expect } from '@playwright/test';
import { apiLogin, loginPage } from '../fixtures/auth.js';

// Spec 107 / ADR-139 — canonical /hub-targets API for every kind, the
// permanent /docker-targets and /openshift-targets aliases, and the generic
// admin pages (kind chooser, detail, legacy path redirects).

const BASE = 'https://app.componode-pw.test';

test.describe.serial('generic hub targets (spec 107)', () => {
  const tag = Date.now().toString(36);
  const dockerId = `pw-g-dk-${tag}`;
  const osId = `pw-g-os-${tag}`;
  let api: any;
  let docker: any;
  let os: any;

  test.beforeAll(async ({ request }) => {
    api = await apiLogin(request, BASE, 'ADMIN');
  });

  test('registered kinds expose capabilities and a profile schema', async () => {
    const res = await api('GET', '/api/v1/hub-targets/kinds');
    expect(res.status).toBe(200);
    const byKind = Object.fromEntries((res.body.kinds as any[]).map((k) => [k.kind, k]));
    expect(byKind.DOCKER.capabilities.probe).toBe(true);
    expect(byKind.OPENSHIFT.testRequiresConfig).toBe(true);
    expect(byKind.OPENSHIFT.profileSchema.properties.endpoint).toBeTruthy();
  });

  test('creates each kind through the canonical API', async () => {
    const d = await api('POST', '/api/v1/hub-targets', {
      kind: 'DOCKER', targetId: dockerId, label: `PW generic docker ${tag}`, profile: { transport: 'socket', path: '/var/run/docker.sock' },
    });
    expect(d.status, JSON.stringify(d.body)).toBe(201);
    docker = d.body.target;
    const o = await api('POST', '/api/v1/hub-targets', {
      kind: 'OPENSHIFT', targetId: osId, label: `PW generic ocp ${tag}`, profile: { endpoint: 'https://api.generic.example:6443' },
    });
    expect(o.status, JSON.stringify(o.body)).toBe(201);
    os = o.body.target;
    expect(docker.kind).toBe('DOCKER');
    expect(os.kind).toBe('OPENSHIFT');
    const dup = await api('POST', '/api/v1/hub-targets', { kind: 'OPENSHIFT', targetId: dockerId, label: 'dup', profile: { endpoint: 'https://x.example:6443' } });
    expect(dup.status).toBe(409);
    const unknown = await api('POST', '/api/v1/hub-targets', { kind: 'NOMAD', targetId: `n-${tag}`, label: 'n', profile: {} });
    expect(unknown.status).toBe(400);
  });

  test('aliases and the canonical API see the same targets and keep kinds apart', async () => {
    expect((await api('GET', `/api/v1/docker-targets/${docker.id}`)).status).toBe(200);
    expect((await api('GET', `/api/v1/openshift-targets/${os.id}`)).status).toBe(200);
    expect((await api('GET', `/api/v1/docker-targets/${os.id}`)).status).toBe(404);
    expect((await api('GET', `/api/v1/openshift-targets/${docker.id}`)).status).toBe(404);
    const all = await api('GET', `/api/v1/hub-targets?search=${tag}`);
    expect((all.body.data as any[]).map((t) => t.targetId).sort()).toEqual([dockerId, osId].sort());
    const only = await api('GET', `/api/v1/hub-targets?kind=OPENSHIFT&search=${tag}`);
    expect((only.body.data as any[]).map((t) => t.targetId)).toEqual([osId]);
    // Docker detail via alias has no usage; the canonical and OpenShift alias details do.
    expect((await api('GET', `/api/v1/docker-targets/${docker.id}`)).body.usage).toBeUndefined();
    expect((await api('GET', `/api/v1/hub-targets/${docker.id}`)).body.usage).toEqual({ configCount: 0 });
    expect((await api('GET', `/api/v1/openshift-targets/${os.id}`)).body.usage).toEqual({ configCount: 0 });
  });

  test('lifecycle through the canonical API: edit, disable, enable, probe gating', async () => {
    const edit = await api('PATCH', `/api/v1/hub-targets/${os.id}`, { label: `PW renamed ${tag}` });
    expect(edit.body.target.label).toBe(`PW renamed ${tag}`);
    expect((await api('POST', `/api/v1/hub-targets/${os.id}/disable`)).body.target.enabled).toBe(false);
    expect((await api('POST', `/api/v1/hub-targets/${os.id}/enable`)).body.target.enabled).toBe(true);
    const probeOs = await api('POST', '/api/v1/hub-targets/probe', { kind: 'OPENSHIFT', profile: { endpoint: 'https://x.example:6443' } });
    expect(probeOs.status).toBe(400);
    const badDocker = await api('POST', '/api/v1/hub-targets/probe', { kind: 'DOCKER', profile: { transport: 'bogus' } });
    expect(badDocker.status).toBe(400);
  });

  test('audit rows keep their per-kind entity types', async () => {
    const feed = await api('GET', '/api/v1/audit/activity?pageSize=100');
    const rows = feed.body.data as any[];
    expect(rows.some((r) => r.entityType === 'docker_target' && r.entityId === docker.id)).toBe(true);
    expect(rows.some((r) => r.entityType === 'openshift_target' && r.entityId === os.id)).toBe(true);
  });

  test('admin UI: generic list, kind chooser create, detail and legacy redirects', async ({ page }) => {
    await loginPage(page, 'ADMIN');
    await page.goto('/targets');
    await expect(page.getByRole('heading', { name: 'Targets' })).toBeVisible();
    await page.getByPlaceholder('Search label or target ID').fill(tag);
    await expect(page.getByRole('link', { name: `PW generic docker ${tag}` })).toBeVisible();
    await page.getByRole('link', { name: `PW renamed ${tag}` }).click();
    await expect(page.getByText(/Used by/)).toBeVisible();
    await expect(page.getByText('OpenShift').first()).toBeVisible();

    await page.goto('/targets/new?kind=OPENSHIFT');
    await expect(page.getByLabel(/Cluster API address/)).toBeVisible();
    await page.goto('/targets/new?kind=DOCKER');
    await expect(page.getByLabel(/Socket or pipe path/)).toBeVisible();

    for (const [from, to] of [
      ['/docker-targets', /\/targets\?kind=DOCKER/],
      ['/openshift-targets', /\/targets\?kind=OPENSHIFT/],
      ['/docker-targets/new', /\/targets\/new\?kind=DOCKER/],
      [`/docker-targets/${docker.id}`, new RegExp(`/targets/${docker.id}`)],
      [`/openshift-targets/${os.id}`, new RegExp(`/targets/${os.id}`)],
    ] as const) {
      await page.goto(from);
      await expect(page).toHaveURL(to);
    }
  });

  test('editors and viewers cannot use the canonical management API', async ({ request }) => {
    for (const role of ['EDITOR', 'VIEWER'] as const) {
      const a = await apiLogin(request, BASE, role);
      expect((await a('GET', '/api/v1/hub-targets/kinds')).status).toBe(403);
      expect((await a('POST', '/api/v1/hub-targets', { kind: 'DOCKER', targetId: 'x', label: 'x', profile: {} })).status).toBe(403);
      expect((await a('DELETE', `/api/v1/hub-targets/${docker.id}`)).status).toBe(403);
    }
  });

  test('cleanup: deletes both targets', async () => {
    expect((await api('DELETE', `/api/v1/hub-targets/${docker.id}`)).status).toBe(204);
    expect((await api('DELETE', `/api/v1/openshift-targets/${os.id}`)).status).toBe(204);
    expect((await api('GET', `/api/v1/hub-targets/${os.id}`)).status).toBe(404);
  });
});
