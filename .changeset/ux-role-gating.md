---
"componode": patch
---

Role-gated reads and catalog read fixes (spec `117-bugfix-ux-role-gating`):

- **Product health can change after upgrading** for instances with a manual
  environment override: health now groups them by the overridden environment,
  not the one the importer reported.
- VIEWER and EDITOR can browse Importers; credential names are shown to ADMIN
  only.
- The dashboard summary no longer returns expiring-credential or offline-agent
  items to non-ADMIN users, and the Recent activity card is ADMIN-only. A failed
  activity read is shown as an error instead of an empty feed.
- A product page lists all of its own pending suggestions;
  `GET /api/v1/suggestions` accepts a `productId` filter.
