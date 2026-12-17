import { startDataServer, startControlServer, makeScenarioStore, RequestLog, json, env } from '../lib/mock.js';

// Fake OpenShift API server (spec 097) — HTTPS with a workload-CA-signed leaf
// so the importer's fail-closed TLS path is exercised for real. Serves only
// the read-only list/get endpoints the importer calls and records a
// sanitized request log (method/path/scenario — never headers or bodies).
//
// Scenarios:
//   baseline         — 2 user Projects + 1 system Project, full inventory
//   routes-forbidden — Route lists answer 403 (run must FAIL, inventory kept)
//   routes-absent    — Route API group not served → 404 (authoritatively empty)
//   unauthorized     — every request answers 401
//   no-cluster-info  — ClusterVersion/Infrastructure answer 403 (identity fallback)
const SCENARIOS = ['baseline', 'routes-forbidden', 'routes-absent', 'unauthorized', 'no-cluster-info'] as const;
type Scenario = (typeof SCENARIOS)[number];
const store = makeScenarioStore<Scenario>([...SCENARIOS], 'baseline');
const log = new RequestLog();

export const MOCK_TOKEN = env('MOCK_OCP_TOKEN', 'sha256~pw-mock-openshift-token');
const CLUSTER_ID = '6f1c1b6e-3c52-4a53-9d3e-0a1b2c3d4e5f';

const status = (code: number, message: string) => ({ kind: 'Status', apiVersion: 'v1', status: 'Failure', code, message });
const list = (items: unknown[]) => ({ kind: 'List', apiVersion: 'v1', metadata: {}, items });
const meta = (name: string, extra: Record<string, unknown> = {}) => ({ name, creationTimestamp: '2026-01-01T00:00:00Z', ...extra });

const PROJECTS = [
  { metadata: meta('pw-shop', { labels: { environment: 'prod' }, annotations: { 'openshift.io/display-name': 'PW Shop' } }) },
  { metadata: meta('pw-billing', { labels: { environment: 'staging' } }) },
  { metadata: meta('openshift-monitoring') },
];

const WORKLOADS: Record<string, Record<string, unknown[]>> = {
  'pw-shop': {
    deployments: [
      { metadata: meta('web', { labels: { app: 'web' } }), spec: { replicas: 3 }, status: { replicas: 3, readyReplicas: 3, availableReplicas: 3 } },
      { metadata: meta('worker'), spec: { replicas: 2 }, status: { replicas: 2, readyReplicas: 0, availableReplicas: 0 } },
    ],
    statefulsets: [{ metadata: meta('db'), spec: { replicas: 1 }, status: { replicas: 1, readyReplicas: 1 } }],
    cronjobs: [{ metadata: meta('nightly'), spec: { schedule: '0 2 * * *', suspend: false } }],
    routes: [{ metadata: meta('web'), spec: { host: 'shop.apps.pw.example.com', to: { kind: 'Service', name: 'web' }, tls: { termination: 'edge' } }, status: { ingress: [{ host: 'shop.apps.pw.example.com', conditions: [{ type: 'Admitted', status: 'True' }] }] } }],
    persistentvolumeclaims: [{ metadata: meta('db-data'), spec: { storageClassName: 'gp3', resources: { requests: { storage: '10Gi' } } }, status: { phase: 'Bound' } }],
  },
  'pw-billing': {
    deployments: [{ metadata: meta('api'), spec: { replicas: 1 }, status: { replicas: 1, readyReplicas: 1 } }],
    deploymentconfigs: [{ metadata: meta('legacy'), spec: { replicas: 1 }, status: { replicas: 1, readyReplicas: 1 } }],
    daemonsets: [{ metadata: meta('agent'), status: { desiredNumberScheduled: 3, numberReady: 3 } }],
  },
  'openshift-monitoring': {
    deployments: [{ metadata: meta('prometheus-operator'), spec: { replicas: 1 }, status: { replicas: 1, readyReplicas: 1 } }],
  },
};

const server = startDataServer({
  port: Number(env('MOCK_PORT', '6443')),
  tls: { certPath: env('MOCK_TLS_CERT', '/pw-private/certs/mock-openshift.crt'), keyPath: env('MOCK_TLS_KEY', '/pw-private/certs/mock-openshift.key') },
  handler: (req, _body, res) => {
    const url = new URL(req.url ?? '/', 'https://x');
    const p = url.pathname;
    const s: Scenario = store.current;
    log.add({ method: req.method ?? 'GET', path: p, scenario: s });

    if (s === 'unauthorized' || req.headers.authorization !== `Bearer ${MOCK_TOKEN}`) {
      return json(res, 401, status(401, 'Unauthorized'));
    }
    if (p === '/version') return json(res, 200, { major: '4', minor: '16', gitVersion: 'v1.29.0' });

    if (p === '/apis/config.openshift.io/v1/clusterversions/version') {
      if (s === 'no-cluster-info') return json(res, 403, status(403, 'forbidden'));
      return json(res, 200, { metadata: meta('version'), spec: { clusterID: CLUSTER_ID }, status: { desired: { version: '4.16.2' } } });
    }
    if (p === '/apis/config.openshift.io/v1/infrastructures/cluster') {
      if (s === 'no-cluster-info') return json(res, 403, status(403, 'forbidden'));
      return json(res, 200, { metadata: meta('cluster'), status: { infrastructureName: 'pw-ocp-abc12', platform: 'AWS', apiServerURL: 'https://api.pw.example.com:6443' } });
    }
    if (p === '/apis/project.openshift.io/v1/projects') return json(res, 200, list(PROJECTS));
    // Namespaces are the importer's authoritative Project set; the Projects API only overlays metadata.
    if (p === '/api/v1/namespaces') return json(res, 200, list(PROJECTS));

    const ns = p.match(/^\/(?:api\/v1|apis\/[^/]+\/[^/]+)\/namespaces\/([^/]+)\/([a-z]+)$/);
    if (ns) {
      const [, project, resource] = ns as unknown as [string, string, string];
      if (resource === 'routes') {
        if (s === 'routes-forbidden') return json(res, 403, status(403, 'routes is forbidden'));
        if (s === 'routes-absent') return json(res, 404, status(404, 'the server could not find the requested resource'));
      }
      return json(res, 200, list(WORKLOADS[decodeURIComponent(project)]?.[resource] ?? []));
    }
    return json(res, 404, status(404, `mock-openshift: no route ${p}`));
  },
});

startControlServer(Number(env('MOCK_CONTROL_PORT', '9444')), {
  getScenario: () => store.current,
  setScenario: (name) => {
    if (!(SCENARIOS as readonly string[]).includes(name)) return false;
    store.current = name as Scenario;
    return true;
  },
  scenarios: () => [...SCENARIOS],
  log,
});

console.log(`openshift mock https :${env('MOCK_PORT', '6443')} control :${env('MOCK_CONTROL_PORT', '9444')}`);
process.on('SIGTERM', () => server.close());
