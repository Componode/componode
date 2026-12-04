import { test, expect } from '@playwright/test';
import pg from 'pg';
import { uuidv7 } from 'uuidv7';
import { readFileSync } from 'node:fs';
import { apiLogin } from '../fixtures/auth.js';

const BASE = 'https://app.componode-pw.test';

function pgClient() {
  const secrets = Object.fromEntries(
    readFileSync('/pw-private/env', 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => l.split('=', 2) as [string, string]),
  );
  return new pg.Client({
    connectionString: `postgres://postgres:${encodeURIComponent(secrets.PWP_POSTGRES_PASSWORD ?? '')}@postgres:5432/componode_pw`,
  });
}

test.describe('observed topology API', () => {
  test('reverse read returns a visible instance-scoped claim with provenance', async ({ request }) => {
    const client = pgClient();
    await client.connect();
    const ids = Object.fromEntries(['source','config','target','subjectComponent','instance','claim'].map((k) => [k, uuidv7()]));
    const suffix = ids.target.slice(0, 8);
    try {
      await client.query(
        `INSERT INTO importer_configs (id, "importerName", label, scope, enabled)
         VALUES ($1,'observed-topology-fixture',$2,$3::jsonb,true)`,
        [ids.config, `pw-topology-${suffix}`, JSON.stringify({ importObservedTopology: true })],
      );
      await client.query(
        `INSERT INTO importer_sources (id, "importerName", "externalIdentity", label, status, "boundConfigId")
         VALUES ($1,'observed-topology-fixture',$2,$3,'ACTIVE',$4)`,
        [ids.source, `pw-topology-src-${suffix}`, `PW topology ${suffix}`, ids.config],
      );
      for (const [id, slug, category] of [
        [ids.target, `pw-topology-net-${suffix}`, 'NETWORK'],
        [ids.subjectComponent, `pw-topology-app-${suffix}`, 'CONTAINER'],
      ] as const) {
        await client.query(
          `INSERT INTO components (id, name, slug, category, provider, "resourceType", lifecycle)
           VALUES ($1,$2,$2,$3,'OTHER','fixture:topology','ACTIVE')`,
          [id, slug, category],
        );
      }
      await client.query(
        `INSERT INTO component_instances (id, "componentId", environment, status, "externalId", slug)
         VALUES ($1,$2,'PRODUCTION','RUNNING',$3,$4)`,
        [ids.instance, ids.subjectComponent, `pw-inst-${suffix}`, `pw-inst-${suffix}`],
      );
      await client.query(
        `INSERT INTO observed_attached_to_claims
           (id, "subjectInstanceId", "targetComponentId", "sourceId")
         VALUES ($1,$2,$3,$4)`,
        [ids.claim, ids.instance, ids.target, ids.source],
      );

      const api = await apiLogin(request, BASE, 'VIEWER');
      const res = await api('GET', `/api/v1/components/${ids.target}/observed-topology?direction=reverse&pageSize=10`);
      expect(res.status).toBe(200);
      expect(res.body.pagination).toMatchObject({ page: 1, pageSize: 10, total: 1 });
      expect(res.body.data[0]).toMatchObject({
        relation: 'ATTACHED_TO',
        destination: null,
        subjectInstance: { id: ids.instance, status: 'RUNNING' },
        targetComponent: { id: ids.target },
      });
      expect(res.body.data[0].provenance[0]).toMatchObject({ sourceId: ids.source, configId: ids.config });
    } finally {
      await client.query('DELETE FROM importer_sources WHERE id = $1', [ids.source]);
      await client.query('DELETE FROM importer_configs WHERE id = $1', [ids.config]);
      await client.query('DELETE FROM component_instances WHERE id = $1', [ids.instance]);
      await client.query('DELETE FROM components WHERE id = ANY($1::uuid[])', [[ids.target, ids.subjectComponent]]);
      await client.end();
    }
  });
});
