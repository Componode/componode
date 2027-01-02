# Proxmox VE Importer Research

> **Research tracking**
> - **Status:** `awaiting-grilling`
> - **Grilling:** `pending`
> - **Decisions:** none
> - **Implementation:** none
> - **Refreshed by:** [Proxmox UX refresh review](./proxmox_ux_refresh_review_research.md)
> - **Superseded by:** none
> - **Next action:** `grill`
> - **Last reviewed:** 2027-01-02
> - **Resolution:** Proposed Proxmox VE importer design only; the importer is absent from the current registry and no ADR or spec exists.

**Purpose:** Assess the Proxmox VE REST API as a source for a read-only
`proxmox` Componode importer, and propose its end-to-end design: catalog
mapping, identity, security, configuration, UX, documentation, testing and
delivery.

**Scope:** Research only — no code or schema changes. **Status: not grilled, not
ratified.** Every recommendation is a proposal; §14 lists the open decisions.
Reviewed 2027-01-02.

This document merges and replaces `proxmox-ve_importer_research.md` (reviewed
2026-11-25). Where the two differed, §2a records the choice.

---

## 1. Executive view

Proxmox VE is a good importer source and fills a gap: no current importer brings
in virtual machines or the hosts they run on. One call,
`GET /cluster/resources`, lists nodes, guests, storage and zones with their
status. The value to Componode is factual infrastructure: which VM or LXC
container exists, whether it is running, and where it runs.

Recommended first release:

- one component for the cluster, one `COMPUTE` component per node and per
  virtual machine, one `CONTAINER` component per LXC container;
- status from the guest's power state;
- `RUNS_ON` observed topology (ADR-136) from guest to node;
- Proxmox tags and pool as `details.topics`;
- a strict allowlist: guest configuration holds notes, SSH keys and cloud-init
  passwords;
- a `PROXMOX` Hub target kind, because management interfaces belong on private
  networks (§7).

What it cannot do: say what software runs **inside** a guest. Without the guest
agent, an API client sees a VM's hardware, not its purpose. Product links will
rest on names, tags and pools.

No SDK is needed; the importer uses `node:https`.

Imported capacity, placement and power state are **snapshots taken by a run**,
not monitoring. The UI must show how old they are and never present them as
live.

## 1a. Minimum supported Proxmox VE version

> **The importer supports Proxmox VE 9.0 and later. 8.x and earlier are not
> supported.**

