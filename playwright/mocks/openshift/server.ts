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
//   route-certs      - baseline inventory; the pw-shop Project's Routes declare
//                      public certificates (valid, expired), one edge Route with
//                      none, one passthrough Route, and one with unreadable text;
//                      every Route also carries a private-key sentinel (spec 100)
//   route-certs-renewed  - like `route-certs` but Route `web` declares a different certificate
//   route-certs-removed  - like `route-certs` but Route `web` no longer declares one
//   claim-unresolved - like `topology`, but pod `db-0` mounts a claim the run never
//                      imports (`ghost-data`), so only that workload's topology is
//                      withheld (spec 101)
//   platform-objects - like `topology`, plus (spec 102) an OLM Subscription with its
//                      installed ClusterServiceVersion in `pw-shop`, an ImageStream
//                      `web` whose recorded digest the `web` pods run, a BuildConfig
//                      `web-build` pushing to it (with canary secrets in every
//                      secret-bearing field), and the `web` Deployment owned by
//                      the ClusterServiceVersion. Subscriptions, ImageStreams and
//                      BuildConfigs answer 404 (not served) in every other scenario.
// Pod, controller and Service lists are empty in every other scenario.
const SCENARIOS = ['baseline', 'routes-forbidden', 'routes-absent', 'unauthorized', 'no-cluster-info', 'sbom', 'pods-forbidden', 'topology', 'services-forbidden', 'route-certs', 'route-certs-renewed', 'route-certs-removed', 'claim-unresolved', 'platform-objects', 'sbom-private'] as const;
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

// Spec 100 - throwaway PUBLIC test certificates (no keys) declared on Routes in
// the `route-certs*` scenarios. The `key` field carries a sentinel string so
// the e2e can prove private-key text never reaches the catalog.
const CERT_A = `-----BEGIN CERTIFICATE-----
MIIBzTCCAXOgAwIBAgIUKPghmPk356iVrOJv6/Suq4w0XBUwCgYIKoZIzj0EAwIw
LTESMBAGA1UEAwwJbG9jYWxob3N0MRcwFQYDVQQKDA5Db21wb25vZGUgVGVzdDAg
Fw0yNjEyMTcwMDQ3NThaGA8yMTI2MTEyMzAwNDc1OFowLTESMBAGA1UEAwwJbG9j
YWxob3N0MRcwFQYDVQQKDA5Db21wb25vZGUgVGVzdDBZMBMGByqGSM49AgEGCCqG
SM49AwEHA0IABNcavOLbgPB6kpAs5q2fKMoFeiITEJp4s+POM/F2x8PE3rpXfcNP
h4d5EPkaSQfQj2D6uREnu6TrmzLMxIj2fuWjbzBtMB0GA1UdDgQWBBTeWTaXcT16
dN8UrEwSN12Iv+1qbDAfBgNVHSMEGDAWgBTeWTaXcT16dN8UrEwSN12Iv+1qbDAP
BgNVHRMBAf8EBTADAQH/MBoGA1UdEQQTMBGCCWxvY2FsaG9zdIcEfwAAATAKBggq
hkjOPQQDAgNIADBFAiEAq8Qma/kTsgBGPXDg6swNOKRxvp7qtTD8HIj+SzeSxbgC
IFdLLJo4TpnAntm/W1Iiy4oOcwa2wqZUlXldlwh4O1Eq
-----END CERTIFICATE-----`;
const CERT_B = `-----BEGIN CERTIFICATE-----
MIIBzTCCAXOgAwIBAgIUXWSLbDw+j4r3SAFyLKe9VXK1b9kwCgYIKoZIzj0EAwIw
LTESMBAGA1UEAwwJbG9jYWxob3N0MRcwFQYDVQQKDA5Db21wb25vZGUgVGVzdDAg
Fw0yNjEyMTcwMDQ3NThaGA8yMTI2MTEyMzAwNDc1OFowLTESMBAGA1UEAwwJbG9j
YWxob3N0MRcwFQYDVQQKDA5Db21wb25vZGUgVGVzdDBZMBMGByqGSM49AgEGCCqG
SM49AwEHA0IABKqyR1xCBQJplDp5IKE5l+AREufT5/YQyidxEVmLcBQGAGDKnlZx
tk2G8r6YISDvdTzH4ZwEyn0WrQC55ii5qpSjbzBtMB0GA1UdDgQWBBTQqt4uhtyT
KUDHWaRDaQRqQy7wZjAfBgNVHSMEGDAWgBTQqt4uhtyTKUDHWaRDaQRqQy7wZjAP
BgNVHRMBAf8EBTADAQH/MBoGA1UdEQQTMBGCCWxvY2FsaG9zdIcEfwAAATAKBggq
hkjOPQQDAgNIADBFAiBE2b2iJEVsy194DKU4pfqYtNjE1NJcuyh0ZB4AaeA1vAIh
AIkKOLy+14bjcvOKvubErm3KJphgXCgXKVrvFMtoB0uy
-----END CERTIFICATE-----`;
const CERT_EXPIRED = `-----BEGIN CERTIFICATE-----
MIIBczCCARigAwIBAgIUf6D91voQZ1HAYOpZW6WjW2TVLq8wCgYIKoZIzj0EAwIw
FDESMBAGA1UEAwwJbG9jYWxob3N0MB4XDTIwMDEwMTAwMDAwMFoXDTIwMDEwMjAw
MDAwMFowFDESMBAGA1UEAwwJbG9jYWxob3N0MFkwEwYHKoZIzj0CAQYIKoZIzj0D
AQcDQgAEmo/xQam16FfO7j6cw+AgL8AIfPuw690DyP3PJVKi3rF0IK/oLnnl5lEy
RwOyRYOemKeUcyJoAHFrlWM8wnDh1qNIMEYwGgYDVR0RBBMwEYIJbG9jYWxob3N0
hwR/AAABMAkGA1UdEwQCMAAwHQYDVR0OBBYEFAIngQD1I3ALmUvVkDTP+LhfoK83
MAoGCCqGSM49BAMCA0kAMEYCIQDqbnjZbg1+c3ZqgOAeOCCcEd7ksgUx6ZIx+cSW
snkPYAIhAIHU4PiOjkZbp6DoXQF7GPrtaaRpcT4LW2EbPQGRhikX
-----END CERTIFICATE-----`;
const KEY_SENTINEL = '-----BEGIN PRIVATE KEY-----\nSENTINEL-PRIVATE-KEY-BODY\n-----END PRIVATE KEY-----';
const routeAt = (name: string, tls: Record<string, unknown>) => ({
  metadata: meta(name),
  spec: { host: `${name}.apps.pw.example.com`, to: { kind: 'Service', name }, tls },
  status: { ingress: [{ host: `${name}.apps.pw.example.com`, conditions: [{ type: 'Admitted', status: 'True' }] }] },
});
function certRoutes(s: string): unknown[] {
  const web =
    s === 'route-certs-removed'
      ? { termination: 'edge', key: KEY_SENTINEL }
      : { termination: 'edge', certificate: s === 'route-certs-renewed' ? CERT_B : CERT_A, key: KEY_SENTINEL };
  return [
    routeAt('web', web),
    routeAt('expired', { termination: 'edge', certificate: CERT_EXPIRED, key: KEY_SENTINEL }),
    routeAt('default', { termination: 'edge', key: KEY_SENTINEL }),
    routeAt('pass', { termination: 'passthrough' }),
    routeAt('broken', { termination: 'edge', certificate: 'not a certificate', key: KEY_SENTINEL }),
  ];
}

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

