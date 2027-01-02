import { test, expect, type Page } from '@playwright/test';
import { apiLogin, loginPage, type ApiCall, type Role } from '../fixtures/auth.js';

const BASE = 'https://app.componode-pw.test';
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Paths of every API read the page sends from now on. */
function recordReads(page: Page): string[] {
  const paths: string[] = [];
  page.on('request', (r) => paths.push(new URL(r.url()).pathname));
  return paths;
}

/** Spec 118: admin-only names, admin reads and unpermitted actions on importer screens. */
test.describe('Importer role gaps (spec 118)', () => {
  const run = uid();
  const agentName = `pw-gap-agent-${run}`;
  const credentialLabel = `pw-gap-cred-${run}`;
  const failedLabel = `pw-gap-failed-${run}`;
  const pendingLabel = `pw-gap-pending-${run}`;
  let admin: ApiCall;
  let agentId = '';
  let credentialId = '';
  let failedConfig = '';
  let failedRun = '';
  let pendingConfig = '';
  let pendingRun = '';

  const createConfig = async (body: Record<string, unknown>): Promise<string> => {
    const res = await admin('POST', '/api/v1/importer-configs', body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.config.id as string;
  };

  const trigger = async (configId: string): Promise<string> => {
    const res = await admin('POST', `/api/v1/importer-configs/${configId}/trigger`, {});
    expect(res.status, JSON.stringify(res.body)).toBe(202);
    return res.body.runId as string;
  };

  test.beforeAll(async ({ request }) => {
    admin = await apiLogin(request, BASE, 'ADMIN');
    const agent = await admin('POST', '/api/v1/agents', { name: agentName });
    expect(agent.status, JSON.stringify(agent.body)).toBe(201);
    agentId = agent.body.agent.id;
    const credential = await admin('POST', '/api/v1/credentials', {
      label: credentialLabel,
      secrets: { token: 'pw-not-a-real-token' },
    });
    expect(credential.status).toBe(201);
    credentialId = credential.body.credential.id;

    // A fake token fails on its own.
    failedConfig = await createConfig({
      importerName: 'github',
      label: failedLabel,
      scope: { org: 'pw-org' },
      credentialIds: [credentialId],
    });
    failedRun = await trigger(failedConfig);
    await expect
      .poll(
        async () =>
          (await admin('GET', `/api/v1/importer-configs/${failedConfig}/runs/${failedRun}`)).body.run.status,
        { timeout: 45_000, intervals: [1500] },
      )
      .not.toMatch(/PENDING|RUNNING/);

    // Bound to an agent that never connects: the run stays cancellable.
    const configs = await admin('GET', '/api/v1/importer-configs?importerName=web-url&pageSize=100');
    const webUrl = configs.body.data.find((c: any) => c.importerName === 'web-url');
    pendingConfig = await createConfig({
      importerName: 'web-url',
      label: pendingLabel,
      scope: webUrl.scope,
      agentId,
    });
    pendingRun = await trigger(pendingConfig);
  });

  test.afterAll(async () => {
    await admin('POST', `/api/v1/importer-configs/${pendingConfig}/runs/${pendingRun}/cancel`, {});
    await admin('DELETE', `/api/v1/importer-configs/${pendingConfig}`);
    await admin('DELETE', `/api/v1/importer-configs/${failedConfig}`);
    await admin('DELETE', `/api/v1/credentials/${credentialId}`);
    await admin('DELETE', `/api/v1/agents/${agentId}`);
  });

  for (const role of ['ADMIN', 'EDITOR', 'VIEWER'] as Role[]) {
    const isAdmin = role === 'ADMIN';
    const canRun = role !== 'VIEWER';

    test(`${role}: importer screens send and offer only what the role permits`, async ({ page, request }) => {
      const api = await apiLogin(request, BASE, role);
      for (const path of [
        `/api/v1/importer-configs/${failedConfig}/runs/${failedRun}`,
        `/api/v1/importer-configs/${pendingConfig}/runs/${pendingRun}`,
        `/api/v1/importer-configs/${pendingConfig}`,
      ]) {
        const res = await api('GET', path);
        expect(res.status).toBe(200);
        const body = JSON.stringify(res.body);
        if (!isAdmin) {
          expect(body).not.toContain(credentialLabel);
          expect(body).not.toContain(agentName);
        }
      }

      await loginPage(page, role);
      const reads = recordReads(page);
      const count = (n: boolean) => (n ? 1 : 0);

      // List
      // The pending run reaches the cards through the summary read, after the list.
      const summary = page.waitForResponse((r) => r.url().includes('/api/v1/dashboard/summary'));
      await page.goto('/importers?sort=createdAt&order=desc');
      await summary;
      await page.waitForLoadState('networkidle');
      const card = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: failedLabel }) });
      await expect(card).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole('link', { name: 'Add importer' })).toHaveCount(count(isAdmin));
      await expect(page.getByRole('link', { name: 'Guided Docker setup' })).toHaveCount(count(isAdmin));
      await expect(card.getByRole('switch')).toHaveCount(count(isAdmin));
      await expect(card.getByRole('button', { name: 'Run now' })).toHaveCount(count(canRun));

      // Command menu
      await page.keyboard.press('Control+k');
      await expect(page.getByRole('option', { name: 'Light theme' })).toBeVisible();
      await expect(page.getByRole('option', { name: 'Add importer' })).toHaveCount(count(isAdmin));
      await page.keyboard.press('Escape');

      // Detail
      await page.goto(`/importers/${failedConfig}`);
      await expect(page.getByRole('heading', { name: failedLabel })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole('link', { name: 'Configure' })).toHaveCount(count(isAdmin));
      await expect(page.getByRole('button', { name: 'Run now' })).toHaveCount(count(canRun));
      await expect(page.getByText(credentialLabel).first()).toHaveCount(count(isAdmin));

      // Agent-bound detail and active run
      await page.goto(`/importers/${pendingConfig}`);
      await expect(page.getByRole('heading', { name: pendingLabel })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText('Hub (in-process)')).toHaveCount(0);
      await expect(page.getByRole('link', { name: agentName })).toHaveCount(count(isAdmin));
      if (!isAdmin) await expect(page.getByText('Import agent', { exact: true })).toBeVisible();

      await page.goto(`/importers/${pendingConfig}/runs/${pendingRun}`);
      await expect(page.getByText(pendingRun).first()).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole('button', { name: 'Cancel run' })).toHaveCount(count(canRun));
      await expect(page.getByRole('link', { name: agentName })).toHaveCount(count(isAdmin));
      if (!isAdmin) {
        await expect(page.getByText('Import agent', { exact: true })).toBeVisible();
        await expect(page.getByText('Credential', { exact: true })).toHaveCount(0);
      }

      // Admin-only forms
      for (const path of ['/importers/new', `/importers/${failedConfig}/edit`, '/importers/new/docker']) {
        await page.goto(path);
        await page.waitForLoadState('networkidle');
        await expect(page.getByText("You don't have access to this page")).toHaveCount(count(!isAdmin));
      }

      expect(reads.includes('/api/v1/credentials')).toBe(isAdmin);
      expect(reads.includes('/api/v1/users')).toBe(isAdmin);
    });
  }
});