| | |
| --- | --- |
| **Minimum** | **9.0** |
| **Run-tested** | 9.2.32 only |
| **Why** | Proxmox lists 8.x as end of life since mid-2026 ([FAQ](https://pve.proxmox.com/wiki/FAQ): August; [upgrade guide](https://pve.proxmox.com/wiki/Upgrade_from_8_to_9): July). 9.0 also removed `VM.Monitor` and moved HA groups to rules ([Roadmap](https://pve.proxmox.com/wiki/Roadmap)), so 8.x would need a second permission recipe |
| **Release gate** | Run against a real 9.0.x cluster. If the `VM.GuestAgent.Audit` privilege or any §3 endpoint differs, raise the minimum |

**Enforcement** is exact: `GET /version` is the first call, and a major version
below 9 fails the run with "Proxmox VE 9.0 or later is required".

The API is kept compatible within a major release
([API](https://pve.proxmox.com/wiki/Proxmox_VE_API)), so a new major needs a
fresh check. The importer accepts newer majors and reports a warning.

## 1b. Fit with Componode objectives

| Componode needs | Proxmox API supplies | Fit |
| --- | --- | --- |
| Component inventory | Every node, guest and storage the token may see | Good |
| Operational status | Running or stopped, per guest and node | Good (power state, not service health) |
| Environment per instance | Nothing; set in config, optionally mapped from tags | Operator input |
| Placement | Guest → node, storage and network | Good, as observed topology |
| Component dependencies | Nothing causal | **None** |
| Product health (ADR-112) | Follows from status (see below) | Needs care |
| Product suggestions (ADR-113) | Guest name, tags, pool | Good if the team names and tags guests |
| Ownership (Team, Person) | Pool membership at best | Weak |
| Package inventory (BOM) | Proxmox's own key packages on each node (`apt/versions`). Nothing for guests | Weak |

**Health.** A powered-off VM is still real inventory, so stopped guests are
imported (`includeStopped: true`) and read `STOPPED`. A Product depending on one
then reads `STOPPED`, which is accurate. Excluding them would retire a component
every time somebody shut a VM down.

## 2. Method and evidence levels

| Tag | Meaning |
| --- | --- |
| **[I]** | Observed on a local test cluster: Proxmox VE 9.2.32, 3 nodes, 2 running QEMU VMs, 1 stopped LXC container |
| **[S]** | Read from that cluster's own API schema (`/pve-docs/api-viewer/apidoc.js`, 462 paths) |
| **[D]** | Official Proxmox documentation (§16) |
| **[R]** | This repository's source or ADRs |
| **[A]** | Assumption from general knowledge — **not verified** |

**Verification runs (2027-01-01).** The first used `GET` requests only, on a
cluster with no tags, pools or guest agent settings. In the second, approved by
its owner, test data was added: two pools, tags on all three guests, and the
agent option on both VMs, left pending. Nothing was restarted.

Still unverified: templates, a running guest agent, SDN, HA, snapshots, backups,
shared storage and an offline node. No host names, addresses or identifiers from
the cluster appear in this document.

## 2a. Choices made when merging the two documents

| Topic | Earlier document | Chosen | Why |
| --- | --- | --- | --- |
| Private networks | Agent-bound target, likely Agent-only | Hub-managed `PROXMOX` target, Agent optional | ADR-139 now provides Hub targets; Agent-only burdens every user |
| Cluster category | `COMPUTE` or source-only | `COMPUTE` component | `CONTAINER_ORCHESTRATION` is described as Deployments and ReplicaSets [R]; the component also anchors the cluster group |
| VMID reuse | Open question | Tag, else `vmid` plus a discriminator (§5, §13a.2) | `vmid` alone can hand Product links to a new guest |
| Unknown status | Keep the raw value, map conservatively | Both: `ERROR`, raw value in `rawConfig` | Fails closed and stays diagnosable |
| Pools | Metadata and suggested tags | Also auto-groups | A Product can depend on a pool group |
| Client | Maintained library or narrow client | Narrow `node:https` client | Exact path allowlist, no new dependency |
| Guide name | `proxmox-ve.md` | `proxmox.md` | Matches the importer name |
| Provider taxonomy | Broad landscape | Kept as §4.5; only `PROXMOX` added now | A value without an importer is dead UI |

## 3. Proxmox API facts

### 3.1 Access

| Topic | Fact |
| --- | --- |
| Base path | `https://<node>:8006/api2/json`; any cluster node answers [D][I] |
| Auth | `Authorization: PVEAPIToken=USER@REALM!TOKENID=SECRET` [D][I]. No CSRF token for token auth [D] |
| Privilege separation | Default for new tokens: effective rights are the **intersection** of user and token rights [D] |
| Expiry | Optional; `GET /access/users/{user}/token/{id}` returns `expire` and `privsep` [I] |
| Pagination | None observed; lists are returned whole [S][I] |
| Rate limit | None documented [D] |
| Errors | `401` bad token; `400` unknown parameter; `501` unknown path; `500` with a message for a missing guest, an unknown node or no guest agent [I] |
| Unauthenticated | `401`, `/version` included [I] |
| TLS | Nodes use the cluster's own CA unless a public certificate is installed. The test cluster had a public one [I] |

### 3.2 Read endpoints

| Endpoint | Privilege [S] | Use |
| --- | --- | --- |
| `GET /version` | any user | Version gate |
| `GET /access/permissions` | own token | **Preflight** (§5) |
| `GET /cluster/resources` | any user; **results filtered by privilege** | **Primary inventory** |
| `GET /cluster/status` | `Sys.Audit` on `/` | Cluster name, nodes, quorum |
| `GET /nodes/{node}/certificates/info` | any user | Cluster identity (§5) |
| `GET /nodes/{node}/{qemu\|lxc}/{vmid}/config?current=1` | `VM.Audit` | Tags, OS type, disks, NICs, UUID |
| `GET /nodes/{node}/lxc/{vmid}/interfaces` | `VM.Audit` | Addresses (opt-in); `null` when stopped [I] |
| `GET /nodes/{node}/qemu/{vmid}/agent/get-osinfo` | `VM.GuestAgent.Audit` | Guest OS (opt-in) |
| `GET /nodes/{node}/qemu/{vmid}/agent/network-get-interfaces` | `VM.GuestAgent.Audit` | Addresses (opt-in) |
| `GET /nodes/{node}/status` | `Sys.Audit` | Node version |
| `GET /nodes/{node}/apt/versions` | `Sys.Audit` | Node packages (later) |
| `GET /cluster/sdn/vnets`, `/cluster/ha/resources`, `/pools` | `SDN.Audit`, `Sys.Audit`, `Pool.Audit` | Later; empty on the test cluster |

The built-in `PVEAuditor` role holds `Datastore.Audit`, `Mapping.Audit`,
`Pool.Audit`, `SDN.Audit`, `Sys.Audit`, `VM.Audit` and `VM.GuestAgent.Audit`
[I] — every privilege above, and no write privilege.

### 3.3 What `cluster/resources` returns [I]

| Type | Fields used | Not present |
| --- | --- | --- |
| `node` | `node`, `status`, `maxcpu`, `maxmem`, `maxdisk` | version |
| `qemu`, `lxc` | `vmid`, `name`, `node`, `status`, `template`, `maxcpu`, `maxmem`, `maxdisk`; `tags` and `pool` when set [S] | OS type, NICs, UUID — need `config` |
| `storage` | `storage`, `node`, `plugintype`, `shared`, `status` | — |
| `network` | SDN zones, one per node | bridges |

Volatile counters (`cpu`, `mem`, `uptime`, `netin` and so on) are metrics, not
catalog data, and are not stored.

### 3.4 Behaviour and traps

| # | Observation | Consequence |
| --- | --- | --- |
| 1 | Lists silently omit what the token may not see [S] | A narrowed permission looks like deletion and would retire components. Preflight required |
| 2 | A token with `privsep=1` can still hold every privilege [I] | "Privilege separation" is not the same as least privilege |
| 3 | `config` needs the guest's current node in the path; a wrong one gives `500` "does not exist" [I] | Take the node from `cluster/resources`; retry once if the guest migrated |
| 4 | A missing guest agent is `500` "No QEMU guest agent configured" [I] | Expected state, not a failure |
| 5 | `/cluster/ha/groups` returns `500` on 9.x [I] | Do not call it |
| 6 | Each node answers for its own guests; one lists none [I] | Use the cluster-wide list |
| 7 | QEMU config has `smbios1` `uuid` and `meta` (`ctime`); LXC has neither [I] | Affects identity (§5) |
| 8 | Some `GET` routes are not harmless: guest-agent `file-read` returns file contents [S][A] | Allowlist exact paths, not "any GET" |
| 9 | `tags` comes back as one `;`-separated string, in alphabetical order, from both `cluster/resources` and `config` | Split on `;`; order carries no meaning |
| 10 | `cluster/resources` carries `pool`; guest `config` does not | Take pool membership from the list |
| 11 | `GET config` returns **pending** values by default: an agent option not yet applied reads as set. `?current=1` returns the running ones | Always send `current=1`, or the catalog describes hardware the guest does not have yet |
| 12 | While the agent option is pending, agent calls still fail with "No QEMU guest agent configured" | Same handling as no agent |
| 13 | New tags appear in `/cluster/options` `allowed-tags` | Not needed by the importer |

## 4. Catalog mapping

### 4.1 Components

| Proxmox object | Category | `resourceType` | Phase |
| --- | --- | --- | --- |
| Cluster (or standalone node) | `COMPUTE` | `cluster` | 1 |
| Node | `COMPUTE` | `node` | 1 |
| QEMU VM | `COMPUTE` | `qemu` | 1 |
| LXC container | `CONTAINER` | `lxc` | 1 |
| Storage | `STORAGE` | `storage` | 2, opt-in |
| SDN VNet, Linux bridge | `NETWORK` | `vnet`, `bridge` | 2, opt-in |

Resource types are unprefixed, as in the Docker and OpenShift importers; the
provider already says `PROXMOX`. Templates are skipped unless `includeTemplates`. Provider: a new `PROXMOX` value.
Storage is keyed by name when `shared`, otherwise by node and name.

Snapshots, backup files, disks and templates do not become components without a
separate value case. Pools become groups, not components.

### 4.2 Instances and status

One instance per component, in the configured environment.

| Condition | Instance status |
| --- | --- |
| guest or node `running` / `online` | `RUNNING` |
| guest `stopped`, `paused` or `suspended` | `STOPPED` |
| node `offline`, guest or node `unknown`, any other value | `ERROR` |
| HA-managed guest with an error `hastate` [S] | `ERROR` |

A status must **always** be reported: the core writes `RUNNING` when it is
absent [R]. Unknown values fail closed, as in the Docker importer, and the raw
value is kept in the instance's `rawConfig`.

`paused` needs `status/current` (`qmpstatus`, present on running test VMs [I]);
`cluster/resources` alone may say `running` [A].

`environment` is the configured default, `OTHER` unless set, as in Docker and
OpenShift [R]. An optional `environmentMap` maps a tag to an environment (for
example `dev` → `DEVELOPMENT`).

### 4.3 Details allowlist

| Asset | Keys |
| --- | --- |
| Guest | `vmid`, `type`, `node`, `template`, `cores`, `memoryBytes`, `diskBytes`, `osType`, `topics`, `pool`, `onboot`, `haState`, `smbiosUuid`, `bridges` (`{name, vlanTag}`), `storages` (names), `capabilities` |
| Guest, opt-in | `ipAddresses`, `guestOs` (`id`, `versionId`) |
| Node | `pveVersion`, `cores`, `memoryBytes`, `capabilities` |
| Cluster | `nodeCount`, `guestCount`, `quorate`, `pveVersion` |

Never stored: `description` (notes), `cipassword`, `sshkeys`, `ciuser`,
`ipconfig*`, `args`, raw `lxc.*` lines, LXC `env` and `entrypoint` (application
containers carry secrets there [S]), `hookscript`, MAC addresses, serial
numbers, node addresses from `cluster/status` and `nodes/{node}/network`.

`topics` holds the guest's tags, following the
[tag research](./importer-tags-product-suggestions_research.md). Proxmox tags
cannot contain `:`, so naming a product uses `componode-product-<slug>`. The pool
is also added to `topics` as `app:<pool>`, if decision Q7 accepts it.

### 4.4 Relations

No `DEPENDS_ON` edges: Proxmox knows placement, not dependency. Placement is
ADR-136 observed topology, opt-in through `importObservedTopology`:

| Relation | From → to | Phase |
| --- | --- | --- |
| `RUNS_ON` | guest instance → node component | 1 |
| `MOUNTS` | guest instance → storage (`destination`: `scsi0`, `rootfs`, `mp0`) | 2 |
| `ATTACHED_TO` | guest instance → VNet or bridge | 2 |

This fits well: targets are in the same run and Source, and migration is a plain
replacement of the claim. A guest whose target cannot be resolved omits the field,
which preserves prior claims. Topology never affects Product health.

### 4.5 Provider taxonomy

Proxmox needs a new `PROXMOX` provider value, with its database constraint and
provider filters. Related platforms, for later importers:

| Family | Products (candidate providers) | Modelling note |
| --- | --- | --- |
| Hypervisor / VM | Proxmox VE, VMware vSphere, Hyper-V, XenServer, Nutanix AHV, XCP-ng | Hosts and VMs are `COMPUTE` |
| Container engines | Docker, Podman | Keep engine providers distinct |
| Orchestration | Kubernetes, OpenShift (including OpenShift Virtualization VMs) | VMs stay `COMPUTE` |
| Fleet management | Rancher | A management plane; avoid importing the same object twice |
| Private cloud | OpenStack | A control plane over several hypervisors, not a hypervisor |

Rules:

- Add a provider value only when an importer or real catalog source needs it.
- Add no `HYPERVISOR` category. Existing categories and provider-native
  `resourceType` values cover these platforms.
- Where two importers can report one real object, define identity and
  deduplication explicitly; provider labels do not merge them.
- ADR-013 lists `PODMAN`, which the core constant lacks [R]. Reconcile that
  before widening the list.

## 5. Identity and reconciliation

**Source identity.** In order:

1. `scope.sourceKey` when set;
2. the cluster CA's unit identifier: `pve-root-ca.pem`, `OU=<uuid>` in the
   issuer. All three test nodes returned the same value [I]. It survives
   address changes and node replacement, and changes if the CA is rebuilt [A].

No URL fallback: if the certificate list cannot be read, the run fails. Identity
never uses the display name, importer config id, endpoint or credential, so a
changed route or token does not split the Source.

| Asset | `externalId` |
| --- | --- |
| Cluster | `{cluster}::cluster` |
| Node | `{cluster}::node:{name}` |
| QEMU VM | `{cluster}::qemu:{vmid}:{smbiosUuid}` |
| LXC | `{cluster}::lxc:{vmid}` |

The node is **not** part of a guest's id, so migration keeps the component.

Instance ids are the component id plus `:instance`, so a migration never
replaces the instance.

**VMID reuse.** Proxmox offers the next free VMID, so a deleted guest's number is
likely to be used again [A]. With `vmid` alone, a new VM would inherit the old
one's Product links. The SMBIOS UUID prevents that for VMs. LXC has no
equivalent; §13a.2 proposes one (Q6).

**Preflight.** Before listing, read `/access/permissions`. Require `VM.Audit`
and `Sys.Audit` on `/`, else fail the run. The response also lists each path with
its own entry, such as `/vms/{vmid}` [I], so fail too when any `/vms` or `/pool`
path lacks `VM.Audit`.

**Completeness.** An empty cluster still reports its Source identity before the
first yield, and a failed or partial list is never treated as empty. Any failed
list or `config` call fails the run, with one case
still to design. On an offline node, guests are expected to stay listed while
their `config` cannot be read [A]. A VM's id needs the UUID from `config`, so the
list data alone cannot identify it. Failing the run is safe but blocks all
imports while a node is down; the alternative is for the core to preserve the
memberships of that node's guests, which it cannot do today (Q8).

## 6. Data minimisation and security

| Risk | Control |
| --- | --- |
| Secrets in guest configuration | Allowlist (§4.3); never persist a raw `config` |
| Token with write rights | Recommend `PVEAuditor`. Warn at credential test when the token holds `*.Allocate`, `*.Modify` or `VM.PowerMgmt` |
| Accidental write | Client issues `GET` only, from an exact path allowlist; tests assert it |
| Guest execution and file access | Never call `agent/exec` or `agent/file-read` |
| Redirect leaks the token | Do not follow redirects |
| TLS | Verify always. Private CA through `caCert`. No skip-verify option |
| Logs | Endpoint and status only; no bodies, headers or token (ADR-090) |
| Internal topology | Addresses are opt-in and off by default; MACs never |
| Load on the cluster | One `config` call per guest: bound concurrency, request budget, timeouts |

Least-privilege setup for the guide [D]:

```sh
pveum user add componode@pve
pveum acl modify / -user componode@pve -role PVEAuditor
pveum user token add componode@pve importer -privsep 1
pveum acl modify / -token 'componode@pve!importer' -role PVEAuditor
```

Both ACL lines are needed: a separated token gets the intersection. The sequence
is assembled from documented commands and has **not been run**.

## 7. Connectivity

`urlSafetyError` [R] rejects `localhost`, `.local` and private or link-local IP
**literals**. It does not resolve DNS, so a host name that resolves to a private
address is accepted today. A Proxmox node addressed by IP is refused; the same
node addressed by name is not.

| Option | Verdict |
| --- | --- |
| A. Typed `https` URL only | Works by name, not by IP; relies on a known limit of the guard |
| **B. Typed URL or Hub-managed `PROXMOX` target (ADR-139)** | **Recommended.** An administrator registers private addresses |
| C. Agent only | Forces an Import Agent on every user |

ADR-106 records this as a residual risk (DNS rebinding) and advises restricting
container egress. It applies to other importers too. This design offers targets
for private addresses so it does not depend on that limit.

Design: `https` only (Proxmox serves nothing else on 8006); the target profile
accepts one or more node URLs, tried in order, so one node being down does not
stop imports; `testRequiresConfig: true`; Agent runs use
`${SECRETS_DIR}/proxmox-targets.json`.

## 8. Proposed contract

### 8.1 Manifest

```ts
export const manifest = {
  name: "proxmox",
  label: "Proxmox VE",
  description: "Import Proxmox VE nodes, virtual machines and containers.",
  version: "1.0.0",
  implPath: "@componode/importer-proxmox/importer",
  reportsSourceIdentity: true,
  autoGroups: "source" as const,
  configSchema: proxmoxConfigSchema,
  targetRefKey: "targetId",
  targetKind: "PROXMOX" as const,
  targetRefOptional: true,
  targetAlternativeKey: "baseUrl",
  targetProfileSchema: proxmoxTargetProfileSchema,
  secrets: [
    { key: "tokenId", label: "API token ID (user@realm!name)", required: true },
    { key: "tokenSecret", label: "API token secret", required: true },
    { key: "caCert", label: "Cluster CA certificate (PEM)", required: false },
  ],
};
```

### 8.2 Configuration

| Field | Default | Effect |
| --- | --- | --- |
| `baseUrl` / `targetId` | — | Exactly one |
| `sourceKey` | — | Pins Source identity |
| `publicUrl` | base URL | "Open in Proxmox" links only; never requested |
| `environment` | `OTHER` | Default environment |
| `environmentMap` | — | Tag → environment map |
| `autoGroup` | `true` | Maintain the source and pool groups |
| `includeStopped` | `true` | Import powered-off guests |
| `includeTemplates` | `false` | Import templates |
| `includeTags` / `excludeTags` | `[]` | Guest filter; exclusion wins |
| `includePools` / `excludePools` | `[]` | Guest filter |
| `includeIpAddresses` | `false` | Store guest addresses |
| `includeGuestOs` | `false` | Ask the guest agent for OS details |
| `importObservedTopology` | `false` | Record placement |

### 8.3 Credential test

`testSecrets`: `GET /version`, then `GET /access/permissions`.

| Result | Message |
| --- | --- |
| ok | Version, and a warning if the token can write |
| 401 | Token id or secret rejected, or expired |
| missing `VM.Audit` / `Sys.Audit` on `/` | Grant `PVEAuditor` on `/` to both user and token |
| version < 9 | Proxmox VE 9.0 or later is required |
| TLS error | Add the cluster CA (`/etc/pve/pve-root-ca.pem`) |
| DNS, timeout | Cannot reach the node (category only) |

### 8.4 Run outline

```text
resolve URL → version → permission preflight
cluster CA identity → reportSourceIdentity
cluster/status, cluster/resources
for each guest (bounded concurrency): config?current=1, status/current for running VMs
                                      [+ interfaces / agent]
yield nodes → guests (with RUNS_ON) → cluster
```

Topology targets resolve anywhere within the run, so yield order does not
matter. No new Componode endpoints.

## 9. UX

**Setup:** create the read-only token in Proxmox → Componode credential → (private
network: Admin → Targets → Proxmox VE) → Importers → Proxmox VE → Test → Save →
Run.

**Form copy:** "Use a token with the PVEAuditor role." Next to `includeStopped`:
"Turning this off retires powered-off guests on the next run."

**Component detail:** a guest panel showing type, node, cores, memory, disk, OS,
tags, pool, bridges and VLANs, "Open in Proxmox" (`safeUrl`); the existing
Topology tab shows placement.

**States:** no guests; token lacks rights; node offline; guest agent absent
(neutral, not an error).

## 10. Implementation surface

| Area | Change |
| --- | --- |
| `packages/importer-proxmox` | New: manifest, config, target profile, client, mapping, topology, importer, tests, changeset |
| `packages/core` | `IMPORTER_PACKAGES`; `PROXMOX` in providers and `HUB_TARGET_KINDS` |
| `packages/backend` | Dependency; CHECK-widening migration(s); source-group strategy |
| `packages/agent`, `Dockerfile`, `Dockerfile.agent` | Dependency and `COPY` lines |
| `packages/frontend` | Provider metadata and mark, guest panel |
| `playwright/` | `mocks/proxmox`, compose service, tests (§12) |
| ADRs | New ADR; amendments to ADR-013, ADR-065, ADR-129; confirm ADR-136 needs none |

ADR numbers and spec numbers are shared with the
[n8n proposal](./n8n-importer_research.md); whichever is specified first takes
the next free one.

## 11. Documentation plan

`docs/importers/proxmox.md` (required): what is imported; creating the user,
token and ACLs; CA certificate; targets; every secret and config field; which
sections degrade without which privilege; what is never read; VMID reuse;
retirement behaviour; the limits in §13a.5; troubleshooting (hidden guests, IP address refused, TLS
errors, offline node, guest agent absent). State the minimum version at the top.

| Surface | Change |
| --- | --- |
| `docs/importers/index.md`, `docs-site/.vitepress/config.ts` | Entry and sidebar |
| `docs/architecture.md` | Importer label (`docs:oracle:check`) |
| `docs/using-the-catalog.md` | Guest panel and placement, if new concepts appear |
| `docs/credentials-and-access.md` | Token id and secret |
| `docs/deployment.md`, `docs/import-agents.md` | `${SECRETS_DIR}/proxmox-targets.json` |
| `docs/quickstart.md` | Check whether the import overview should name Proxmox |
| `docs/openapi.yaml`, `docs/api.md` | Provider and target kind enumerations |
| `docs/roadmap.md`, `README.md`, `AGENTS.md` | Feature entry; importer counts and list |
| `researches/ux-rewrite-gaps.md` | Any capability the UX needs and the backend lacks |
| Changeset | Names `"componode"` |

Regenerate with `docs:importers`, `docs:api` and `docs:schema`; the
documentation impact gate runs their `:check` variants, `docs:oracle:check` and
`docs:sidebar:check`.

## 12. Testing

### 12.1 Unit

- Every asset passes `validateDiscoveredAsset`.
- Status table; version gate; permission preflight failure.
- Identity: migration and rename keep the id; reused VMID with a new UUID does
  not.
- An empty cluster reports its Source identity and completes.
- Redaction canaries in notes, `cipassword`, `sshkeys`, `args`, `lxc.*`.
- Only allowlisted `GET` paths; redirects refused; `AbortSignal` honoured.
- Every reliability row in §13a.2: a status is always set, an unnamed guest
  validates, a per-guest ACL and a lost quorum fail the run, LXC recreation gets a
  new id, the override tag merges two environments.
- Backup coverage and pool groups, including a run where backup data is denied.
- A failed `config` call fails the run; a missing guest agent does not.
- Topology: `RUNS_ON` only with the opt-in; unresolved target omits the field.

Also required:

- Backend integration: a run persists components, a second run retires an absent
  guest, topology claims are written and replaced.
- Hub target kind: tests modelled on `hub-targets-fixture-kind.test.ts` and
  `hub-targets-pages.test.tsx`.
- Frontend unit tests for the guest panel and provider metadata.
- `pnpm build` and `pnpm typecheck`.

### 12.2 Mock Proxmox API

`playwright/mocks/proxmox/server.ts`, on the OpenShift mock pattern [R]: HTTPS on
8006 with a workload-CA certificate, control port 9444, request log without
headers. It requires the token header, answers `501` for unknown paths and `405`
for non-`GET`, and **filters lists by the scenario's privileges**.

Baseline: 2 nodes; running VM, stopped VM, running LXC, template; tags, pools, a
shared and a local storage; canaries in notes and cloud-init fields.

| Scenario | Expected |
| --- | --- |
| `baseline` | Inventory, status, topology |
| `migrated` | Same component, new `RUNS_ON` |
| `renamed` | Same component, new name |
| `empty` | Source registered, run completes |
| `guest-removed` | Retired |
| `vmid-reused` | Old retired, new component created |
| `partial-privileges` | Preflight fails; nothing retired |
| `unauthorized` | Run fails; inventory intact |
| `node-offline` | Per Q8 |
| `config-fails` | Run fails; nothing retired |
| `no-agent` | Completes |
| `hidden-guest-acl` | Preflight fails; nothing retired |
| `no-quorum` | Run fails; nothing retired |
| `lxc-recreated` | Old retired, new component created |
| `backup-denied` | Completes with a marker |
| `too-old` | Version message |
| `redirect` | Refused; token not received |

Playwright specs: `proxmox-inventory`, `proxmox-failures`, `proxmox-targets`,
`proxmox-redaction`. Add `proxmox` to `validate-coverage.ts` with its own mock
branch.

**Wiring:**

- `playwright/compose.test.yml`: `mock-proxmox`, and a `depends_on` on
  `mock-control`.
- `mocks/control/server.ts`: add it to `TARGETS`.
- `scripts/private-material.ts`: its certificate.
- `scripts/validate-coverage.ts`: add `proxmox` to `IMPLEMENTED` with its own
  mock branch.
- `coverage-matrix.md` and `registry-coverage.spec.ts`.

The suite runs with `pnpm e2e` in `playwright/`, and must pass before the PR.
Test branches do not change `packages/**`; defects become issues.

### 12.3 Real cluster, still to verify

1. A `PVEAuditor` token made with the §6 commands.
2. A 9.0.x cluster (release gate).
3. `config?current=1` against a guest with pending hardware changes, and a tag
   containing `:` to confirm it is refused.
4. An offline node.
5. A guest with the agent; paused and suspended guests; templates; SDN; HA;
   shared storage.
6. Run time with hundreds of guests.
7. Node rename or replacement, a rebuilt cluster CA and shared storage, before
   identity is ratified.

Do not copy Proxmox's API schema into this repository: Proxmox VE is AGPL-3.0.

## 13. Delivery phases

| Phase | Content |
| --- | --- |
| 1 | Cluster, nodes, guests, status, tags, `RUNS_ON`, typed URL and target, docs, and everything in §13a.2 and §13a.4 marked phase 1 |
| 2 | Storage and networks, `MOUNTS`, `ATTACHED_TO`, guest agent data |
| 3 | Node packages as BOM; storage content |
| 4 | Linking guests to Docker, Kubernetes or OpenShift components running inside them |

Phase 4 is the largest source of value and needs a core design: topology resolves
only within one Source [R].

## 13a. Reliability and value, with the Docker importer as baseline

### 13a.1 What makes the Docker importer valuable [R]

It reports a stable workload identity that survives recreation, health-aware
status, bounded runtime facts, networks and volumes, placement, automatic
groups per source and per Compose project, SBOMs with declared dependencies, and
several ways to connect.

| Docker capability | Proxmox equivalent | Verdict |
| --- | --- | --- |
| Identity survives recreation (Compose service) | SMBIOS UUID for VMs; none for LXC | **Weaker** (§13a.2) |
| `componode.component-id` override | A `componode-component-<id>` tag | Add, phase 1 |
| Status includes health checks and OOM kills | Power state, `qmpstatus`, `hastate` | Weaker: says nothing about the service inside |
| Restart policy, limits, ports, mounts | Cores, memory, `onboot`, disks, bridges | Comparable, except ports |
| Source group and Compose-project groups | Cluster group and **pool groups** | Add, phase 1 |
| Networks, volumes, observed topology | Bridges, VNets, storage, `RUNS_ON` | Comparable from phase 2 |
| Swarm nodes and services | Cluster, nodes, guests, HA | Comparable |
| Image SBOM and declared dependencies | None for guests | **Missing** (§13a.5) |
| Per-item degradation of optional data | Same pattern, with capability markers | Add, phase 1 |
| Socket, TCP, SSH, context | HTTPS with a token | Enough |

### 13a.2 Reliability: ways the proposal could corrupt the catalog

Each comes from core behaviour [R] or an observation.

| # | Failure | Cause | Fix | Phase |
| --- | --- | --- | --- | --- |
| R1 | An unreachable guest reads `RUNNING` | An absent status is written as `RUNNING` | Always report one (§4.2) | 1 |
| R2 | A guest is retired because one field was bad | The core records a validation error, skips the asset, completes the run and then retires what it did not see | Validate every asset before yielding and fail the run, as Docker does | 1 |
| R3 | An unnamed guest is that bad field | `name` is optional in Proxmox [A]; an asset name must not be empty | Fall back to `vm-{vmid}` or `ct-{vmid}` | 1 |
| R4 | Guests hidden by a per-guest ACL are retired | Lists omit them silently | Check every permission path (§5) | 1 |
| R5 | A pool filter retires everything | Without `Pool.Audit`, `pool` may be absent [A] | Require `Pool.Audit` when a pool filter is set | 1 |
| R6 | Stale data from a node cut off from the cluster | A node without quorum still answers [A] | Fail the run when `quorate` is false | 1 |
| R7 | A deleted container's links pass to a new one with the same VMID | LXC has no UUID | See below | 1 |
| R8 | One unreachable API node stops imports | Single URL | Try each URL in the target profile | 1 |
| R9 | A large or hostile cluster exhausts the run | One or two calls per guest | Copy the OpenShift client's limits: timeout, response size, request budget [R] | 1 |
| R10 | An optional call fails the whole run | Agent, interfaces, backup data | Record a capability marker and keep prior data; only identity and inventory fail the run | 1 |
| R11 | One offline node blocks all imports | The core cannot keep memberships for assets it was not given | A core "still present, not refreshed" signal (Q8) | Core change |

**R7.** Three options, none exact:

| Option | Survives | Breaks when |
| --- | --- | --- |
| `vmid` only (current) | Anything | The number is reused |
| `vmid` plus a hash of the `net0` MAC | Rename, migration | The NIC is replaced, which retires and recreates the component |
| `componode-component-<id>` tag | Recreation too | The tag is not set |

Recommended: the tag when present, otherwise `vmid` plus the MAC hash. That MAC
behaviour across clone, restore and recreation is assumed [A] and must be tested
before it is ratified.

The same tag also lets one application running as a development and a production
VM be **one component with two instances** (ADR-014), which vmid-based identity
cannot express. It would share Docker's `workload:{id}` namespace on purpose.

### 13a.3 Trusting a run

- Take identity, permissions, quorum and the inventory list before yielding
  anything.
- Report progress phases, and count guests with degraded optional data on the
  cluster component, so a completed run shows what it could not read.
- Filters retire what they exclude. The form and guide must say so.

### 13a.4 Value: what would make it as useful as Docker

Ordered by value for effort.

| # | Enhancement | What the user gets | Source | Change | Phase |
| --- | --- | --- | --- | --- | --- |
| V1 | Cluster group and one group per pool | A product can depend on a pool group (ADR-110) and derive health from its VMs | `pool` in `cluster/resources` [I] | A `proxmox` entry in `source-group-service.ts` | 1 |
| V2 | Override tag | Stable links, multi-environment components | Tags [I] | Importer only | 1 |
| V3 | **Backup coverage** | "Which guests under this product have no backup job?" | `/cluster/backup-info/not-backed-up`, `Sys.Audit`; answered on the test cluster and listed all three guests [I] | `details.backupCovered`; a UI badge | 1 |
| V4 | HA state and `onboot` | Which guests are meant to stay up | `hastate` [S], config [I] | Importer only | 1 |
| V5 | Guest OS and addresses | OS inventory; matching against other sources | Config `ostype` [I]; agent `get-osinfo`, `network-get-interfaces` [S] | Opt-in | 2 |
| V6 | Pool as a suggestion signal | Better product suggestions without tags | `details.pool` | Extend the namespace signal, today Kubernetes only [R] | 2 |
| V7 | Node software versions | Which hosts run an old Proxmox | `pveversion`, `apt/versions` [I] | Details first; BOM needs a new evidence source | 3 |
| V8 | Host relation to Docker or Kubernetes | "This engine runs in this VM", the chain from product to hardware | Names or addresses match across Sources | Core change: a suggestion a human accepts | 4 |

V3 and V1 give Proxmox value Docker does not have. V8 is the largest gain and
the largest design.

### 13a.5 Limits to state plainly

- **Guest software is invisible.** No read-only call lists packages in a VM or
  container. `agent/exec` and `agent/file-read` could, and stay forbidden
  (§6). Software inventory comes from running the Docker importer or agent, or
  from SBOM files.
- **Node packages are partial.** `apt/versions` covers "important Proxmox
  packages" only [S], not the operating system.
- **OCI application containers** (technology preview [D]) expose `entrypoint`
  and `env`, but the config schema has no image reference [S], so no SBOM lookup.
- **No dependencies.** Nothing says one guest calls another.

### 13a.6 Improvements to shared code

Importers cannot import each other (ADR-065), so these belong in `core` and
would serve Docker and OpenShift too: tag or label to environment mapping,
bounded concurrency, and a hardened read-only HTTPS client. Move them when the
second caller is written, not before.

---

## 14. Open decisions for grilling

**For the grilling and ADR sessions:** §11 (documentation) and §12 (testing)
are part of the scope to settle. An ADR or spec that drops an item should say why.

| # | Question | Recommendation | Against |
| --- | --- | --- | --- |
| Q1 | Minimum version? | 9.0 | Many installs may still run 8.x |
| Q2 | Hub target, typed URL, or Agent? | URL or target | More admin surface |
| Q3 | LXC as `CONTAINER` or `COMPUTE`? | `CONTAINER` | LXC is often used like a VM |
| Q4 | Cluster as a `COMPUTE` component, or only the Source? | `COMPUTE` component | Adds a component that is not a machine |
| Q5 | Import stopped guests by default? | Yes (§1b) | Unused VMs make Products read `STOPPED` |
| Q6 | LXC identity (§13a.2 R7)? | Override tag, else `vmid` plus MAC hash | A replaced NIC recreates the component |
| Q7 | Pool as the tag `app:<pool>`? | Yes | Pools are often used for access control |
| Q8 | Offline node: fail the run, or teach the core to preserve its guests? | Fail the run in phase 1 | One node down blocks all imports |
| Q9 | Warn or refuse a token with write rights? | Warn | Refusing enforces least privilege |
| Q10 | Is ADR-106's residual DNS risk still acceptable for a token-bearing importer? | Yes | A typed name can reach a private host |
| Q11 | Share Docker's `workload:{id}` namespace for the override tag? | Yes | A copied tag merges unrelated guests |
| Q12 | Backup coverage in phase 1? | Yes | One more endpoint and UI element |
| Q13 | Pool groups in phase 1? | Yes | Touches the backend, not only the importer |

## 15. Risks

- **Thin test data:** three guests; much of §4 still rests on the schema.
- **Silent permission filtering** is the main data-loss risk (§3.4).
- **Identity** depends on a certificate field and, for LXC, on a reusable number.
- **One call per guest** grows linearly with cluster size.
- **ADR conflicts:** none found; ADR-136 fits as written.

## 16. Sources

Read 2027-01-01:

- <https://pve.proxmox.com/wiki/Proxmox_VE_API>
- <https://pve.proxmox.com/pve-docs/chapter-pveum.html>
- <https://pve.proxmox.com/wiki/FAQ>
- <https://pve.proxmox.com/wiki/Roadmap>
- <https://pve.proxmox.com/wiki/Upgrade_from_8_to_9>
- <https://pve.proxmox.com/pve-docs/datacenter.cfg.5.html>
- The test cluster's API schema (9.2)

Provider landscape: [vSphere API](https://techdocs.broadcom.com/us/en/vmware-cis/vsphere/vsphere-sdks-tools/8-0/an-introduction-getting-started-with-vsphere-apis-and-sdks-8-0/core-vsphere-apis/web-services-vim-api.html),
[Hyper-V](https://learn.microsoft.com/en-us/windows-server/virtualization/hyper-v/),
[XenServer](https://docs.xenserver.com/us/en/xenserver/8/technical-overview.html),
[Nutanix AHV](https://www.nutanix.com/products/ahv),
[XCP-ng](https://docs.xcp-ng.org/),
[Podman](https://docs.podman.io/en/stable/),
[Rancher](https://ranchermanager.docs.rancher.com/rancher-manager),
[OpenShift Virtualization](https://www.redhat.com/en/technologies/cloud-computing/openshift/virtualization),
[OpenStack Nova](https://docs.openstack.org/nova/latest/admin/configuration/hypervisors.html).

Related: [CONTEXT.md](../CONTEXT.md), ADR-013, 056, 057, 065, 107, 116, 121,
[Alibaba Cloud research](./alibaba-cloud-importer_research.md).

Repository: `packages/core/src/{validation/url-safety,constants}`,
`packages/importer-docker`, `packages/importer-openshift`; ADR-013, 090, 106, 112,
113, 119, 120, 129, 136, 139.
