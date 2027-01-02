import { randomUUID } from 'node:crypto';
import { test, expect, type Page, type Request, type Response } from '@playwright/test';
import { apiLogin, loginPage, type ApiCall, type Role } from '../fixtures/auth.js';

// Spec 119: dashboard evidence, attention worklist, Source freshness and
// bounded loading. Every comparison reads both sides from the running stack,
// so data left by other specs does not change the outcome.

const BASE = 'https://app.componode-pw.test';
const CTL = 'http://mock-control:9090';

const run = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const failedLabel = `pw-att-failed-${run}`;
const importedLabel = `pw-att-imported-${run}`;
const credentialLabel = `pw-att-cred-${run}`;

let admin: ApiCall;
let credentialId = '';
let failedConfig = '';
let importedConfig = '';

const createConfig = async (body: Record<string, unknown>): Promise<string> => {
  const res = await admin('POST', '/api/v1/importer-configs', body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.config.id as string;
};

/** Triggers a run and returns its terminal status. */
async function runImport(configId: string): Promise<string> {
  const trigger = await admin('POST', `/api/v1/importer-configs/${configId}/trigger`, {});
  expect(trigger.status, JSON.stringify(trigger.body)).toBe(202);
  let status = '';
  await expect
    .poll(
      async () => {
        const res = await admin('GET', `/api/v1/importer-configs/${configId}/runs/${trigger.body.runId}`);
        status = res.body.run.status;
        return status;
      },
      { timeout: 90_000, intervals: [1500] },
    )
    .not.toMatch(/PENDING|RUNNING/);
  return status;
}

test.beforeAll(async ({ request }) => {
  test.setTimeout(150_000);
  admin = await apiLogin(request, BASE, 'ADMIN');

  // Long expired: an ADMIN-only attention item.
  const credential = await admin('POST', '/api/v1/credentials', {
    label: credentialLabel,
    secrets: { token: 'pw-not-a-real-token' },
    expiresAt: '2000-01-01T00:00:00.000Z',
  });
  expect(credential.status).toBe(201);
  credentialId = credential.body.credential.id;

  // A fake token fails on its own: a FAILED_RUN item, never imported.
  failedConfig = await createConfig({
    importerName: 'github',
    label: failedLabel,
    scope: { org: 'pw-org' },
    credentialIds: [credentialId],
  });
  expect(await runImport(failedConfig)).toBe('FAILED');

  // A completed run without a schedule: an unscheduled Source.
  const scenario = await fetch(`${CTL}/scenario/mock-url-importers`, {
    method: 'POST',
    body: JSON.stringify({ name: 'baseline' }),
  });
  expect(scenario.status).toBe(200);
  importedConfig = await createConfig({
    importerName: 'web-url',
    label: importedLabel,
    scope: {
      sourceKey: randomUUID(),
      components: [
        {
          componentKey: randomUUID(),
          name: `pw-att-endpoint-${run}`,
          instances: [
            {
              instanceKey: randomUUID(),
              environment: 'PRODUCTION',
              url: 'https://tls-fixture.mock.test:9443/',
              trackTlsCertificate: false,
              check: { checkKey: randomUUID(), name: 'Availability', method: 'GET', enabled: false, authMode: 'NONE' },
            },
          ],
        },
      ],
    },
  });
  expect(await runImport(importedConfig)).toBe('COMPLETED');

  // A retired product, which no total may include.
  const slug = `pw-att-retired-${run}`;
  const product = await admin('POST', '/api/v1/products', { name: slug, slug, type: 'PLATFORM' });
  expect(product.status).toBe(201);
  expect((await admin('PATCH', `/api/v1/products/${product.body.product.id}`, { lifecycle: 'RETIRED' })).status).toBe(200);
  const library = await admin('POST', '/api/v1/components', {
    name: `pw-att-library-${run}`,
    slug: `pw-att-library-${run}`,
    category: 'LIBRARY',
    provider: 'NPM',
    resourceType: 'npm:package',
  });
  expect(library.status, JSON.stringify(library.body)).toBe(201);
});

test.afterAll(async () => {
  await admin('DELETE', `/api/v1/importer-configs/${importedConfig}`);
  await admin('DELETE', `/api/v1/importer-configs/${failedConfig}`);
  await admin('DELETE', `/api/v1/credentials/${credentialId}`);
});

const totals = (page: Page) => page.getByRole('region', { name: 'Catalog totals' });

const statCard = (page: Page, label: string) =>
  totals(page)
    .locator('[data-slot="card"]')
    .filter({ has: page.getByText(label, { exact: true }) });

const digits = (text: string) => Number(text.replace(/\D/g, ''));

/** The list toolbar's total: "N results", or "shown of N" when paged. */
async function expectListTotal(page: Page, expected: number): Promise<void> {
  const n = new Intl.NumberFormat('en').format(expected);
  // A paragraph: dashboard ratios ("1 of 2") are spans.
  const total = page.getByRole('main').locator('p').filter({ hasText: new RegExp(`^(${n} results|[\\d,]+ of ${n})$`) });
  await expect(total).toBeVisible({ timeout: 20_000 });
}

async function openDashboard(page: Page): Promise<void> {
  await page.goto('/');
  await expect(totals(page)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Catalog completeness')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('link', { name: /^View all / })).toBeVisible({ timeout: 20_000 });
}

for (const role of ['ADMIN', 'EDITOR', 'VIEWER'] as Role[]) {
  const isAdmin = role === 'ADMIN';

  test(`${role}: dashboard leads with attention and the worklist holds every item`, async ({ page, request }) => {
    const api = await apiLogin(request, BASE, role);
    const attention = await api('GET', '/api/v1/dashboard/attention?pageSize=10');
    expect(attention.status).toBe(200);
    const adminOnly = await api('GET', '/api/v1/dashboard/attention?kind=CREDENTIAL_EXPIRING,OFFLINE_AGENT&pageSize=100');
    if (!isAdmin) expect(adminOnly.body.pagination.total).toBe(0);

    await loginPage(page, role);
    await openDashboard(page);

    // Same order for every role.
    const top = async (text: string) => (await page.getByText(text, { exact: true }).first().boundingBox())!.y;
    expect(await top('Needs attention')).toBeLessThan(await top('Catalog completeness'));
    expect(await top('Catalog completeness')).toBeLessThan((await totals(page).boundingBox())!.y);

    const viewAll = page.getByRole('link', { name: /^View all [\d,]+$/ });
    const total = digits(await viewAll.innerText());
    expect(total).toBe(attention.body.pagination.total);
    await viewAll.click();
    await expect(page).toHaveURL(/\/attention$/);
    await expectListTotal(page, total);

    await page.goto(`/attention?q=${failedLabel}`);
    await expect(page.getByRole('link', { name: `github / ${failedLabel}` })).toBeVisible({ timeout: 20_000 });
    await expectListTotal(page, 1);

    await page.goto(`/attention?q=${credentialLabel}`);
    if (isAdmin) {
      await expect(page.getByRole('link', { name: new RegExp(`${credentialLabel}$`) })).toBeVisible({ timeout: 20_000 });
    } else {
      await expect(page.getByText('No items match')).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText(credentialLabel)).toHaveCount(0);
    }
  });
}

test('every dashboard count equals the total of the list it opens', async ({ page }) => {
  await loginPage(page, 'ADMIN');

  for (const [label, url] of [
    ['Products', /\/products$/],
    ['Components', /\/components\?lifecycle=ACTIVE$/],
    ['Active importers', /\/importers\?enabled=true$/],
  ] as const) {
    await openDashboard(page);
    const card = statCard(page, label);
    const value = digits(await card.locator('[data-slot="card-title"]').innerText());
    await card.getByRole('link', { name: label, exact: true }).click();
    await expect(page).toHaveURL(url);
    await expectListTotal(page, value);
  }

  await openDashboard(page);
  const libraries = page.getByRole('link', { name: /^[\d,]+ libraries$/ });
  const libraryCount = digits(await libraries.innerText());
  expect(libraryCount).toBeGreaterThan(0);
  await libraries.click();
  await expect(page).toHaveURL(/category=LIBRARY/);
  await expectListTotal(page, libraryCount);

  // There is no instance list, so instance figures are not links.
  await openDashboard(page);
  await expect(statCard(page, 'Instances')).toContainText('gone, not counted');
  await expect(statCard(page, 'Instances').getByRole('link')).toHaveCount(0);

  const issues = page.getByRole('link', { name: /^[\d,]+ need attention$/ });
  const issueCount = digits(await issues.innerText());
  await issues.click();
  await expect(page).toHaveURL(/\/attention\?kind=/);
  await expectListTotal(page, issueCount);
});

test('freshness counts open the filtered lists and rows show their state', async ({ page }) => {
  const sources = await admin('GET', '/api/v1/importer-sources?freshness=UNSCHEDULED&pageSize=100');
  expect(sources.status).toBe(200);
  expect(sources.body.data.length).toBeGreaterThan(0);

  await loginPage(page, 'ADMIN');
  for (const [name, url] of [
    [/^Unscheduled/, /\/sources\?freshness=UNSCHEDULED/],
    [/^Importers never imported/, /\/importers\?freshness=NEVER_IMPORTED/],
  ] as const) {
    await openDashboard(page);
    const link = page.getByRole('link', { name });
    const value = digits(await link.innerText());
    expect(value).toBeGreaterThan(0);
    await link.click();
    await expect(page).toHaveURL(url);
    await expectListTotal(page, value);
  }

  const card = (label: string) =>
    page.getByRole('listitem').filter({ has: page.getByRole('link', { name: label, exact: true }) });
  await page.goto(`/importers?freshness=NEVER_IMPORTED&q=${run}`);
  await expect(card(failedLabel)).toContainText('Never imported', { timeout: 20_000 });
  await expect(card(importedLabel)).toHaveCount(0);
  await page.goto(`/importers?freshness=UNSCHEDULED&q=${run}`);
  await expect(card(importedLabel)).toContainText('Unscheduled', { timeout: 20_000 });
  await expect(card(failedLabel)).toHaveCount(0);
});

for (const [panel, status, code] of [
  ['attention', 500, 'INTERNAL_ERROR'],
  ['attention', 403, 'AUTH_FORBIDDEN'],
  ['gaps', 500, 'INTERNAL_ERROR'],
  ['summary', 500, 'INTERNAL_ERROR'],
] as const) {
  test(`a ${status} on the ${panel} read leaves the other dashboard panels`, async ({ page }) => {
    await loginPage(page, 'ADMIN');
    await page.route(new RegExp(`/api/v1/dashboard/${panel}(\\?|$)`), (route) =>
      route.fulfill({ status, json: { code, message: 'boom' } }),
    );
    await page.goto('/');

    const title = { attention: 'Needs attention', gaps: 'Catalog gaps', summary: 'Inventory' }[panel];
    const failure =
      status === 403
        ? page.getByText("You don't have access to this page")
        : page.getByText(`${title} could not be loaded.`);
    await expect(failure).toBeVisible({ timeout: 30_000 });

    if (panel !== 'attention') await expect(page.getByRole('link', { name: /^View all [\d,]+$/ })).toBeVisible();
    if (panel !== 'gaps') await expect(page.getByText('Catalog completeness')).toBeVisible();
    if (panel !== 'summary') await expect(totals(page)).toBeVisible();
    // An unknown attention result never reads as healthy.
    if (panel === 'attention') {
      await expect(page.getByText('All healthy')).toHaveCount(0);
      await expect(page.getByText('Nothing needs attention')).toHaveCount(0);
    }
  });
}

/** API reads a page sends from `goto` until the network is quiet. */
async function readsOf(page: Page, path: string, ready: () => Promise<void>) {
  const reads: URL[] = [];
  const responses: Response[] = [];
  const onRequest = (r: Request) => {
    const url = new URL(r.url());
    if (url.pathname.startsWith('/api/v1/')) reads.push(url);
  };
  const onResponse = (r: Response) => {
    if (new URL(r.url()).pathname.startsWith('/api/v1/')) responses.push(r);
  };
  page.on('request', onRequest);
  page.on('response', onResponse);
  await page.goto(path);
  await ready();
  await page.waitForLoadState('networkidle');
  page.off('request', onRequest);
  page.off('response', onResponse);
  return { reads, responses };
}

const paths = (reads: URL[]) => reads.map((u) => u.pathname.replace('/api/v1', '')).sort();

test('the dashboard sends one bounded read per panel and badge', async ({ page }) => {
  await loginPage(page, 'ADMIN');
  const { reads, responses } = await readsOf(page, '/', async () => {
    await expect(totals(page)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Catalog completeness')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Recent activity')).toBeVisible({ timeout: 20_000 });
  });

  // FR-018 baseline, printed for the spec's quickstart.
  const sizes: string[] = [];
  for (const res of responses) {
    const url = new URL(res.url());
    sizes.push(`${url.pathname}${url.search} ${(await res.body()).length}`);
  }
  console.log(`[spec119] dashboard reads: ${reads.length}\n${sizes.sort().join('\n')}`);

  expect(paths(reads)).toEqual([
    '/agents',
    '/audit/activity',
    '/auth/session',
    '/dashboard/attention',
    '/dashboard/gaps',
    '/dashboard/summary',
    '/suggestions',
  ]);
  const query = (name: string) => reads.find((u) => u.pathname === `/api/v1/${name}`)!.searchParams;
  expect(query('agents').get('pageSize')).toBe('1');
  expect(query('suggestions').get('pageSize')).toBe('1');
  expect(query('dashboard/attention').get('pageSize')).toBe('10');
});