// `mount` (spec 101) makes the pod mount a PersistentVolumeClaim at a path;
// `data` is a non-claim volume the importer must ignore.
const owned = (name: string, kind: string, owner: string, app: string, mount?: { claim: string; path: string }) => ({
  metadata: meta(name, { labels: { app }, ownerReferences: [{ apiVersion: 'apps/v1', kind, name: owner, controller: true }] }),
  spec: {
    volumes: [{ name: 'scratch', emptyDir: {} }, ...(mount ? [{ name: 'store', persistentVolumeClaim: { claimName: mount.claim } }] : [])],
    containers: [{
      name: 'app',
      image: `${REGISTRY}/pw-web:1.0`,
      volumeMounts: [{ name: 'scratch', mountPath: '/tmp/scratch' }, ...(mount ? [{ name: 'store', mountPath: mount.path }] : [])],
    }],
  },
  // The importer reads the resolved digest from imageID, not from the tag ref.
  status: { containerStatuses: [{ name: 'app', imageID: `docker-pullable://${SBOM_REF}` }] },
});
const ref = (name: string, kind: string, owner: string) => ({
  metadata: meta(name, { ownerReferences: [{ apiVersion: 'apps/v1', kind, name: owner, controller: true }] }),
});

// Running pods and the intermediate controllers that own them, per Project.
const PODDATA: Record<string, Record<string, unknown[]>> = {
  'pw-shop': {
    pods: [owned('web-7d-x1', 'ReplicaSet', 'web-7d', 'web'), owned('db-0', 'StatefulSet', 'db', 'db', { claim: 'db-data', path: '/var/lib/db' }), owned('nightly-28-x', 'Job', 'nightly-28', 'nightly')],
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

// Spec 102 - platform objects (OLM, image and build API groups).
export const PLATFORM_CANARY = 'PW-PLATFORM-CANARY-SECRET';
const SUBSCRIPTIONS = [{
  metadata: meta('pw-operator-sub', { namespace: 'pw-shop' }),
  spec: { name: 'pw-operator', channel: 'stable', source: 'pw-catalog', sourceNamespace: 'openshift-marketplace', installPlanApproval: 'Automatic' },
  status: { installedCSV: 'pw-operator.v1.0.0' },
}];
const CSV = { metadata: meta('pw-operator.v1.0.0', { namespace: 'pw-shop' }), spec: { version: '1.0.0' }, status: { phase: 'Succeeded' } };
const IMAGESTREAMS = [{
  metadata: meta('web'),
  spec: { tags: [{ name: 'latest', from: { kind: 'DockerImage', name: `${REGISTRY}/pw-web:1.0` } }] },
  status: { tags: [{ tag: 'latest', items: [{ image: `sha256:${'a'.repeat(64)}`, dockerImageReference: SBOM_REF }] }] },
}];
const BUILDCONFIGS = [{
  metadata: meta('web-build'),
  spec: {
    source: { git: { uri: `https://ci-user:${PLATFORM_CANARY}@git.example.com/pw/web.git?token=${PLATFORM_CANARY}` }, sourceSecret: { name: PLATFORM_CANARY } },
    strategy: { type: 'Docker', dockerStrategy: { env: [{ name: 'TOKEN', value: PLATFORM_CANARY }], pullSecret: { name: PLATFORM_CANARY } } },
    output: { to: { kind: 'ImageStreamTag', name: 'web:latest' }, pushSecret: { name: PLATFORM_CANARY } },
    triggers: [{ type: 'GitHub', github: { secret: PLATFORM_CANARY } }, { type: 'ConfigChange' }],
  },
  status: { lastVersion: 4 },
}];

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
    if (p === '/apis/operators.coreos.com/v1alpha1/subscriptions') {
      return s === 'platform-objects' ? json(res, 200, list(SUBSCRIPTIONS)) : json(res, 404, status(404, 'not served'));
    }
    if (p === '/apis/operators.coreos.com/v1alpha1/namespaces/pw-shop/clusterserviceversions/pw-operator.v1.0.0') {
      return s === 'platform-objects' ? json(res, 200, CSV) : json(res, 404, status(404, 'not found'));
    }
    if (p === '/apis/project.openshift.io/v1/projects') return json(res, 200, list(PROJECTS));
    // Namespaces are the importer's authoritative Project set; the Projects API only overlays metadata.
    if (p === '/api/v1/namespaces') return json(res, 200, list(PROJECTS));

    const ns = p.match(/^\/(?:api\/v1|apis\/[^/]+\/[^/]+)\/namespaces\/([^/]+)\/([a-z]+)$/);
    if (ns) {
      const [, project, resource] = ns as unknown as [string, string, string];
      if (resource === 'routes') {
        if (s.startsWith('route-certs') && decodeURIComponent(project) === 'pw-shop') return json(res, 200, list(certRoutes(s)));
        if (s === 'routes-forbidden') return json(res, 403, status(403, 'routes is forbidden'));
        if (s === 'routes-absent') return json(res, 404, status(404, 'the server could not find the requested resource'));
      }
      if (resource === 'imagestreams' || resource === 'buildconfigs') {
        if (s !== 'platform-objects') return json(res, 404, status(404, 'not served'));
        if (decodeURIComponent(project) !== 'pw-shop') return json(res, 200, list([]));
        return json(res, 200, list(resource === 'imagestreams' ? IMAGESTREAMS : BUILDCONFIGS));
      }
      if (s === 'platform-objects' && resource === 'deployments' && decodeURIComponent(project) === 'pw-shop') {
        const owner = { apiVersion: 'operators.coreos.com/v1alpha1', kind: 'ClusterServiceVersion', name: 'pw-operator.v1.0.0' };
        return json(res, 200, list((WORKLOADS['pw-shop']?.deployments ?? []).map((d: any) =>
          d.metadata.name === 'web' ? { ...d, metadata: { ...d.metadata, ownerReferences: [owner] } } : d)));
      }
      if (POD_RESOURCES.has(resource)) {
        if (s === 'pods-forbidden') return json(res, 403, status(403, `${resource} is forbidden`));
        if (s === 'claim-unresolved' && resource === 'pods' && decodeURIComponent(project) === 'pw-shop') {
          return json(res, 200, list([
            owned('web-7d-x1', 'ReplicaSet', 'web-7d', 'web'),
            owned('db-0', 'StatefulSet', 'db', 'db', { claim: 'ghost-data', path: '/var/lib/db' }),
            owned('nightly-28-x', 'Job', 'nightly-28', 'nightly'),
          ]));
        }
        if (s === 'sbom' || s === 'topology' || s === 'services-forbidden' || s === 'claim-unresolved' || s === 'platform-objects' || s === 'sbom-private') {
          return json(res, 200, list(PODDATA[decodeURIComponent(project)]?.[resource] ?? []));
        }
        return json(res, 200, list([]));
      }
      if (resource === 'services') {
        if (s === 'services-forbidden') return json(res, 403, status(403, 'services is forbidden'));
        if (s === 'topology' || s === 'claim-unresolved') return json(res, 200, list(SERVICES[decodeURIComponent(project)] ?? []));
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
