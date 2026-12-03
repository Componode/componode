# Componode Playwright Workload

**Status:** active local and CI end-to-end workload.

This folder is the source of truth for Playwright-specific research, mock contracts, coverage, fixture design, operating instructions, and session templates. The required spec-kit implementation artifacts are in [`../specs/055-playwright-workload/`](../specs/055-playwright-workload/).

## Start here

1. Read [`HANDOFF.md`](HANDOFF.md) before starting an implementation session.
2. Follow the authoritative task tracker at [`../specs/055-playwright-workload/tasks.md`](../specs/055-playwright-workload/tasks.md). Do not create a second progress checklist.
3. Review the [implementation plan](implementation-plan.md), [coverage matrix](coverage-matrix.md), [fixture matrix](data/fixture-matrix.md), [mock contracts](contracts/mock-api-contracts.md), and [research index](research/repository-facts.md).
4. Use [`research/official-references.md`](research/official-references.md) for primary provider and tooling sources.

## CI lanes and local lane inputs

CI runs `chromium-desktop` through Playwright built-in `--shard` lanes and
runs `firefox-smoke`/`webkit-smoke` in a separate smoke lane. Each lane sets:

- `PW_COMPOSE_PROJECT` — the isolated Compose project, for example
  `componode-pw-desktop-1` or `componode-pw-smoke`.
- `PW_LANE_INDEX` — a deterministic lane index used to offset default host
  ports. Explicit `PW_APP_PORT`, `PW_HTTP_PORT`, `PW_HTTPS_PORT`, and
  `PW_PG_PORT` values still take precedence.

The default local workflow remains one `componode-pw` stack running the
complete unsharded suite. Parallel local lanes in one checkout are not the
required validation path: reports, browser artifacts, `.auth`, and
`.env-private` are shared per checkout even though Compose projects and ports
can be isolated. Use separate checkouts if parallel local debugging is truly
needed.

## Boundaries

- The future workload is local Docker Compose only, with its own ports, environment, PostgreSQL state, storage, test identities, and internal runtime network.
- Its default local Compose project name is `componode-pw`, separate from the normal root project `componode`. CI browser lanes use guarded `componode-pw-*` lane projects so parallel lanes never share Compose containers, networks, or volumes.
- Runtime traffic must remain inside the test network. Provider credentials and production services are never used.
- Only the five implemented importers are mocked and exercised: Alibaba Cloud, GitHub, Docker, web URL, and API URL. Scaffold importers become test scope when their behavior ships.
- The `054-url-check-onboarding` feature is integrated: branch `055-playwright-workload` fast-forwarded to commit `501ac17` ("feat(monitoring): complete URL check onboarding (spec 054)"), so the 055 base now contains the committed 054 first-instance recovery, composite URL Check auth fields, and preserve-versus-reconfigure changes.
- CI fans browser execution into `chromium-desktop` shards and a separate Firefox/WebKit smoke lane behind one aggregate `e2e` gate.
- Reports, generated certificates, storage states, test credentials, and local environment files remain ignored beneath this folder.

## Run contract

These commands are executable from this directory:

| Command | Intended behavior |
| --- | --- |
| `pnpm run e2e` | Preflight, create the isolated stack and fresh data, run the full suite, write reports, and tear down. |
| `pnpm run e2e:debug` | Start the same stack and retain it for investigation. |
| `pnpm run e2e:down` | Stop and remove only the workload's named Compose project. |

The implementation session must keep these commands synchronized with the actual scripts and [`quickstart.md`](quickstart.md).
