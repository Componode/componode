# @componode/agent

## 1.2.0

### Minor Changes

- 60b31e6: Agent-local OpenShift target registry (spec `106-openshift-agent-local-targets`,
  ADR-138 Amendment 11, ADR-116 Amendment 10):

  - An Agent-run OpenShift importer configuration can select a target ID
    (`scope.targetId`) instead of typing a cluster address. The Agent resolves it
    from its own read-only `${SECRETS_DIR}/openshift-targets.json` allowlist
    (`{ "version": 1, "targets": { "<id>": { "endpoint": "https://…" } } }`); the
    Hub validates only the ID's shape and never sees the address. An unknown ID or
    a missing or malformed registry fails the run or credential test with
    `TARGET_RESOLUTION_FAILED`.
  - The mandatory-target workspace policy no longer exempts Agent-run
    configurations: a typed address is refused with `TARGET_REQUIRED`, existing
    Agent-run typed-address configurations keep running and are flagged and counted
    with the Hub-run ones, and a Hub/Agent switch carrying a typed address is a new
    connection.
  - The OpenShift importer is version 1.8.0, so an Agent built before this change
    is refused at handshake; upgrade the Agent image. No wire-protocol change, no
    migration, no new endpoint or permission.

- e617918: New OpenShift importer (spec `097-openshift-importer`, ADR-138):

  - Inventories a Red Hat OpenShift cluster over its read-only REST API using a
    ServiceAccount token: the Cluster, Projects, Deployments, DeploymentConfigs
    (flagged deprecated), StatefulSets, DaemonSets, CronJobs, Routes and
    PersistentVolumeClaim metadata, with one aggregate Instance per workload.
    Secrets and ConfigMaps are never requested; TLS is always verified (optional
    private-CA credential), redirects are never followed.
  - Cluster identity is the ClusterVersion `clusterID` (falling back to
    `sourceKey`, then the canonical API URL), so changing the endpoint keeps the
    same Source. A forbidden inventory kind fails the run rather than retiring
    components; an unserved API group is treated as authoritatively empty.
  - New `OPENSHIFT` provider (migration 040), `projectInclude`/`projectExclude`
    globs, `includeSystemProjects`, `environmentLabel`/`environmentMap`, and
    auto-groups: one source group per cluster and one app group per Project.
  - New setup guide `docs/importers/openshift.md`, including a minimal list-only
    ClusterRole.

### Patch Changes

- af9cdf0: Hub-managed OpenShift targets (spec `104-openshift-hub-targets`, ADR-122
  Amendment 2, ADR-138 Amendment 9):

  - Administrators register OpenShift cluster API addresses under
    **Administration → OpenShift targets** (`/api/v1/openshift-targets`: list,
    create, view, edit label/description, enable, disable, test, delete). The
    Hub-managed registry gains a `kind` discriminator (`docker_targets.kind`,
    migration 041); Docker targets and their API are unchanged apart from an
    additive `kind` field.
  - An OpenShift importer configuration can select a target (`scope.targetId`)
    instead of carrying an `endpoint`; exactly one of the two is required.
    Existing configurations keep working with no migration, and Source identity
    is unchanged when a configuration moves between a typed address and a target.
  - The importer form gains a Hub-managed target picker; Agent-run OpenShift
    configurations keep their own endpoint and never use the Hub registry.
  - Manifest fields `targetKind` and `targetRefOptional` (core); importer-openshift
    1.7.0.

- Updated dependencies [21ba7da]
- Updated dependencies [60b31e6]
- Updated dependencies [af9cdf0]
- Updated dependencies [e617918]
- Updated dependencies [816b892]
- Updated dependencies [1110d6d]
- Updated dependencies [b4ab696]
- Updated dependencies [971af8d]
- Updated dependencies [b8559e9]
- Updated dependencies [cb86eb5]
- Updated dependencies [b24e028]
- Updated dependencies [f985d7e]
  - @componode/core@1.2.0
  - @componode/importer-openshift@1.2.0
  - @componode/importer-docker@1.0.2
  - @componode/importer-kubernetes@1.1.1
  - @componode/importer-web-url@1.2.0
  - @componode/importer-api-url@1.2.0
  - @componode/importer-alibaba-cloud@1.1.1
  - @componode/importer-aws@1.1.1
  - @componode/importer-azure@1.1.1
  - @componode/importer-github@1.1.1
  - @componode/importer-mcp-server@1.1.1
  - @componode/importer-sbom-file@1.0.2

