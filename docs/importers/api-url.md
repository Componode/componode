---
title: API URL importer
description: What the API URL importer discovers and how to configure it.
---

# API URL importer

Imports a **collection of API endpoints** as Component profiles. One
ImporterConfig can declare many Components, each with per-environment
ComponentInstances — and one managed URL Check per instance, with
credential-backed authentication on the checks.

## What it creates

- One Component per declared profile (`API` category, provider `API_URL`),
  named as configured — never after a URL.
- One ComponentInstance per declared instance, in the configured
  environment. On each run the importer performs one HTTP `GET` per
  instance; the response seeds the initial instance status (`RUNNING`
  when the endpoint responds 2xx, otherwise `ERROR`).
- One managed URL Check per instance, materialized on the first run —
  then the check's scheduled probes drive the monitored instance's status
  (`SUCCESS` → `RUNNING`, `FAILURE` → `ERROR`; missed/disabled preserve
  the last status).
- One **Certificate Component** per instance whose URL is `https://` (see
  [TLS certificate tracking](#tls-certificate-tracking)).

## Prerequisites in the external tool

- Every configured URL must be reachable over **HTTP(S)** from the
  Componode backend (or the bound Import Agent) and return JSON.
- URLs pointing at `localhost`, private/loopback/link-local IPs, cloud
  metadata addresses, or non-HTTP(S) schemes are rejected by the SSRF
  guard — this applies to instance URLs **and** check URL overrides.

## Credentials

Optional per-check credentials. A check whose `authMode` is `BASIC`,
`BEARER`, or `CUSTOM_HEADERS` references a stored credential by key name
(`usernameKey`/`passwordKey`, `tokenKey`, or named header keys) — never
secret values. Hub-bound configs use stored credentials; agent-bound
configs resolve `AGENT_MANAGED` references on the agent host.

## Configuration

<!-- GENERATED:contract -->
**Secrets:** none
**Execution:** hub or Import Agent
**Source identity:** `context.reportSourceIdentity()`

| Field | Type | Required | Default | Description |
|---|---|---|---|---|
| `sourceKey` | string | yes | — | — |
| `components` | object[] | yes | — | — |
| `importDeclaredEdges` | bool | no | — | — |
<!-- /GENERATED:contract -->


## TLS certificate tracking

For every `https://` instance the importer also reads the endpoint's TLS
certificate and records it as a **Certificate Component** (`CERTIFICATE`
category, provider `API_URL`), one per instance. The endpoint Component gets
a dependency on its certificate. `http://` instances have no certificate and
are skipped silently.

- **What is stored** — the leaf certificate's subject, issuer, alternative
  names (SANs), serial number, validity dates, key type and size, signature
  algorithm and SHA-256 fingerprint, plus the issuer name and fingerprint of
  the rest of the chain. Whether the certificate is **trusted** (and the
  reason when it is not, e.g. `CERT_HAS_EXPIRED`) is recorded too.
- **Untrusted certificates are still captured.** The handshake that reads the
  certificate runs with verification turned off so expired, self-signed and
  private-CA certificates can be inventoried; only that handshake is
  affected — the discovery request and URL Checks verify as usual. No request
  is sent over it, and the same SSRF guard as the discovery request applies.
- **Identity is the endpoint, not the certificate.** A renewal updates the
  same Certificate Component in place.
- **Change detection on every run.** If the certificate's fingerprint is the
  same, nothing in the catalog changes — not even the Component's
  `updated` time. The first time a certificate is seen it is recorded as a
  quiet baseline. A different fingerprint updates the record, keeps a summary
  of the previous certificate, writes a history entry, and adds a
  **Certificate changed** item to **Needs attention**, classified as:
  `RENEWED` (same subject and names, new certificate), `ISSUER_CHANGED`,
  `IDENTITY_CHANGED` (different subject or names) or `TLS_REMOVED` (the
  endpoint stopped serving TLS — the Component is kept).
- **Acknowledge to clear.** Open the Certificate Component and choose
  **Acknowledge** (Editor and above). The entry stays in Needs attention
  until then; a later change raises it again.
- **Temporary failures change nothing.** If the endpoint cannot be reached or
  the handshake times out, the stored certificate is left untouched and no
  entry is raised — availability is the URL Check's job.
- **Load-balanced fleets.** If an endpoint alternates between several valid
  certificates, each switch is reported as a change.

Per instance you can switch tracking off with `trackTlsCertificate: false`
(the **Track TLS certificate** toggle in the instance form). Existing
configurations track their `https://` instances by default with no edit.
Set `importDeclaredEdges: false` on the collection to keep the certificates
but skip the endpoint-to-certificate dependency.

Not included: expiry warnings (the `notAfter` date is stored and shown) and
notification delivery — Needs attention is the only surface.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| "URL is not allowed" | URL is private/loopback/metadata or non-HTTP(S) — the SSRF guard is working |
| Instance `ERROR` status | Endpoint responded non-2xx — still recorded, that's the point of the probe |
| "credentialId is required" | `authMode != NONE` needs a linked credential |
| Certificate not tracked | The URL is `http://`, or `trackTlsCertificate` is `false` for that instance |
| Certificate shows "Untrusted" | Expired, self-signed or private-CA certificate — it is still recorded; the reason is shown next to the badge |
| Check shows a definition conflict | Another Source owns a check with the same `checkKey` but different settings — reconcile the definitions |

## Monitoring vs. discovery

Each instance's managed check runs on the monitoring setup's cadence —
independently of import-run scheduling. The importer's own per-run fetch
only seeds the status until the check's first observation; after that,
check outcomes are authoritative. See [URL Checks](../url-checks.md).

## Source identity

Identity is `collection:<sourceKey>` — a generated UUID v7 in the config,
stable across edits and independent of profile names or URL sets. On
create you can reattach an unmonitored collection Source to keep its
Components, checks, and observation history.

## Upgrading from the single-URL config (v1 → v2)

The API URL importer's v1 config took one `url` field. Upgrading the app
migrates each legacy config in place: it becomes a collection with one
profile whose instance key preserves the original Source identity, so the
imported Component keeps its history.

- **Existing instance** — the migrated scope keeps the matched
  ComponentInstance's `environment`, `region`, and `version`.
- **Existing URL Check** — when the instance already had exactly one URL
  Check on the same URL, the migration adopts it: same row, same
  observation history, now managed by the config. The check's previous
  `enabled` state carries over.
- **Legacy manual checks** — URL Checks that aren't owned by an importer
  config are disabled (they stop scheduling) and remain visible read-only.
  They keep their full observation history.
- **Source reattach** — if a config was deleted, creating a new collection
  config can reattach the orphaned Source from the "Collection identity"
  picker so its Components, checks, and history stay linked.
