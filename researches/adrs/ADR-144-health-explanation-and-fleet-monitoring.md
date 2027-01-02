# ADR-144 — Health explanation, status writer, and fleet monitoring

> **Status:** Ratified (2027-01-02)
> **Research:** `researches/ux_frontend_evolution_research.md` (grilled 2027-01-02)
> **Amends:** ADR-034, ADR-112, ADR-123, ADR-126

## Context

The product health badge does not show which instances produced it, and nothing
records whether an importer or a URL Check last set an instance's status. The
rollup also reads the importer-reported `environment`, although ADR-034
Amendment 1 defines the effective value as `override ?? reported`, so relabelling
an instance as `PRODUCTION` does not change the headline. URL Checks can only be
read one Component at a time.

## Decision

1. **Health uses the effective environment.** The ADR-112 rollup groups
   instances by `environmentOverride ?? environment`. Its sources, ranking,
   production preference and empty semantics do not change.
2. **"Why this status?"** The badge opens an on-demand, paginated explanation
   produced by the same calculation as the badge. It lists the instances that
   counted, those in other environments and those excluded, each with its
   dependency path, status and observation time. Pagination never affects the
   verdict. No usable instance still means no data.
3. **Stored status writer.** Nullable columns on `component_instances` record
   what last wrote the status (an import run or a URL Check), its reference and
   the time. They are written with the status itself. Existing rows are not
   backfilled and read "Not recorded".
4. **Fleet URL Check read.** `GET /api/v1/url-checks` lists checks across
   Components with the ADR-130 envelope, server-side filters and batched
   summaries. It uses the existing per-check metric definitions and returns no
   fleet-wide average or percentile. It is authenticated, read-only and open to
   every role that can read checks today.
5. **Monitoring surfaces.** A Monitoring page under Overview lists the checks, a
   dashboard card links to matching filters, and Web/API importer detail gains a
   profile status tab on the same data. Checks are edited only through their
   ImporterConfig (ADR-126).
6. **Monitored share** is the number of eligible instances with at least one
   enabled URL Check over all eligible instances. An instance is eligible when it
   is not `GONE`, belongs to an active Component and has an http(s) URL.

## Consequences

- Health can change on upgrade for products with overridden instances. Decision 1
  ships in the first bugfix spec with a changeset that says so.
- One migration adds the writer columns; every status write path must set them.

## Amendments to earlier ADRs

- **ADR-034** — Amendment 1's effective environment applies to derived reads,
  not only to serialization.
- **ADR-112** — Amendment 2: effective environment and the explanation read.
- **ADR-123** — adds the cross-Component check list.
- **ADR-126** — status writes also record their writer.

## Rationale

An explanation computed separately from the badge would eventually disagree with
it. Guessing past writers from `lastSeenAt` would present inference as evidence.

## Alternatives considered

- **Explanation without a stored writer** — rejected: "what set this?" stays unanswered.
- **Backfill the writer** — rejected: it cannot be proven.
- **Dashboard card without a page** — rejected: no way to work through failing checks.
- **Use the reported environment** — rejected: it contradicts a human decision.
