---
title: Importers
description: "Pull-only importers: what they discover and how an import works."
---

# Importers

Importers pull assets from external systems into the Componode catalog. Each
importer runs inside the backend (or, when the config is bound to an Import
Agent, on that agent), reads from one provider, and produces
**Components** with **Component Instances** — it never writes back to the
source system.

## Available importers

<!-- GENERATED:importers-table -->
| Importer | What it imports | Required secrets | Execution |
|---|---|---|---|
| [Alibaba Cloud](./alibaba-cloud) | Import Alibaba Cloud account resources via Resource Center. | `accessKeyId`, `accessKeySecret` | hub or Import Agent |
| [API URL](./api-url) | Import a collection of API endpoints as component profiles with managed URL checks. | none required | hub or Import Agent |
| [AWS](./aws) | Import AWS cloud assets as components and instances. | none required | hub or Import Agent |
| [Azure](./azure) | Import Azure cloud assets as components and instances. | none required | hub or Import Agent |
| [Docker](./docker) | Import Docker Engine workloads from the Hub or an Import Agent. | none required | hub or Import Agent · target profiles |
| [GitHub](./github) | Import GitHub organizations, repositories, environments, billing usage, workflows, runners, and packages as components and instances. | `token` | hub or Import Agent |
| [Kubernetes](./kubernetes) | Import Kubernetes workloads and namespaces as components and instances. | none required | hub or Import Agent |
| [MCP Server](./mcp-server) | Import MCP server tools and resources as components and instances. | none required | hub or Import Agent |
| [OpenShift](./openshift) | Import OpenShift clusters, Projects, workloads, Routes, volume claims, and optionally Operators, ImageStreams and BuildConfigs. | `token` | hub or Import Agent · target profiles |
| [SBOM File](./sbom-file) | Ingest a CycloneDX JSON or SPDX JSON document from a URL onto an existing catalog component's bill of materials. | none required | hub or Import Agent |
| [Web URL](./web-url) | Import a collection of web endpoints as component profiles with managed URL checks. | none required | hub or Import Agent |
<!-- /GENERATED:importers-table -->

**Status:** GitHub, Alibaba Cloud, Docker, OpenShift, API URL, and Web URL run live
discovery. AWS, Azure, Kubernetes, and MCP Server are **scaffolds** — they
register the provider and emit a placeholder component so
configurations and runs work end-to-end, but they do not call the external
API yet. Their pages describe what a real connection will require.

## How an import works

1. **Store a credential** — under Settings → Credentials, create a credential
   bundle holding the secret keys the importer needs (e.g. a GitHub token or
   an Alibaba AccessKey pair). Credentials are encrypted at rest and
   write-only over the API. Use the **Test** action to verify them before
   running.
2. **Create an importer configuration** — pick the importer type, attach the
   credential, and set the scope fields (org, regions, resource types, …).
3. **Trigger a run** — runs execute in the background. Each run reports
   progress phases, errors, and a result summary.
4. **Reconciliation** — components are matched across runs by a stable
   external ID, so re-running the same importer updates existing components
   instead of duplicating them. Resources that disappear are marked gone by
   the backend, not deleted.

![Importer configs on the hub: run history, schedule, credential, and Run now](../assets/importers.png)

## Common concepts

- **Coverage summary** — cloud importers record on the account/organization
  component how many resources were discovered, imported, and skipped
  (including the list of skipped resource types).
- **Capability markers** — optional sections that need extra permissions
  (billing, enrichment, …) degrade to a `FORBIDDEN`/`ERROR`/`UNAVAILABLE`
  marker on the component's `details.capabilities` instead of failing the
  run. The base import still succeeds.
- **Environment** — every imported instance is tagged with an environment
  (`DEV`, `TEST`, `STAGING`, `DEMO`, `PRODUCTION`, `OTHER`). Where the
  importer supports it you choose the default; URL importers use
  `PRODUCTION`.
- **URL safety** — URL fields reject `localhost`, private/loopback/link-local
  IPs, and non-HTTP(S) schemes. Public hostnames can still resolve to private
  addresses, so restrict egress on the container network if untrusted users
  can configure importers.

## Per-importer guides

Each importer page covers: what it imports, what to set up in the external
tool (accounts, services, permissions), required and optional credentials,
every configuration field, and troubleshooting for common failures.
