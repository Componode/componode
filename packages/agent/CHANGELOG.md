# @componode/agent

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
