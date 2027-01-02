---
"componode": minor
---

Dashboard, source freshness and attention worklist (spec `119-dashboard-attention-loading`):

- **Dashboard totals can drop after you upgrade.** Each total now counts what
  its list shows: retired products are left out, libraries and components whose
  instances are all `GONE` are no longer counted as components, and `GONE`
  instances are no longer counted as instances. Libraries and `GONE` instances
  have their own figures.
- The dashboard leads with what is broken and which Digital Products it
  affects: one row per item, with the full list on the new `/attention` page.
- Sources and importers show whether their data is fresh, stale, unscheduled or
  never imported, and can be filtered by it. Stale importers need attention.
- VIEWER is no longer offered **Run import** or **New product** on the
  dashboard.
- Pages load less: each page's code loads when opened, and the dashboard,
  sidebar, importer list and product page no longer download whole collections.
- VIEWER and EDITOR see unrecognised run error types as `RUNTIME_ERROR`, and a
  refused action now shows the permission message.
- **API change:** `GET /dashboard/summary` returns inventory totals only.
  Attention moved to `GET /dashboard/attention` and coverage to
  `GET /dashboard/gaps`.
