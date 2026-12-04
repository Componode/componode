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

async function component(client: pg.Client, slug: string, category = 'CONTAINER') {
  const id = uuidv7();
  await client.query(
    `INSERT INTO components (id, name, slug, category, provider, "resourceType", lifecycle)
     VALUES ($1,$2,$2,$3,'DOCKER','docker:container','ACTIVE')`,
    [id, slug, category],
  );
  return id;
}

async function product(client: pg.Client, slug: string, type = 'BUSINESS_CAPABILITY') {
  const id = uuidv7();
  await client.query(
    `INSERT INTO digital_products
       (id, name, slug, description, type, lifecycle, "lobOwnerId", "teamOwnerId", "sunsetAt", "createdBy", "updatedBy", "createdAt", "updatedAt")
     VALUES ($1,$2,$3,NULL,$4,'ACTIVE',NULL,NULL,NULL,NULL,NULL,NOW(),NOW())`,
    [id, `PW 094 ${slug}`, slug, type],
  );
  return id;
}

test.describe('product supporting infrastructure', () => {
  test('expands factual product-scope support with attribution, provenance, hidden, gone, and pagination semantics', async ({ page }) => {
    const client = pgClient();
    await client.connect();
    const suffix = uuidv7().slice(-8);
    const n = (base: string) => `pw094-${base}-${suffix}`;
    const ids = Object.fromEntries(['source','source2','hiddenSource','config','hiddenConfig','root','child','platform','group','direct','groupMember','inherited','platformInternal','engine','network','volume','quiet','empty'].map((k) => [k, uuidv7()]));
    const instances: string[] = [];
    const directInstances: string[] = [];
    try {
      ids.root = await product(client, n('root'));
      ids.child = await product(client, n('child'));
      ids.platform = await product(client, n('platform'), 'PLATFORM');
      ids.direct = await component(client, n('direct'));
      ids.groupMember = await component(client, n('group-member'));
      ids.inherited = await component(client, n('inherited'));
      ids.platformInternal = await component(client, n('platform-internal'));
      ids.engine = await component(client, n('engine'), 'COMPUTE');
      ids.network = await component(client, n('network'), 'NETWORK');
      ids.volume = await component(client, n('volume'), 'STORAGE');
      ids.quiet = await component(client, n('quiet'));
      ids.empty = await product(client, n('empty'));

      await client.query(`INSERT INTO importer_configs (id, "importerName", label, scope, enabled) VALUES ($1,'observed-topology-fixture',$2,$3::jsonb,true)`, [ids.config, n('config'), JSON.stringify({ importObservedTopology: true })]);
      await client.query(`INSERT INTO importer_sources (id, "importerName", "externalIdentity", label, status, "boundConfigId") VALUES ($1,'observed-topology-fixture',$2,$3,'ACTIVE',$4)`, [ids.source, n('source'), `PW 094 Docker ${suffix}`, ids.config]);
      await client.query(`INSERT INTO importer_sources (id, "importerName", "externalIdentity", label, status, "boundConfigId") VALUES ($1,'observed-topology-fixture',$2,$3,'ACTIVE',$4)`, [ids.source2, n('source-corroborating'), `PW 094 corroborating ${suffix}`, ids.config]);
      await client.query(`INSERT INTO importer_configs (id, "importerName", label, scope, enabled) VALUES ($1,'observed-topology-fixture',$2,$3::jsonb,true)`, [ids.hiddenConfig, n('config-hidden'), JSON.stringify({ importObservedTopology: false })]);
      await client.query(`INSERT INTO importer_sources (id, "importerName", "externalIdentity", label, status, "boundConfigId") VALUES ($1,'observed-topology-fixture',$2,$3,'ACTIVE',$4)`, [ids.hiddenSource, n('source-hidden'), `PW 094 hidden ${suffix}`, ids.hiddenConfig]);
      await client.query(`INSERT INTO component_groups (id, name, slug, lifecycle) VALUES ($1,$2,$2,'ACTIVE')`, [ids.group, n('group')]);
      await client.query(`INSERT INTO component_group_members ("componentId", "groupId") VALUES ($1,$2)`, [ids.groupMember, ids.group]);
      await client.query(`INSERT INTO product_depends_on_component ("productId", "componentId") VALUES ($1,$2)`, [ids.root, ids.direct]);
      await client.query(`INSERT INTO product_depends_on_component ("productId", "componentId") VALUES ($1,$2)`, [ids.root, ids.quiet]);
      await client.query(`INSERT INTO product_depends_on_component_group ("productId", "componentGroupId") VALUES ($1,$2)`, [ids.root, ids.group]);
      await client.query(`INSERT INTO product_composes ("parentId", "childId") VALUES ($1,$2)`, [ids.root, ids.child]);
      await client.query(`INSERT INTO product_depends_on_component ("productId", "componentId") VALUES ($1,$2)`, [ids.child, ids.inherited]);
      await client.query(`INSERT INTO product_depends_on_component ("productId", "componentId") VALUES ($1,$2)`, [ids.child, ids.direct]);
      await client.query(`INSERT INTO product_consumes_from ("consumerId", "platformId") VALUES ($1,$2)`, [ids.root, ids.platform]);
      await client.query(`INSERT INTO product_depends_on_component ("productId", "componentId") VALUES ($1,$2)`, [ids.platform, ids.platformInternal]);

      for (const [componentId, key, target, relation] of [
        [ids.direct, 'direct', ids.engine, 'runs'],
        [ids.groupMember, 'group', ids.network, 'attached'],
        [ids.inherited, 'inherited', ids.volume, 'mounts'],
        [ids.platformInternal, 'platform', ids.engine, 'runs'],
      ] as const) {
        const instance = uuidv7();
        instances.push(instance);
        if (key === 'direct') directInstances.push(instance);
        await client.query(`INSERT INTO component_instances (id, "componentId", environment, status, "externalId", slug) VALUES ($1,$2,'PRODUCTION','RUNNING',$3,$4)`, [instance, componentId, `${n(key)}-external`, `${n(key)}-inst`]);
        if (relation === 'runs') {
          await client.query(`INSERT INTO observed_runs_on_claims (id, "subjectInstanceId", "targetComponentId", "sourceId") VALUES ($1,$2,$3,$4)`, [uuidv7(), instance, target, ids.source]);
        } else if (relation === 'attached') {
          await client.query(`INSERT INTO observed_attached_to_claims (id, "subjectInstanceId", "targetComponentId", "sourceId") VALUES ($1,$2,$3,$4)`, [uuidv7(), instance, target, ids.source]);
        } else {
          await client.query(`INSERT INTO observed_mounts_claims (id, "subjectInstanceId", "targetComponentId", "sourceId", destination) VALUES ($1,$2,$3,$4,$5)`, [uuidv7(), instance, target, ids.source, '/var/lib/pw094']);
          await client.query(`INSERT INTO observed_mounts_claims (id, "subjectInstanceId", "targetComponentId", "sourceId", destination) VALUES ($1,$2,$3,$4,$5)`, [uuidv7(), instance, target, ids.source, '/mnt/pw094-alt']);
        }
      }

      // A second instance of the same group-mediated Component keeps distinct
      // environment and operational-status attribution on the same target.
      const groupAltInstance = uuidv7();
      instances.push(groupAltInstance);
      await client.query(`INSERT INTO component_instances (id, "componentId", environment, status, "externalId", slug) VALUES ($1,$2,'STAGING','STOPPED',$3,$4)`, [groupAltInstance, ids.groupMember, `${n('group-alt')}-external`, `${n('group-alt')}-inst`]);
      await client.query(`INSERT INTO observed_attached_to_claims (id, "subjectInstanceId", "targetComponentId", "sourceId") VALUES ($1,$2,$3,$4)`, [uuidv7(), groupAltInstance, ids.network, ids.source]);

      // Exact corroboration from an independent Source stays grouped in the
      // logical row while every provenance entry remains inspectable.
      await client.query(`INSERT INTO observed_runs_on_claims (id, "subjectInstanceId", "targetComponentId", "sourceId") VALUES ($1,$2,$3,$4)`, [uuidv7(), directInstances[0], ids.engine, ids.source2]);

      // A matching claim from a Source whose bound config does not currently
      // enable observed topology stays count-only while visible rows render.
      await client.query(`INSERT INTO observed_runs_on_claims (id, "subjectInstanceId", "targetComponentId", "sourceId") VALUES ($1,$2,$3,$4)`, [uuidv7(), directInstances[0], ids.engine, ids.hiddenSource]);

      // High-fan-out fixture: 25 additional direct instances report the
      // same engine target. The collapsed count remains one distinct target,
      // while the expanded canonical topology read spans two server pages.
      for (let i = 0; i < 25; i += 1) {
        const instance = uuidv7();
        instances.push(instance);
        directInstances.push(instance);
        await client.query(`INSERT INTO component_instances (id, "componentId", environment, status, "externalId", slug) VALUES ($1,$2,'PRODUCTION','RUNNING',$3,$4)`, [instance, ids.direct, `${n(`direct-extra-${i}`)}-external`, `${n(`direct-extra-${i}`)}-inst`]);
        await client.query(`INSERT INTO observed_runs_on_claims (id, "subjectInstanceId", "targetComponentId", "sourceId") VALUES ($1,$2,$3,$4)`, [uuidv7(), instance, ids.engine, ids.source]);
      }

      await loginPage(page, 'VIEWER');
      await page.goto(`/products/${n('root')}?tab=components`);
      await expect(page.getByText(/3 of 4 reachable Components have visible reported support/)).toBeVisible();
      await expect(page.getByText(n('platform-internal'))).toHaveCount(0);
      await expect(page.getByRole('link', { name: n('direct') })).toHaveCount(1);
      await expect(page.getByText(`Direct, Inherited: PW 094 ${n('child')}`)).toBeVisible();
      await expect(page.getByText(`Group: ${n('group')}`)).toBeVisible();
      await expect(page.getByRole('cell', { name: `Inherited: PW 094 ${n('child')}`, exact: true })).toBeVisible();

      const directToggleRegex = new RegExp(`Supporting infrastructure \\(1\\) for ${n('direct')}`);
      const directToggle = page.getByRole('button', { name: directToggleRegex });
      await expect(directToggle).toHaveAttribute('aria-expanded', 'false');
      let failDirectTopology = true;
      await page.route(`**/api/v1/components/${ids.direct}/observed-topology*`, async (route) => {
        if (!failDirectTopology) return route.continue();
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'INTERNAL_ERROR', message: 'Playwright induced topology read failure' }),
        });
      });
      await directToggle.focus();
      await page.keyboard.press('Enter');
      await expect(directToggle).toHaveAttribute('aria-expanded', 'true');
      await expect(page.getByText('Supporting infrastructure could not be loaded')).toBeVisible();
      await expect(page.getByRole('button', { name: new RegExp(`Supporting infrastructure \\(1\\) for ${n('group-member')}`) })).toBeVisible();
      failDirectTopology = false;
      await page.getByRole('button', { name: /try again/i }).click();
      await expect(page.getByText('runs on').first()).toBeVisible();
      await expect(page.getByText(/1 observed topology claim is hidden/).first()).toBeVisible();
      await expect(page.getByRole('link', { name: n('engine') }).first()).toBeVisible();
      await expect(page.getByText(`${n('direct')}-external`)).toBeVisible();
      await page.getByRole('button', { name: /2 provenance entries/i }).first().click();
      await expect(page.getByText(`PW 094 Docker ${suffix}`)).toBeVisible();
      await expect(page.getByText(`PW 094 corroborating ${suffix}`)).toBeVisible();
      await expect(page.getByRole('button', { name: /suppress|infer|impact|write|author/i })).toHaveCount(0);
      await expect(page.getByText(/1–25 of 26/)).toBeVisible();
      await page.getByRole('button', { name: 'Go to next page' }).click();
      await expect(page.getByText(/26–26 of 26/)).toBeVisible();
      await page.getByRole('button', { name: /Include gone/i }).click();
      await expect(directToggle).toHaveAttribute('aria-expanded', 'false');
      await directToggle.click();
      await expect(page.getByText(/1–25 of 26/)).toBeVisible();

      await page.getByRole('button', { name: new RegExp(`Supporting infrastructure \\(1\\) for ${n('group-member')}`) }).click();
      await expect(page.getByRole('cell', { name: 'attached to', exact: true }).first()).toBeVisible();
      await expect(page.getByRole('link', { name: n('network') }).first()).toBeVisible();
      await expect(page.getByText(`${n('group')}-external`)).toBeVisible();
      await expect(page.getByText(`${n('group-alt')}-external`)).toBeVisible();
      await expect(page.getByText('Staging')).toBeVisible();
      await expect(page.getByText('Stopped')).toBeVisible();

      await page.getByRole('button', { name: new RegExp(`Supporting infrastructure \\(1\\) for ${n('inherited')}`) }).click();
      await expect(page.getByRole('cell', { name: 'mounts', exact: true }).first()).toBeVisible();
      await expect(page.getByText('/var/lib/pw094')).toBeVisible();
      await expect(page.getByText('/mnt/pw094-alt')).toBeVisible();

      await page.getByRole('button', { name: new RegExp(`Supporting infrastructure for ${n('quiet')}`) }).click();
      const quietPanel = page.locator(`[id="supporting-infrastructure-${ids.quiet}"]`);
      await expect(quietPanel.getByText(/No visible supporting infrastructure was reported/)).toBeVisible();
      await expect(quietPanel.getByText(/hidden/)).toHaveCount(0);

      await page.setViewportSize({ width: 768, height: 900 });
      await expect(page.getByRole('button', { name: /Include gone/i })).toBeVisible();
      const horizontalOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(horizontalOverflow).toBeLessThanOrEqual(0);

      await page.getByRole('link', { name: n('engine') }).first().click();
      await expect(page).toHaveURL(new RegExp(`/components/${n('engine')}$`));
      await page.goto(`/products/${n('root')}?tab=components`);
      await expect(page.getByText(/3 of 4 reachable Components have visible reported support/)).toBeVisible();

      await client.query(`UPDATE component_instances SET status = 'GONE' WHERE id = ANY($1::uuid[])`, [directInstances]);
      await page.reload();
      await expect(page.getByText(/2 of 4 reachable Components have visible reported support/)).toBeVisible();
      await page.getByRole('button', { name: /Include gone/i }).click();
      await expect(page.getByText(/Gone subject instances are included/)).toBeVisible();
      await page.getByRole('button', { name: directToggleRegex }).click();
      await expect(page.getByText('Gone').first()).toBeVisible();

      await client.query(`UPDATE importer_configs SET scope = $2::jsonb WHERE id = $1`, [ids.config, JSON.stringify({ importObservedTopology: false })]);
      await page.reload();
      await page.getByRole('button', { name: /Include gone/i }).click();
      await expect(page.getByText(/32 observed topology claims are hidden/i)).toBeVisible();
      await expect(page.getByRole('link', { name: n('engine') })).toHaveCount(0);
      await page.getByRole('button', { name: new RegExp(`Supporting infrastructure for ${n('direct')}`) }).click();
      await expect(page.getByText(/No visible supporting infrastructure was reported/)).toBeVisible();

      await page.goto(`/products/${n('empty')}?tab=components`);
      await expect(page.getByText('This Product has no reachable Components.')).toBeVisible();
      await expect(page.getByText('No reachable Components', { exact: true })).toBeVisible();
      await expect(page.getByRole('tab', { name: 'Overview' })).toBeVisible();
      await expect(page.getByRole('tab', { name: 'Map' })).toBeVisible();
      await expect(page.getByRole('tab', { name: /Packages/ })).toBeVisible();
      await expect(page.getByRole('tab', { name: 'Dependencies' })).toBeVisible();
      await expect(page.getByRole('tab', { name: 'Activity' })).toBeVisible();
    } finally {
      await client.query('DELETE FROM observed_runs_on_claims WHERE "sourceId" = ANY($1::uuid[])', [[ids.source, ids.source2, ids.hiddenSource]]);
      await client.query('DELETE FROM observed_attached_to_claims WHERE "sourceId" = ANY($1::uuid[])', [[ids.source, ids.source2, ids.hiddenSource]]);
      await client.query('DELETE FROM observed_mounts_claims WHERE "sourceId" = ANY($1::uuid[])', [[ids.source, ids.source2, ids.hiddenSource]]);
      await client.query('DELETE FROM product_consumes_from WHERE "consumerId" = $1', [ids.root]);
      await client.query('DELETE FROM product_composes WHERE "parentId" = $1', [ids.root]);
      await client.query('DELETE FROM product_depends_on_component_group WHERE "productId" = $1', [ids.root]);
      await client.query('DELETE FROM product_depends_on_component WHERE "productId" = ANY($1::uuid[])', [[ids.root, ids.child, ids.platform, ids.empty]]);
      await client.query('DELETE FROM component_group_members WHERE "groupId" = $1', [ids.group]);
      await client.query('DELETE FROM component_groups WHERE id = $1', [ids.group]);
      await client.query('DELETE FROM importer_sources WHERE id = ANY($1::uuid[])', [[ids.source, ids.source2, ids.hiddenSource]]);
      await client.query('DELETE FROM importer_configs WHERE id = ANY($1::uuid[])', [[ids.config, ids.hiddenConfig]]);
      await client.query('DELETE FROM component_instances WHERE id = ANY($1::uuid[])', [instances]);
      await client.query('DELETE FROM components WHERE id = ANY($1::uuid[])', [[ids.direct, ids.groupMember, ids.inherited, ids.platformInternal, ids.engine, ids.network, ids.volume, ids.quiet]]);
      await client.query('DELETE FROM digital_products WHERE id = ANY($1::uuid[])', [[ids.root, ids.child, ids.platform, ids.empty]]);
      await client.end();
    }
  });
});
