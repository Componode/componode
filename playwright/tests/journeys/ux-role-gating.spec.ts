import { test, expect, type Page } from '@playwright/test';
import { apiLogin, loginPage, type Role } from '../fixtures/auth.js';

const BASE = 'https://app.componode-pw.test';
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Paths of every API read the page sends from now on. */
function recordReads(page: Page): string[] {
  const paths: string[] = [];
  page.on('request', (r) => paths.push(new URL(r.url()).pathname));
  return paths;
}

/** Spec 116: role-gated reads, product-scoped suggestions, effective-environment health. */
test.describe('UX role gating (spec 116)', () => {
  for (const role of ['ADMIN', 'EDITOR', 'VIEWER'] as Role[]) {
    test(`${role}: Importers and dashboard send only permitted reads`, async ({ page, request }) => {
      const run = uid();
      const admin = await apiLogin(request, BASE, 'ADMIN');
      const credential = await admin('POST', '/api/v1/credentials', {
        label: `pw-expiring-${run}`,
        secrets: { token: 'pw-not-a-real-token' },
        // Long expired, so it sorts first among credential items.
        expiresAt: '2000-01-01T00:00:00.000Z',
      });
      expect(credential.status).toBe(201);
      const config = await admin('POST', '/api/v1/importer-configs', {
        importerName: 'github',
        label: `pw-gate-${run}`,
        scope: { org: 'pw-org' },
        credentialIds: [credential.body.credential.id],
      });
      expect(config.status, JSON.stringify(config.body)).toBe(201);

      const api = await apiLogin(request, BASE, role);
      const summary = await api('GET', '/api/v1/dashboard/summary');
      expect(summary.status).toBe(200);
      const leaked = JSON.stringify(summary.body.attention);
      if (role === 'ADMIN') {
        // The queue is capped; higher-ranked items may fill it in a full run.
        if (summary.body.attention.length < 20) expect(leaked).toContain('CREDENTIAL_EXPIRING');
      } else {
        expect(leaked).not.toContain('CREDENTIAL_EXPIRING');
        expect(leaked).not.toContain('OFFLINE_AGENT');
        expect(leaked).not.toContain(`pw-expiring-${run}`);
      }

      await loginPage(page, role);
      const reads = recordReads(page);
      await page.goto('/importers?sort=createdAt&order=desc');
      await expect(page.getByRole('link', { name: `pw-gate-${run}` })).toBeVisible({ timeout: 15_000 });
      expect(reads.includes('/api/v1/credentials')).toBe(role === 'ADMIN');

      reads.length = 0;
      await page.goto('/');
      await expect(page.getByText('Needs attention').first()).toBeVisible({ timeout: 15_000 });
      await page.waitForLoadState('networkidle');
      expect(reads.includes('/api/v1/audit/activity')).toBe(role === 'ADMIN');
      await expect(page.getByText('Recent activity')).toHaveCount(role === 'ADMIN' ? 1 : 0);

      expect((await admin('DELETE', `/api/v1/importer-configs/${config.body.config.id}`)).status).toBeLessThan(300);
      await admin('DELETE', `/api/v1/credentials/${credential.body.credential.id}`);
    });
  }

  test('a failed activity read is shown as an error, not as no activity', async ({ page }) => {
    await loginPage(page, 'ADMIN');
    await page.route('**/api/v1/audit/activity*', (route) =>
      route.fulfill({ status: 500, json: { code: 'INTERNAL_ERROR', message: 'boom' } }),
    );
    await page.goto('/');
    await expect(page.getByText('Activity could not be loaded.')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('No activity yet.')).toHaveCount(0);
  });

  test('product page lists its own suggestions; health follows the override', async ({ page, request }) => {
    const run = uid();
    // A single unique token: name matching pairs on any shared one.
    const slug = `gate116${run}`;
    const api = await apiLogin(request, BASE, 'EDITOR');

    const product = await api('POST', '/api/v1/products', { name: slug, slug, type: 'PLATFORM' });
    expect(product.status).toBe(201);
    const productId = product.body.product.id;

    const component = async (name: string) => {
      const res = await api('POST', '/api/v1/components', {
        name, slug: name, category: 'WEB_ENDPOINT', provider: 'WEB_URL', resourceType: 'web:endpoint',
      });
      expect(res.status).toBe(201);
      return (res.body.component?.id ?? res.body.id) as string;
    };

    // Same name as the product → a NAME_MATCH suggestion.
    await component(slug);
    expect((await api('POST', '/api/v1/suggestions/rescan')).status).toBe(200);
    const scoped = await api('GET', `/api/v1/suggestions?productId=${productId}`);
    expect(scoped.status).toBe(200);
    expect(scoped.body.pagination.total).toBe(1);
    expect((await api('GET', '/api/v1/suggestions?productId=nope')).status).toBe(400);

    // A dependency whose instance is reported DEV but overridden to PRODUCTION.
    const depId = await component(`dep116${run}`);
    const inst = await api('POST', `/api/v1/components/${depId}/instances`, { environment: 'DEV' });
    expect(inst.status).toBe(201);
    const instanceId = inst.body.instance?.id ?? inst.body.id;
    expect((await api('POST', `/api/v1/products/${productId}/depends-on`, { componentId: depId })).status).toBeLessThan(300);
    expect(
      (await api('PATCH', `/api/v1/component-instances/${instanceId}`, { environment: 'PRODUCTION' })).status,
    ).toBe(200);
    const detail = await api('GET', `/api/v1/products/${slug}`);
    expect(Object.keys(detail.body.health.perEnv)).toEqual(['PRODUCTION']);

    await loginPage(page, 'EDITOR');
    const scopedRequest = page.waitForRequest((r) => r.url().includes(`productId=${productId}`));
    await page.goto(`/products/${slug}?tab=dependencies`);
    await scopedRequest;
    await expect(page.getByRole('button', { name: 'Accept' })).toHaveCount(1);
  });
});