test('the importer list reads one page and no dashboard or credential list', async ({ page }) => {
  await loginPage(page, 'ADMIN');
  const { reads } = await readsOf(page, '/importers', async () => {
    await expect(page.getByRole('link', { name: importedLabel, exact: true })).toBeVisible({ timeout: 20_000 });
  });
  const sent = paths(reads);
  expect(sent.filter((p) => p === '/importer-configs')).toHaveLength(1);
  expect(sent.filter((p) => /^\/(dashboard|credentials|importer-configs\/)/.test(p))).toEqual([]);
});

test('product detail reads for the open tab only', async ({ page }) => {
  const slug = `pw-att-product-${run}`;
  expect((await admin('POST', '/api/v1/products', { name: slug, slug, type: 'PLATFORM' })).status).toBe(201);
  await loginPage(page, 'ADMIN');
  const { reads } = await readsOf(page, `/products/${slug}`, async () => {
    await expect(page.getByRole('heading', { name: slug })).toBeVisible({ timeout: 20_000 });
  });
  expect(paths(reads).filter((p) => p.startsWith('/products/'))).toEqual([`/products/${slug}`]);
  expect(paths(reads).filter((p) => /^\/(components|audit|dashboard)/.test(p))).toEqual([]);
  expect(reads.filter((u) => u.searchParams.has('productId'))).toEqual([]);

  const suggestions = page.waitForRequest((r) => r.url().includes('/api/v1/suggestions?') && r.url().includes('productId='));
  await page.getByRole('tab', { name: 'Dependencies' }).click();
  await suggestions;
});
