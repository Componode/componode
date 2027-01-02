---
title: Credentials & access
description: Roles, sign-in options, sessions, and the encrypted credential store.
---

# Credentials & access

How people sign in, what each role can do, and how integration secrets are
stored.

## People and roles

Every login is a **Person** record (`/users`, admin-managed). Three roles,
enforced by the API — UI hiding is advisory only:

| Role | Can do |
|---|---|
| `VIEWER` | Read the catalog, dashboard, importers and their runs, sources, and suggestions. Default for self-registered users. |
| `EDITOR` | Everything a viewer can, plus curate: create/edit products, wire edges, decide suggestions, manage org entities, trigger and cancel import runs. |
| `ADMIN` | Everything an editor can, plus: users and roles, credentials, Import Agents, audit feed, workspace/auth/session settings, source retire/reactivate. |

Importer configuration is ADMIN-only. Credential names, Import Agent names and
the detailed text of a failed import run (which can quote both) are returned to
ADMIN only; other roles get a general reason derived from the error type, and
see an unrecognised error type as `RUNTIME_ERROR`. Dashboard attention items
about credentials and Import Agents are returned to ADMIN only.

![The Users page: people records with role and activation state](./assets/users.png)

## Sign-in

- **Local auth** — username + password (Argon2id hashing, server-side
  sessions). The bootstrap admin comes from `BOOTSTRAP_ADMIN_*` env vars.
- **Self-registration** — off by default; when enabled in authentication
  settings it creates `VIEWER` accounts.
- **OIDC SSO** — optional; configured under **Settings → Authentication**
  (issuer, client ID/secret, role mapping). See
  [Deployment → OIDC](./deployment#oidc-single-sign-on).
- **Sessions** — `/sessions` lists your own sessions; admins manage policy
  under Settings. Password reset tokens are shown once to an admin for
  manual hand-off — there is no email delivery.

## Credential store

Importers authenticate to external systems through **credentials**
(`/credentials`, admin only) — named bundles of secret keys (e.g. a GitHub
token or an Alibaba AccessKey pair).

- **Write-only** — you submit secret values once; afterwards the UI shows
  only masked key hints. The API never returns values.
- **Multi-line and file entry** — each value accepts pasted multi-line
  content (PEM blocks, kubeconfigs) or an uploaded file read entirely in
  the browser; the content is sent once through the same encrypted path.
- **Encrypted at rest** — AES-256-GCM with a master key from
  `COMPONODE_SECRETS_KEY` (or `SECRETS_DIR/master.key`). Without a key the
  store is read-only — see
  [Deployment → Credential store](./deployment#credential-store).
- **Test before you run** — each credential has a Test action that verifies
  it against the target system without starting an import.
- **Rotation** — edit a credential to replace values in place; importer
  configs keep working because they reference the credential, not the
  secrets.

![The Credentials page: masked key hints, status, and Rotate/Revoke actions](./assets/credentials.png)

## Two credential kinds

| Kind | Where secrets live | Use when |
|---|---|---|
| `STORED` | Encrypted in the hub database | The hub runs the import and reaches the source itself |
| `AGENT_MANAGED` | On the agent host — the hub stores *reference names* only (`{env: "…"}`, `{file: "…"}`) | An [Import Agent](./import-agents) runs the import; secret material never crosses the wire |

## Hub-managed targets

Administrators (the `importer:target:*` permissions are ADMIN-only) can register connection targets under **Administration → Targets** (one list, create flow and detail page for every kind — Docker and OpenShift today — filterable by kind; the older Docker targets and OpenShift targets pages redirect there). Administrators can also require registered targets for OpenShift importers (Hub-run and Agent-run) with the workspace setting **Require Hub-managed targets for OpenShift** — see the [OpenShift importer guide](./importers/openshift#requiring-registered-targets-optional). A target stores only a non-secret route (a Docker transport profile, or an OpenShift `https` API address); tokens, certificates and keys always stay in the credential store and are selected on the importer configuration. See the [OpenShift importer guide](./importers/openshift#using-a-hub-managed-target-optional).

## Rules of thumb

- Use one credential per external account/token, then reuse it across
  importer configs.
- Prefer the narrowest external permission the importer asks for — each
  [importer guide](./importers/) lists the scopes it needs.
- Prefer `*_FILE` env vars and mounted secret files over plain env vars
  anywhere the platform supports it.
