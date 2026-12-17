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
//   sbom             — baseline inventory plus running pods (and their owning
//                      ReplicaSets / ReplicationControllers / Jobs) whose images
//                      resolve to the mock-docker-engine OCI registry listener
//                      (spec 098; that mock serves the attestation only in its
//                      own `sbom` scenario)
//   pods-forbidden   — baseline inventory; pod/controller lists answer 403
//                      (spec 098 enrichment degrades, the run still completes)
//   topology         — baseline inventory plus labelled running pods, their owning
//                      controllers and Services whose selectors reach them
//                      (spec 099: Route `web` -> Service `web` -> pods of the
//                      `web` Deployment; the `db` StatefulSet has a Service but
//                      no Route)
//   services-forbidden — like `topology`, but Service lists answer 403 (spec 099
//                      enrichment degrades, the run still completes)
// Pod, controller and Service lists are empty in every other scenario.
const SCENARIOS = ['baseline', 'routes-forbidden', 'routes-absent', 'unauthorized', 'no-cluster-info', 'sbom', 'pods-forbidden', 'topology', 'services-forbidden'] as const;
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

// Must match the docker-engine mock's SBOM_IMAGE_REF - its registry listener
// serves a CycloneDX attestation (workload -> packages, express -> accepts,
// pw-lib -> subject) for this repo + digest when its own scenario is `sbom`.
const REGISTRY = env('MOCK_REGISTRY', 'mock-docker-engine:5000');
const SBOM_REF = `${REGISTRY}/pw-web@sha256:${'a'.repeat(64)}`;

const owned = (name: string, kind: string, owner: string, app: string) => ({
  metadata: meta(name, { labels: { app }, ownerReferences: [{ apiVersion: 'apps/v1', kind, name: owner, controller: true }] }),
  spec: { containers: [{ name: 'app', image: `${REGISTRY}/pw-web:1.0` }] },
  // The importer reads the resolved digest from imageID, not from the tag ref.
  status: { containerStatuses: [{ name: 'app', imageID: `docker-pullable://${SBOM_REF}` }] },
});
const ref = (name: string, kind: string, owner: string) => ({
  metadata: meta(name, { ownerReferences: [{ apiVersion: 'apps/v1', kind, name: owner, controller: true }] }),
});

// Running pods and the intermediate controllers that own them, per Project.
const PODDATA: Record<string, Record<string, unknown[]>> = {
  'pw-shop': {
    pods: [owned('web-7d-x1', 'ReplicaSet', 'web-7d', 'web'), owned('db-0', 'StatefulSet', 'db', 'db'), owned('nightly-28-x', 'Job', 'nightly-28', 'nightly')],
    replicasets: [ref('web-7d', 'Deployment', 'web')],
    replicationcontrollers: [],
    jobs: [ref('nightly-28', 'CronJob', 'nightly')],
  },
  'pw-billing': {
    pods: [owned('api-5c-x1', 'ReplicaSet', 'api-5c', 'api'), owned('legacy-1-x', 'ReplicationController', 'legacy-1', 'legacy'), owned('agent-x', 'DaemonSet', 'agent', 'agent')],
    replicasets: [ref('api-5c', 'Deployment', 'api')],
    replicationcontrollers: [ref('legacy-1', 'DeploymentConfig', 'legacy')],
    jobs: [],
  },
};
const POD_RESOURCES = new Set(['pods', 'replicasets', 'replicationcontrollers', 'jobs']);
// Services per Project (spec 099): selectors match the pod labels above.
const SERVICES: Record<string, unknown[]> = {
  'pw-shop': [
    { metadata: meta('web'), spec: { selector: { app: 'web' } } },
    { metadata: meta('db'), spec: { selector: { app: 'db' } } },
  ],
  'pw-billing': [{ metadata: meta('api'), spec: { selector: { app: 'api' } } }],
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
      if (POD_RESOURCES.has(resource)) {
        if (s === 'pods-forbidden') return json(res, 403, status(403, `${resource} is forbidden`));
        if (s === 'sbom' || s === 'topology' || s === 'services-forbidden') {
          return json(res, 200, list(PODDATA[decodeURIComponent(project)]?.[resource] ?? []));
        }
        return json(res, 200, list([]));
      }
      if (resource === 'services') {
        if (s === 'services-forbidden') return json(res, 403, status(403, 'services is forbidden'));
        if (s === 'topology') return json(res, 200, list(SERVICES[decodeURIComponent(project)] ?? []));
        return json(res, 200, list([]));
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