## 1.1.0

### Minor Changes

- dc07ca0: Agent-managed credentials (spec `026-agent-managed-credentials`, ADR-117): `AGENT_MANAGED` credential rows hold secret references (`env`/`file`) resolved on the agent host — values never cross the hub-agent channel. Remote `credential.test` dispatch over the agent stream.
- dc07ca0: Agent operations observability (spec `028-agent-operations-observability`, ADR-116 Amendment 3, protocol v2): agent-side GET-only ops listener (`/healthz`, `/readyz`, `/metrics`), heartbeat `ops` snapshots surfaced as `reportedStatus`, and hub dispatch-wait/job-duration/last-contact metrics.
- b3c6eea: Import Agent foundation (spec `025-import-agents-foundation`, ADR-116): the hub can now reach private, egress-only networks — a `componode-agent` process inside the network discovers assets locally and connects out over a single authenticated WebSocket.

  - **Lifecycle API**: admins create, list, inspect, update, revoke, rotate, and delete Import Agents under `/api/v1/agents`. Creation/rotation return single-use enrollment material plus a copy-ready `docker run` command — tokens are stored hashed, shown once, and expire unused after 24h.
  - **Enrollment & stream**: `POST /agent/enroll` exchanges the token for a durable bearer credential; `GET /agent/stream` upgrades to WebSocket and enforces a lockstep `hello` handshake — protocol version and the exact importer name/version set must match or the stream rejects with `version_mismatch`/`importer_mismatch`.
  - **Presence & sessions**: agents report `CONNECTED`/`OFFLINE`/`NEVER_CONNECTED`; every stream lands an `agent_sessions` history row. Hub restart reconciles orphans; a second connection supersedes the first; `lastSeenAt` tracks the last accepted frame and a sweep closes stale sessions as `heartbeat_timeout`.
  - **UI**: Agents settings page lists agents with live status, last-seen, and capability counts; the detail page shows session history, revoke/rotate/delete lifecycle actions, and a show-once enrollment dialog with the install command.
  - **Agent runtime**: new `@componode/agent` package — enrolls over HTTP, persists the credential at `0600`, connects WSS with heartbeats and retry backoff, and fails closed (refuses non-loopback `http://`, honours `CA_BUNDLE`/proxy env vars, exits with distinct codes for credential/protocol/superseded terminal reasons). Ships as a non-root Alpine-based Docker image via `Dockerfile.agent`.
  - Job dispatch, remote import execution, and agent-managed credentials are intentionally deferred to specs 026/027.

- dc07ca0: Remote import execution (spec `027-remote-import-execution`, ADR-116 Amendment 2): importer configs bound to an agent run on that agent — `job.assign`/streamed asset batches/cancel frames, hub-owned capacity and dispatch timeouts (`AGENT_UNAVAILABLE`, `AGENT_INCOMPATIBLE`, `AGENT_LOST`).

### Patch Changes

- Updated dependencies [dc07ca0]
- Updated dependencies [dc07ca0]
- Updated dependencies [dc07ca0]
- Updated dependencies [4f7e358]
- Updated dependencies [5fc108c]
- Updated dependencies [5fc108c]
- Updated dependencies [f3ef2f2]
- Updated dependencies [dc07ca0]
- Updated dependencies [539a2b6]
- Updated dependencies [174ab5e]
- Updated dependencies [770154d]
- Updated dependencies [973dae2]
- Updated dependencies [b3c6eea]
- Updated dependencies [5fc108c]
- Updated dependencies [87879bf]
- Updated dependencies [dc07ca0]
- Updated dependencies [dc07ca0]
- Updated dependencies [7c96dc4]
- Updated dependencies [dc07ca0]
- Updated dependencies [dc07ca0]
- Updated dependencies [a33d4f0]
  - @componode/core@1.1.0
  - @componode/importer-alibaba-cloud@1.1.0
  - @componode/importer-github@1.1.0
  - @componode/importer-aws@1.1.0
  - @componode/importer-azure@1.1.0
  - @componode/importer-kubernetes@1.1.0
  - @componode/importer-web-url@1.1.0
  - @componode/importer-api-url@1.1.0
  - @componode/importer-mcp-server@1.1.0
  - @componode/importer-docker@1.0.1
  - @componode/importer-sbom-file@1.0.1
