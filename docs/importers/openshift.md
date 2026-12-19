---
title: OpenShift importer
description: What the OpenShift importer discovers, the read-only access it needs, and how to configure it.
---

# OpenShift

The OpenShift importer inventories a **Red Hat OpenShift cluster** — its
Projects, workloads, Routes and volume claims — over the cluster's read-only
REST API, using a ServiceAccount token. It runs on the Hub, or on an Import
Agent when the cluster is only reachable from inside your network.

It targets OpenShift Container Platform 4.x and compatible distributions
(OKD, ROSA, ARO, OpenShift Dedicated) that expose the standard cluster API.
Verify new releases against your cluster before relying on them; the guide
only claims what Red Hat currently supports.

## What it imports

| Kind | Category | Notes |
| --- | --- | --- |
| Cluster | `CONTAINER_ORCHESTRATION` | One per cluster. Carries cluster version and platform when readable. |
| Project | `CONTAINER_ORCHESTRATION` | One per OpenShift Project (namespace). |
| Deployment, StatefulSet, DaemonSet, CronJob | `CONTAINER` | One Component per workload. |
| DeploymentConfig | `CONTAINER` | Flagged `deprecated` — Red Hat deprecated it in OpenShift 4.14. |
| Route | `NETWORK` | Host, target Service and TLS termination mode. |
| PersistentVolumeClaim | `STORAGE` | **Metadata only** — storage class, requested size, phase. |
| Route certificate | `CERTIFICATE` | Optional ([`trackRouteCertificates`](#optional-route-tls-certificates)): the public certificate a Route declares, one per Route. |
| Operator | `CONTAINER_ORCHESTRATION` | Optional ([`importPlatformObjects`](#optional-operators-imagestreams-and-buildconfigs)): one per OLM Subscription, with channel, catalog source, installed version and phase. |
| ImageStream | `PACKAGE_REGISTRY` | Optional (`importPlatformObjects`): tags, each tag's source and current image digest. |
| BuildConfig | `JOB` | Optional (`importPlatformObjects`): strategy, trigger types, output and input ImageStream, Git source (credentials removed), latest build number. |

Each workload gets **one aggregate Instance** — pods are never imported as
Instances. Its operational status comes from replica availability:

- `RUNNING` — all desired replicas ready (a CronJob is `RUNNING` unless suspended).
- `ERROR` — desired replicas exist but none are ready, or the controller reports
  the workload unavailable.
- `STOPPED` — scaled to zero, or a suspended CronJob.

Component names for namespaced objects are `{project}/{name}`. Importing a
DeploymentConfig, Route or claim never reads application configuration:
**Secrets and ConfigMaps are never requested**, and the importer stores only an
allowlisted, size-bounded subset of labels and annotations.

### Optional: pod-image SBOMs and declared edges

Both switches are **off by default**.

- **`includePodImageSbom`** attaches a bill of materials to each workload: the
  importer reads the pods (and the ReplicaSets, ReplicationControllers and Jobs
  that own them) to learn which image digests each workload is actually
  running, then fetches each image's **SBOM attestation** (CycloneDX or SPDX)
  from its registry through the OCI referrers API. Packages appear on the
  workload's Packages tab with evidence `openshift:pod-spec:image:<image>`.
  Each distinct image is fetched once per run.
- **`importDeclaredEdges`** (requires `includePodImageSbom`) also turns the
  SBOM's declared **dependency graph** into catalog edges: each workload
  carrying a bill of materials gains `DEPENDS_ON` edges to the document's
  packages, which import as `LIBRARY` components, and those libraries gain
  `DEPENDS_ON` edges for their own declared dependencies. Imported edges are
  added to the catalog **without review** and marked **Added by importer** — you
  can hide any edge later with **Hide edge** on the Relationships tab, and a
  hidden edge is never recreated. A later completed run that no longer declares
  a dependency retires only that Source's edge; curated edges are never
  touched. Turning the switch off later leaves existing edges in place.

What the importer reads and what it never does:

- **Pods are read for digests only.** Only image references and the digests
  the container runtime reports are used — never environment variables,
  commands, volumes, pull secrets or any other pod field.
- **Registries are reached anonymously unless you supply a registry
  credential.** The importer never reads image pull Secrets or any registry
  credential from the cluster, and it never sends its own ServiceAccount token to
  a registry. An image in a registry that requires authentication — including the
  OpenShift internal registry (`image-registry.openshift-image-registry.svc`) in
  most clusters — or that has no SBOM attestation simply contributes nothing, and
  a marker says why, unless you configure
  [a registry credential](#optional-private-registries). Only attestations
  already published to the registry are read; the importer never generates an
  SBOM.
- **ImageStreams are not read for SBOMs.** An image that came through an
  ImageStream is handled from the digest its pods report; if that registry is
  reachable anonymously and serves referrers it resolves, otherwise it degrades
  like any other registry failure. (ImageStreams themselves are only imported
  when [`importPlatformObjects`](#optional-operators-imagestreams-and-buildconfigs)
  is on; ImageStreamTag objects and individual Builds are never requested.)
- **The Hub (or Import Agent) must reach the registries** over HTTPS. Redirects
  are not followed, every request has a timeout and a response size cap, and at
  most 500 distinct images are read per run.

If pods cannot be read, or a registry fails, **the run still succeeds and
nothing is removed**: the affected workloads simply carry no new SBOM data this
run, their existing packages and edges are kept, and the workload's
`bomInventory` marker (and the Cluster's `podImageSbom` marker) records the
reason. A workload that is scaled to zero or has no pods behaves the same way.
If a workload runs several images and one stops resolving while another still
does, the missing image's packages and edges are retired — the resolved images
are the complete set.

### Optional: private registries

Registries that require sign-in can be read with **one explicit registry
credential** that you create for this purpose. It only applies when
`includePodImageSbom` is on, and it has three parts:

- the secrets **`registryUsername`** and **`registryPassword`** (a password or
  token) on the importer credential — both or neither;
- **`registryCredentialHosts`**: the registry hosts (`host` or `host:port`, up to
  20) the credential may be used with.

The credential is sent **only** to a registry whose host exactly matches one of
the listed hosts (case-insensitive, no wildcards; the port must match, and
Docker Hub is only credentialed when you list it (`docker.io` or `registry-1.docker.io`)).
For registries that use a token service, it is presented to that service only
when the service URL is `https` without embedded credentials. Redirects are
never followed, so the credential cannot be forwarded. Images from any other
registry stay anonymous. If you set only one of the secrets, or the secrets
without hosts (or hosts without the secrets), the credential is ignored and the
Cluster's `podImageSbom` marker reports that the configuration is incomplete. A
rejected credential degrades like any other registry failure — the run still
succeeds, nothing is removed, and the marker says `registry authentication
failed for <host>` without naming the credential.

**Reading the OpenShift internal registry.** Create a dedicated read-only
ServiceAccount rather than reusing the importer's token:

```bash
oc create serviceaccount componode-registry-reader -n <project>
oc adm policy add-cluster-role-to-user system:image-puller \
  system:serviceaccount:<project>:componode-registry-reader
oc create token componode-registry-reader -n <project> --duration=8760h
```

Use any non-empty username (for example `componode`) and the token as
`registryPassword`, and list `image-registry.openshift-image-registry.svc:5000`
(or your registry's exposed route host) in `registryCredentialHosts`. Grant
`system:image-puller` per Project instead of cluster-wide if you only want some
images read, and rotate the token before it expires.

### Optional: observed topology

**`importObservedTopology`** is **off by default**. When on, each workload's
Instance reports three kinds of current evidence, shown on the workload's
**Topology** tab, on the target's own Topology tab (the workloads behind a
Route, mounting a claim, or running on the cluster) and under **Supporting
infrastructure** on Products that depend on the workload:

- **Runs on** — the **Cluster** the workload was discovered on. Every workload of
  a fully-read Project reports it, including one scaled to zero. Nodes are not
  imported, so placement is cluster-level only.
- **Mounts** — each **PersistentVolumeClaim** that one of the workload's live
  pods mounts, with the container **mount path** as the destination. The claim
  must be one this run imported; ephemeral and non-claim volumes (emptyDir,
  ConfigMap, Secret, projected, host path) are never reported, and sub-paths
  and volume names are not stored. A mount path longer than 1024 characters
  is treated like an unresolved claim (that workload keeps its prior facts).
- **Attached to** — the **Routes currently reaching** the workload.

No extra permission is needed for mounts or placement: they come from the pods
and claims the importer already reads. A mounted claim the run did not import
(for example in an excluded Project) leaves only that workload without an
update this run, with an `observedTopology` marker; its existing facts are kept.

The importer follows the Route chain exactly as the cluster defines it:

1. a Route names one or more **Services** as backends (the primary target and any
   alternate backends; a backend with weight `0` receives no traffic and is
   ignored);
2. the Service's **label selector** selects **live pods** (any pod that has not finished or is not being deleted) in the same Project
   (a Service without a selector, or of type `ExternalName`, selects nothing);
3. those pods belong to a workload through their **owner references**
   (Pod → ReplicaSet → Deployment, Pod → ReplicationController →
   DeploymentConfig, Pod → Job → CronJob, or directly a StatefulSet or
   DaemonSet).

Every reported fact is current evidence, not a dependency or an impact claim. What it is not:

- **Nothing is inferred.** Names, hosts, annotations, ports and traffic are never
  used, and pod readiness does not matter — a live pod that is not ready still
  counts, because readiness is operational status.
- **Finished and terminating pods do not count.** A workload scaled to zero has
  no pods, so it reports no attachment until it runs again.
- **Services are read, not imported.** They never become components, and
  nothing about their addresses or endpoints is read or stored.
- **Mounts follow live pods.** A workload scaled to zero reports its placement
  but no mounts until it runs again.

If Services, pods or the controllers that own them cannot be read for a Project,
**the run still succeeds and nothing is removed**: that Project's workloads carry
no topology update this run, their existing attachments are kept, and the
workload's `observedTopology` marker (and the Cluster's) records the reason.
Pods and controllers are read **once per Project** even when
`includePodImageSbom` is also on. Turning the option off later stops new writes
and hides existing rows; it does not delete them.

### Optional: Route TLS certificates

**`trackRouteCertificates`** is **off by default**. When on, each **Route that
declares its own certificate** becomes a **Certificate Component** (category
`CERTIFICATE`, provider `OPENSHIFT`), one per Route, so you can see which
certificates your public routes depend on and be told when one changes. It uses
the same record, change detection and **Needs attention** flow as
[Web URL certificate tracking](web-url.md#tls-certificate-tracking).

**Where the certificate comes from.** Only the **public certificate declared in
the Route itself** (the Route's `tls.certificate`). The importer already reads
the Route resource, so tracking needs **no extra permission**. It never reads
the Route's private key, any Secret or ConfigMap, or the CA certificates on the
Route, and it **never connects to the Route's host**.

What that means in practice:

- **Routes with no certificate in the Route have none to track.** A Route that
  uses the cluster router's **default certificate** (edge or re-encrypt without
  a certificate) or **passthrough** termination (the workload serves its own
  certificate) is shown as having no tracked certificate. The catalog does not
  guess. Certificates held in a Secret are likewise not read.
- **Trust is not assessed.** Without a connection the catalog cannot tell whether
  the certificate is trusted, so the record says **Trust not assessed** rather
  than Trusted or Untrusted. Expired and self-signed certificates are still
  recorded, with their validity dates.
- **What is stored.** Subject, issuer, alternative names, serial number, validity
  dates, key type and size, signature algorithm and SHA-256 fingerprint, plus
  the subject and fingerprint of any further certificates in the declared chain.
- **Identity is the Route, not the certificate.** A replacement updates the same
  Certificate Component in place; two Routes with the same certificate get two
  Components.

**Change detection** runs on every run. An unchanged certificate changes
nothing (not even the Component's `updated` time); the first time a certificate
is seen it is a quiet baseline. A different fingerprint records the change, keeps
a summary of the previous certificate and adds a **Certificate changed** item to
**Needs attention**, classified as `RENEWED`, `ISSUER_CHANGED` or
`IDENTITY_CHANGED` (same meanings as for Web URL).
`CERTIFICATE_NOT_DECLARED` ("Certificate no longer declared") means the Route
stopped declaring a certificate and now relies on the router default — TLS is
usually still served, just with a certificate the catalog cannot see, so this is
deliberately **not** "TLS removed". The Component is kept. Open the Certificate
Component and choose **Acknowledge** (Editor and above) to clear the item; a
later change raises it again.

**The dependency from the Route to its certificate** uses the existing
**`importDeclaredEdges`** switch (added by importer, hideable like other
imported dependencies). That switch is allowed with `trackRouteCertificates`
alone; with it off, certificates are still tracked without the dependency.

If a Route's certificate text cannot be read, **the run still succeeds and
nothing is changed**: that Route is imported as usual, its previous certificate
record is left untouched, and the Route's (and the Cluster's)
`routeCertificates` marker reports it. Turning the option off later follows
normal reconciliation for the Certificate Components. Notifications and expiry
warnings are not part of this option — **Needs attention** is the only surface.

### Optional: Operators, ImageStreams and BuildConfigs

**`importPlatformObjects`** is **off by default**. When on, the importer also
imports:

- **Operators** — one Component per OLM **Subscription** (what an administrator
  installs), identified by package and namespace so an upgrade keeps the same
  Component. The Subscription's installed **ClusterServiceVersion** supplies the
  installed version and phase: `Succeeded` is `RUNNING`; a failed, replacing,
  pending or otherwise unhealthy phase is `ERROR`; a Subscription with no
  installed version yet is `STOPPED`. Operators are normally installed in
  `openshift-operators`, so Subscriptions are **exempt from the default
  system-Project exclusion**; an explicit `projectInclude` / `projectExclude`
  still applies to the Subscription's namespace. The per-namespace copies of an
  Operator's ClusterServiceVersion are never listed.
- **ImageStreams** — one Component per ImageStream in a selected Project, with
  each tag's source reference and current image digest (a tag with no image yet
  is marked unresolved).
- **BuildConfigs** — one Component per BuildConfig in a selected Project: build
  strategy, trigger **types** (never webhook secrets), output kind, the
  ImageStream it builds into and the one it builds from, its Git source URL with
  any credentials, query and fragment removed, and its latest build number.
  Individual Builds and build logs are never read.

**Relationships** are recorded only where the cluster states them:

- A workload whose own `ownerReferences` name a ClusterServiceVersion shows that
  **Operator** as its manager.
- A workload shows an **ImageStream** when a live pod of the workload reports an
  image digest that exactly one ImageStream **in the same Project** has recorded.
  A digest held by two ImageStreams, or by none, links nothing.
- A workload's Operator and ImageStream links appear only when the workload's
  own Project is selected. Operators install into `openshift-operators` by
  default, which is a platform Project, so the workloads they run there need
  `includeSystemProjects` (or are simply not imported).
- A BuildConfig links to the ImageStream it builds from and the one it builds
  into. An Operator whose Subscription reports an unhealthy catalog source shows
  `catalogSourceHealthy: false` in its details.

These are always visible in the Component's details (`managedBy`, `imageStreams`,
`inputImageStream`, `outputImageStream`, `gitSource`). They become catalog
**dependency edges** only when [`importDeclaredEdges`](#optional-pod-image-sboms-and-declared-edges)
is also on — the same consent as every other imported dependency (added without
review, hideable). Because that switch declares the full set each run, an edge
whose evidence is no longer found (for example when pods cannot be read) is
retired by the next completed run; when pods cannot be read the Cluster's
`platformObjects` marker says so.

**Not read:** Secrets, ConfigMaps, webhook and pull/push secret references,
build environment variables, individual Builds and build logs, ImageStreamTags,
CatalogSources, OperatorGroups, InstallPlans and Operator-provided custom
resources. Finding the images behind workloads reuses the pod reads described
above (no registry is contacted). An API group the cluster does not serve (for
example OLM is not installed) imports as empty and sets the Cluster's
`platformObjects` marker to `UNAVAILABLE`; a group that is served but forbidden
fails the run and retires nothing.

This option needs three **extra read-only rules** in the ClusterRole below
(`operators.coreos.com`, `image.openshift.io`, `build.openshift.io`) plus the
pod and controller rules.

## Set up in OpenShift

1. **Create a ServiceAccount** in a project of your choice:

   ```bash
   oc create serviceaccount componode-importer -n componode
   ```

2. **Grant it read-only access.** The importer only ever issues `get` or
   `list` requests. Apply this ClusterRole and bind it to the ServiceAccount:

   ```yaml
   apiVersion: rbac.authorization.k8s.io/v1
   kind: ClusterRole
   metadata:
     name: componode-importer
   rules:
     - apiGroups: ["config.openshift.io"]
       resources: ["clusterversions", "infrastructures"]
       verbs: ["get", "list"]
     - apiGroups: ["project.openshift.io"]
       resources: ["projects"]
       verbs: ["list"]
     - apiGroups: ["apps"]
       resources: ["deployments", "statefulsets", "daemonsets"]
       verbs: ["list"]
     # Only needed when includePodImageSbom or importObservedTopology is on (see below).
     - apiGroups: ["apps"]
       resources: ["replicasets"]
       verbs: ["list"]
     - apiGroups: ["apps.openshift.io"]
       resources: ["deploymentconfigs"]
       verbs: ["list"]
     - apiGroups: ["batch"]
       resources: ["cronjobs"]
       verbs: ["list"]
     - apiGroups: ["batch"]
       resources: ["jobs"]
       verbs: ["list"]
     - apiGroups: ["route.openshift.io"]
       resources: ["routes"]
       verbs: ["list"]
     - apiGroups: [""]
       resources: ["persistentvolumeclaims", "namespaces"]
       verbs: ["list"]
     - apiGroups: [""]
       resources: ["pods", "replicationcontrollers"]
       verbs: ["list"]
     # Only needed when importObservedTopology is on (see below).
     - apiGroups: [""]
       resources: ["services"]
       verbs: ["list"]
     # Only needed when importPlatformObjects is on (see below).
     - apiGroups: ["operators.coreos.com"]
       resources: ["subscriptions"]
       verbs: ["list"]
     - apiGroups: ["operators.coreos.com"]
       resources: ["clusterserviceversions"]
       verbs: ["get"]
     - apiGroups: ["image.openshift.io"]
       resources: ["imagestreams"]
       verbs: ["list"]
     - apiGroups: ["build.openshift.io"]
       resources: ["buildconfigs"]
       verbs: ["list"]
   ---
   apiVersion: rbac.authorization.k8s.io/v1
   kind: ClusterRoleBinding
   metadata:
     name: componode-importer
   roleRef:
     apiGroup: rbac.authorization.k8s.io
     kind: ClusterRole
     name: componode-importer
   subjects:
     - kind: ServiceAccount
       name: componode-importer
       namespace: componode
   ```

   There is deliberately **no rule for `secrets` or `configmaps`** (nor for
   `serviceaccounts`, `builds` or `imagestreamtags`). The `pods`,
   `replicationcontrollers`, `replicasets` and `jobs` rules are **only used when
   `includePodImageSbom`, `importObservedTopology` or `importPlatformObjects` is
   on**; leave them out if you enable none. The `operators.coreos.com`,
   `image.openshift.io` and `build.openshift.io` rules are **only used when
   `importPlatformObjects` is on**. The `services` rule is **only used when
   `importObservedTopology` is on**. `trackRouteCertificates` needs **no additional rule**: it only reads the Routes already listed. Without these rules an opted-in run still
   succeeds, but no workload gets SBOM or topology data.
   `namespaces` is **required**: the OpenShift `projects` API returns only the
   Projects the caller can read, which for a list-only token can be a small
   subset, so the importer lists every namespace and uses the Project object for
   the ones it can read. Bind the role with a `ClusterRoleBinding` (not a
   namespaced `RoleBinding`) whose `subjects[].namespace` matches the
   ServiceAccount's namespace.

3. **Create a token.** Use a bound, time-limited token and rotate it, or a
   long-lived token Secret if your policy requires one:

   ```bash
   oc create token componode-importer -n componode --duration=8760h
   ```

4. **Find the API URL** (`https://api.<cluster-domain>:6443`):

   ```bash
   oc whoami --show-server
   ```

5. **Export the cluster CA if it is private.** If the API server certificate is
   not signed by a publicly trusted CA, save the CA bundle as PEM (for
   example from `oc get configmap kube-root-ca.crt -n openshift-config -o
   jsonpath='{.data.ca\.crt}'`). The importer **always verifies TLS** — there
   is no skip-verify option.

## Using a Hub-managed target (optional)

By default each configuration carries its own cluster API address
(`endpoint`). An administrator can instead register the cluster once as an
**OpenShift target** under **Administration → Targets**, and
importer configurations then *select* it. Targets are an allowlist: the Hub
connects only to the address an administrator registered, and a user who can
edit importer configurations never types or changes it.

**Register a target** (Administration → Targets → New target → kind
**OpenShift**; the Targets page lists every kind together and can be filtered
by kind. The same operations are available through `/api/v1/hub-targets` and
the `/api/v1/openshift-targets` alias):

| Field | Meaning |
| --- | --- |
| Target ID | Immutable selector that configurations reference (1–200 characters, unique across all target kinds, including Docker targets). |
| Label / Description | Display metadata; the only fields you can edit later. |
| Cluster API address | `https://` address of the cluster API, for example `https://api.cluster.example.com:6443`. No user name, password, query or fragment. Immutable — register a new target to change it. |

A target holds **no secret values**. The ServiceAccount token and the optional
CA certificate stay in a stored credential (see [Credentials](#credentials))
that you link on the importer configuration, exactly as for a typed address.

**Use it:** in the importer form choose **Connection → Hub-managed target**
and pick the cluster (only enabled targets are offered). A configuration has
exactly one connection source — a `targetId` *or* an `endpoint`, never both.
The linked credentials must include `token`. Pointing a configuration at a
target for the same cluster keeps its Source, Components and history, because
identity comes from the cluster ID, not from how the address was entered.

**Operate it** from the target's detail page:

- **Test connection** sends one authenticated `GET /version` using the token
  of a Hub-bound configuration that selects the target (it reads no inventory).
- **Disable** blocks new selections, tests and runs for the target and asks
  active Hub runs that use it to cancel; they show as *cancelled — target
  disabled*, not as failures. **Enable** restores normal runs.
- **Delete** is refused while any importer configuration references the
  target.
- Create, edit, enable, disable, test and delete appear in **Activity** with
  the target label; entries never contain secret values.

Existing configurations that carry their own `endpoint` keep working with no
migration. **Agent-run configurations** do not use the Hub registry — they use
the Agent's own registry, described next. Switching a configuration between Hub
and Agent clears its target and credential selection, because the same ID can
mean a different address on each side.

## Using an Agent-local target (optional)

An Import Agent can hold its own allowlist of cluster addresses, so an
Agent-run configuration selects an **ID** instead of typing an address — the
same model as the Docker importer's `docker-targets.json`. The Hub never stores
or sees these addresses.

**Provision the registry** on the Agent host as
`${SECRETS_DIR}/openshift-targets.json` (default `/run/secrets`), read-only:

```json
{
  "version": 1,
  "targets": {
    "prod-ocp": { "endpoint": "https://api.prod.example.com:6443" }
  }
}
```

- The entries are the **complete allowlist**: an ID that is not in the file is
  refused. The file is read fresh for every run and credential test, so adding
  an entry needs no Agent restart.
- Each profile is only `endpoint` — an `https://` address with no user name,
  password, query or fragment, the same rule as a typed address. The
  ServiceAccount token and CA certificate stay in an **agent-managed
  credential** (`AGENT_MANAGED`), never in this file.
- IDs are **immutable**: to point an ID at a different address, add a new ID and
  move configurations to it. IDs are per Agent; two Agents may use the same ID
  for different clusters.

**Use it:** in the importer form choose **Execution → your Agent**, then
**Connection → Agent registry target** and enter the ID. The Hub checks only
that it is 1–200 characters; it cannot see the Agent's file, so an unknown ID
shows up when you run **Test** on the credential (or on the first run) as a
`TARGET_RESOLUTION_FAILED` message. A configuration has exactly one connection
source — `targetId` *or* `endpoint`. Moving a configuration from a typed address
to an ID for the same cluster keeps its Source, Components and history.

**Failures** (all fail only that run or test, name no file path or address, and
never take the Agent down):

| Message | Cause |
| --- | --- |
| `target registry is not provisioned` | `openshift-targets.json` is missing or unreadable on the Agent. |
| `target registry is not valid JSON` / `target registry is malformed` | The file is not the format above. |
| `target "<id>" is not allowlisted` | The ID is not in the file. |

An Agent built before this capability is refused when it connects, because the
Hub and Agent must carry the same importer versions; upgrade the Agent image.

## Requiring registered targets (optional)

By default a configuration may carry a typed cluster address. An administrator
can make registered targets mandatory under **Settings → Workspace → Importers →
Require Hub-managed targets for OpenShift** (off by default; administrators only).
The policy covers both executors: a Hub-managed target for Hub-run
configurations, an [Agent registry ID](#using-an-agent-local-target-optional) for
Agent-run ones.

With the setting on:

- Creating or changing an OpenShift configuration — Hub-run **or Agent-run** — to
  use a typed address is refused with `TARGET_REQUIRED`. Hub-run: select an
  enabled target. Agent-run: enter an ID from the Agent's registry. Switching
  between Hub and Agent while carrying a typed address counts as a new address
  and is refused too.
  The importer form offers only the target option and says so; for Hub-run, if
  no enabled target exists it asks you to have an administrator register one under
  **Administration → Targets**.
- Other importers are not affected.
- Existing configurations that carry a typed address **keep running**. They are
  flagged *Typed address — not allowed by workspace policy* in the importer list
  and detail, and the settings screen shows how many there are (Hub-run and
  Agent-run together). Label, schedule, pause and filter edits still save; only
  changing the address is refused.

**Converting a flagged configuration:** edit it, pick the registered target (or
enter the Agent registry ID) for the same cluster, and save. Source identity is
the cluster ID, so the Source, Components and run history continue unchanged.
Turning the setting off restores typed addresses and changes no configuration.
Every change of the setting appears in **Activity** with who changed it, the
previous value and the number of typed configurations at that moment.

## Credentials

Create a credential (Settings → Credentials) with:

| Key | Required | Contents |
| --- | --- | --- |
| `token` | yes | The ServiceAccount token. |
| `caCert` | no | PEM CA bundle for a private CA. When set it **replaces** the system trust store for this connection, so include the full chain you need. |
| `registryUsername` | no | Registry user name for [private-registry SBOMs](#optional-private-registries). Set together with `registryPassword`. |
| `registryPassword` | no | Registry password or token. Used only for the hosts in `registryCredentialHosts`. |

The **Test** action sends one authenticated `GET /version` (and only checks that
the two registry fields are set together — it never contacts a registry).
Credentials are
encrypted at rest and write-only over the API. The token is only ever sent to
the configured `endpoint` host — redirects are never followed.

## Configuration

<!-- GENERATED:contract -->
**Secrets:** `token` (required), `caCert`, `registryUsername`, `registryPassword`
**Execution:** hub or Import Agent · target profiles
**Source identity:** `context.reportSourceIdentity()`

| Field | Type | Required | Default | Description |
|---|---|---|---|---|
| `endpoint` | URL | no | — | OpenShift API server URL (https only), e.g. https://api.cluster.example.com:6443. Leave empty when selecting a Hub-managed target |
| `targetId` | string | no | — | Registered OpenShift target to connect through instead of typing an API address: a Hub-managed target for Hub-run configurations, or an entry in the Agent's openshift-targets.json for Agent-run ones |
| `sourceKey` | string | no | — | Optional identity pin used when the cluster ID cannot be read; takes precedence over the endpoint |
| `projectInclude` | string[] | no | `[]` | Project name globs (`*`, `?`) to import; empty imports all Projects |
| `projectExclude` | string[] | no | `[]` | Project name globs to skip; exclusion wins over inclusion |
| `includeSystemProjects` | bool | no | `false` | Also import platform Projects (openshift-*, kube-*, default) |
| `environmentLabel` | string | no | `environment` | Label key read for environment mapping (object labels first, then its Project's labels) |
| `environmentMap` | record | no | `{}` | Map of label value to environment; unmapped values fall back to OTHER |
| `autoGroup` | bool | no | — | Automatically maintain ComponentGroups for this source and each Project (default true) |
| `includePodImageSbom` | bool | no | `false` | Read the SBOM of each container image running in workloads' pods and attach it to the workload's bill of materials. Needs read access to pods, replicasets, replicationcontrollers and jobs, plus network access to the images' registries (anonymous pull, or the optional registry credential for the hosts in registryCredentialHosts) |
| `importDeclaredEdges` | bool | no | `false` | Import declared dependencies as catalog edges. Imported dependencies are added to the catalog without review. You can hide any edge later. |
| `registryCredentialHosts` | string[] | no | `[]` | Registry hosts (host or host:port) the registry username and password may be used with when reading image SBOMs. The credential is sent only to these exact hosts. Requires includePodImageSbom and both registry secrets |
| `importObservedTopology` | bool | no | `false` | Report observed topology for each workload: the Routes that currently reach it, the volume claims its running pods mount (with mount path), and the cluster it runs on. Reads Services, and the pods and controllers needed to map them to workloads (pods, replicasets, replicationcontrollers, jobs). Does not read Secrets or ConfigMaps. |
| `trackRouteCertificates` | bool | no | `false` | Record the public certificate each Route declares as a Certificate Component and flag when it changes. Reads only the Route resources already listed: it never reads private keys or Secrets and never connects to the Route's host. Routes that use the router's default certificate or passthrough have none to track. |
| `importPlatformObjects` | bool | no | `false` | Import OpenShift Operators (from Subscriptions), ImageStreams and BuildConfigs, and record which Operator manages a workload and which ImageStream its image came from. Needs read access to the operators.coreos.com, image.openshift.io and build.openshift.io API groups, plus pods and their controllers (replicasets, replicationcontrollers, jobs) to link workloads to ImageStreams. Never reads Secrets, build logs or individual Builds. |
<!-- /GENERATED:contract -->

### Scoping Projects

`projectInclude` / `projectExclude` take glob patterns (`*`, `?`); an empty
include list means *all Projects*, and exclusion wins. Platform Projects
(`openshift-*`, `kube-*` and `default`) are skipped unless
`includeSystemProjects` is `true`.

### Environments

Each Instance's environment is read from the `environmentLabel` label (default
`environment`) on the object, falling back to its Project, then mapped through
`environmentMap` (for example `{"prod": "PRODUCTION"}`). An unmapped or missing
value becomes `OTHER`.

## Source identity

The cluster is identified by the **ClusterVersion `spec.clusterID`**, so
re-pointing a configuration at a new API URL for the *same* cluster keeps the
same Source and updates components in place. If that object is not readable the
importer falls back to `sourceKey`, then to the canonical API URL, and records
a `capabilities` marker on the Cluster component. Identity is a private
Componode key — it is never shown as a cluster secret.

## Reconciliation and failure policy

A completed run retires every component the Source no longer reports, so the
importer is strict about incomplete data:

- **403 on any inventory kind** (Projects, workloads, Routes, claims) or a
  truncated list **fails the run**, and nothing is retired. Fix the RBAC rule
  and re-run.
- **404 on an API group** (for example a cluster without the Route API) is
  treated as *authoritatively empty*: that kind's components retire, and a
  `capabilities` marker records it.
- **403/404 on ClusterVersion or Infrastructure** only degrades identity and
  Cluster details — the run still completes.

Requests are bounded: pages of 500, a 30 second timeout, an 8 MiB response cap
and a per-run request budget.

## Groups

With the default `autoGroup: true` the importer maintains one **source group**
per cluster and one **app group per Project**, derived from what the cluster
reports. Set `autoGroup: false` to freeze them.

## Common failures

| Symptom | Cause | Fix |
| --- | --- | --- |
| `TLS verification failed` | Private CA not trusted | Add the CA bundle as `caCert`. |
| `Authentication failed (401)` | Expired or wrong token | Create a new token and update the credential. |
| `forbidden: cannot list <kind> in <project>` | Missing ClusterRole rule | Add the rule from the ClusterRole above. |
| Workloads have no packages although `includePodImageSbom` is on | `bomInventory` / `podImageSbom` marker says `FORBIDDEN` for pods, or `UNAVAILABLE`/`FORBIDDEN` for a registry | Grant `list` on `pods`, `replicationcontrollers`, `replicasets` and `jobs`; make sure the image's registry allows anonymous pull (or that a registry credential is set for it) and holds a CycloneDX or SPDX attestation, and that the Hub or Agent can reach it. |
| Workloads show no Routes, mounts or placement although `importObservedTopology` is on | `observedTopology` marker says `FORBIDDEN` or `UNAVAILABLE` for services, pods or a controller, or no live pod matches a Route's Service selector | Grant `list` on `services` (plus the pod and controller rules above); check that the Route's backend Service has a selector matching running pods in the same Project. A workload scaled to zero reports no attachment. |
| A Route shows no certificate although `trackRouteCertificates` is on | The Route uses the router's default certificate or passthrough, or declares none; or its `routeCertificates` marker says `UNAVAILABLE` because the declared text could not be read | Nothing to fix for default/passthrough Routes. For an unreadable certificate, correct the PEM in the Route's `tls.certificate`. |
| Operators, ImageStreams or BuildConfigs are missing although `importPlatformObjects` is on | The Cluster's `platformObjects` marker says `UNAVAILABLE` (the API group is not served, for example OLM is not installed), the Subscription's namespace is excluded by `projectInclude` / `projectExclude`, or a Subscription has no installed version yet | Install OLM / check the marker; adjust the Project filters. A forbidden group fails the run instead — add the three extra ClusterRole rules. |
| Private-registry images have no packages although a registry credential is set | `podImageSbom` says `registry credential configuration is incomplete` (one secret missing, or secrets without `registryCredentialHosts`, or hosts without secrets) or `registry authentication failed for <host>` (wrong credential, or the registry host is not listed exactly as the pod's image names it) | Set both secrets and list the exact `host[:port]` from the image reference; for the internal registry use a ServiceAccount token with `system:image-puller`. |
| `importDeclaredEdges` is rejected on save | It requires `includePodImageSbom`, `trackRouteCertificates` or `importPlatformObjects` | Turn on one of them as well. |
| `unexpected redirect` | API URL points at a proxy or console | Use the cluster API URL, not the web console. |
| Saving fails with `TARGET_REQUIRED` | The workspace requires registered targets and the configuration carries a typed address | Hub-run: select an enabled target (ask an administrator to [register one](#using-a-hub-managed-target-optional) if the list is empty). Agent-run: enter an ID from the Agent's [registry](#using-an-agent-local-target-optional). |
| A run or credential test fails with `TARGET_RESOLUTION_FAILED` | The Agent could not resolve the target ID: registry file missing or malformed, or the ID is not in it | Provision `openshift-targets.json` on the Agent as [described above](#using-an-agent-local-target-optional) and check the ID. |
| Saving a configuration fails with `TARGET_NOT_FOUND` or `TARGET_DISABLED` | The selected target does not exist, is disabled, or is a Docker target | Pick an enabled OpenShift target, or ask an administrator to enable or register one. |
| Saving fails with `CREDENTIAL_MISSING_KEY` after choosing a target | The linked stored credential has no `token` key | Link a credential that contains `token` (and `caCert` for a private CA). |
| A run fails with `TARGET_DISABLED` | The target was disabled after the configuration was saved | Re-enable the target, or move the configuration to another target. |
| Deleting a target is refused (`TARGET_IN_USE`) | An importer configuration still selects it | Move or delete those configurations first; the target's detail page lists them. |
| No target picker appears in the importer form | The list is empty, or your role cannot list targets | Choose **Type the API address**, or ask an administrator to register a target. |
| Platform Projects missing | Filtered by default | Set `includeSystemProjects` to `true`. |
