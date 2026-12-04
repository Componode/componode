import { test, expect } from '@playwright/test';
import pg from 'pg';
import { uuidv7 } from 'uuidv7';
import { readFileSync } from 'node:fs';
import { loginPage } from '../fixtures/auth.js';

function pgClient() {
  const secrets = Object.fromEntries(
    readFileSync('/pw-private/env', 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => l.split('=', 2) as [string, string]),
  );
  return new pg.Client({
    connectionString: `postgres://postgres:${encodeURIComponent(secrets.PWP_POSTGRES_PASSWORD ?? '')}@postgres:5432/componode_pw`,
  });
}

test.describe('component topology inspection', () => {
  test('inspects forward, reverse, provenance, hidden, gone, pagination, and deep-link states', async ({ page }) => {
    const client = pgClient();
    await client.connect();
    const suffix = uuidv7().slice(0, 8);
    const ids = {
      source: uuidv7(),
      config: uuidv7(),
      target: uuidv7(),
      volume: uuidv7(),
      mountClaim: uuidv7(),
    };
    const targetSlug = `pw-093-net-${suffix}`;
    const volumeSlug = `pw-093-vol-${suffix}`;
    const subjectRows = Array.from({ length: 26 }, (_, i) => ({
      componentId: uuidv7(),
      instanceId: uuidv7(),
      claimId: uuidv7(),
      slug: `pw-093-app-${suffix}-${i}`,
    }));
    const componentIds = [ids.target, ids.volume, ...subjectRows.map((r) => r.componentId)];
    try {
      await client.query(
        `INSERT INTO importer_configs (id, "importerName", label, scope, enabled)
         VALUES ($1,'observed-topology-fixture',$2,$3::jsonb,true)`,
        [ids.config, `pw-093-${suffix}`, JSON.stringify({ importObservedTopology: true })],
      );
      await client.query(
        `INSERT INTO importer_sources (id, "importerName", "externalIdentity", label, status, "boundConfigId")
         VALUES ($1,'observed-topology-fixture',$2,$3,'ACTIVE',$4)`,
        [ids.source, `pw-093-src-${suffix}`, `PW 093 Docker ${suffix}`, ids.config],
      );
      await client.query(
        `INSERT INTO components (id, name, slug, category, provider, "resourceType", lifecycle)
         VALUES ($1,$2,$2,'NETWORK','DOCKER','docker:network','ACTIVE')`,
        [ids.target, targetSlug],
      );
      await client.query(
        `INSERT INTO components (id, name, slug, category, provider, "resourceType", lifecycle)
         VALUES ($1,$2,$2,'STORAGE','DOCKER','docker:volume','ACTIVE')`,
        [ids.volume, volumeSlug],
      );
      for (const row of subjectRows) {
        await client.query(
          `INSERT INTO components (id, name, slug, category, provider, "resourceType", lifecycle)
           VALUES ($1,$2,$2,'CONTAINER','DOCKER','docker:container','ACTIVE')`,
          [row.componentId, row.slug],
        );
        await client.query(
          `INSERT INTO component_instances (id, "componentId", environment, status, "externalId", slug)
           VALUES ($1,$2,'PRODUCTION','RUNNING',$3,$4)`,
          [row.instanceId, row.componentId, `pw-093-inst-${suffix}-${row.slug.slice(-2)}`, `pw-093-inst-${suffix}-${row.slug.slice(-2)}`],
        );
        await client.query(
          `INSERT INTO observed_attached_to_claims
             (id, "subjectInstanceId", "targetComponentId", "sourceId")
           VALUES ($1,$2,$3,$4)`,
          [row.claimId, row.instanceId, ids.target, ids.source],
        );
      }

      const subject = subjectRows[0]!;
      await client.query(
        `INSERT INTO observed_mounts_claims
           (id, "subjectInstanceId", "targetComponentId", "sourceId", destination)
         VALUES ($1,$2,$3,$4,$5)`,
        [ids.mountClaim, subject.instanceId, ids.volume, ids.source, '/var/lib/pw-093'],
      );

      await loginPage(page, 'VIEWER');
      await page.goto(`/components/${subject.slug}?tab=topology`);
      await page.getByRole('tab', { name: 'Overview' }).click();
      const topologyTab = page.getByRole('tab', { name: 'Topology' });
      await topologyTab.focus();
      await page.keyboard.press('Enter');
      await expect(topologyTab).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByText('attached to').first()).toBeVisible();
      await expect(page.getByRole('cell', { name: 'mounts' })).toBeVisible();
      await expect(page.getByText('/var/lib/pw-093')).toBeVisible();
      const targetLink = page.getByRole('link', { name: targetSlug });
      await expect(targetLink).toBeVisible();
      await expect(page.getByRole('link', { name: volumeSlug })).toBeVisible();
      await expect(page.getByRole('radio', { name: 'Instance topology' })).toBeChecked();
      await targetLink.focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(new RegExp(`/components/${targetSlug}$`));
      await page.goBack();
      await expect(page.getByRole('cell', { name: 'mounts' })).toBeVisible();
      const provenanceToggle = page.getByRole('button', { name: /1 provenance entry/i }).first();
      await provenanceToggle.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByText(`PW 093 Docker ${suffix}`)).toBeVisible();
      await expect(page.getByRole('link', { name: 'Source', exact: true })).toHaveAttribute('href', `/sources/${ids.source}`);

      await page.goto(`/components/${targetSlug}?tab=topology`);
      const reverseRadio = page.getByRole('radio', { name: 'Observed workloads' });
      await reverseRadio.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByText('Current provider-reported workload instances observed running on, attached to, or mounting this Component. These facts do not prove causal dependency or impact.')).toBeVisible();
      await expect(page.getByRole('link', { name: subject.slug })).toBeVisible();
      await expect(page.getByText(/of 26/)).toBeVisible();
      const nextPage = page.getByRole('button', { name: 'Go to next page' });
      await nextPage.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByText(/26–26 of 26/)).toBeVisible();

      await client.query(
        `UPDATE importer_configs SET scope = $2::jsonb WHERE id = $1`,
        [ids.config, JSON.stringify({ importObservedTopology: false })],
      );
      await page.reload();
      await page.getByRole('radio', { name: 'Observed workloads' }).click();
      await expect(page.getByText(/26 observed topology claims are hidden/i)).toBeVisible();
      await expect(page.getByRole('link', { name: subject.slug })).toHaveCount(0);

      await client.query(
        `UPDATE importer_configs SET scope = $2::jsonb WHERE id = $1`,
        [ids.config, JSON.stringify({ importObservedTopology: true })],
      );
      await client.query(
        `UPDATE component_instances SET status = 'GONE' WHERE id = ANY($1::uuid[])`,
        [subjectRows.map((r) => r.instanceId)],
      );
      await page.reload();
      await page.getByRole('radio', { name: 'Observed workloads' }).click();
      await expect(page.getByText(/No visible observed topology was reported targeting this component/i)).toBeVisible();
      await page.getByRole('button', { name: /include gone/i }).click();
      await expect(page.getByText('Gone').first()).toBeVisible();
    } finally {
      await client.query('DELETE FROM observed_attached_to_claims WHERE "sourceId" = $1', [ids.source]);
      await client.query('DELETE FROM observed_mounts_claims WHERE "sourceId" = $1', [ids.source]);
      await client.query('DELETE FROM importer_sources WHERE id = $1', [ids.source]);
      await client.query('DELETE FROM importer_configs WHERE id = $1', [ids.config]);
      await client.query('DELETE FROM component_instances WHERE "componentId" = ANY($1::uuid[])', [subjectRows.map((r) => r.componentId)]);
      await client.query('DELETE FROM components WHERE id = ANY($1::uuid[])', [componentIds]);
      await client.end();
    }
  });
});
