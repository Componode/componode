# Research

- **Role source on the server**: the route passes `req` user role into the
  service. Redaction in the service keeps the 20-item cut correct. Rejected:
  filtering the response in the route (cut already applied). Ratified in:
  ADR-142 decision 5.
- **Non-ADMIN activity card**: hidden, not an explanatory placeholder; ADR-142
  keeps the feed ADMIN-only and `docs/ux.md` hides what a role cannot reach.
- **Product suggestions**: sweep all pages filtered by product (existing
  `fetchAllPages` helper) instead of one capped page, so a product with more
  than 100 is still complete.
- **`productId` with `kind=dependency`**: rejected, since that queue has no
  product; silently ignoring it would contradict ADR-095.
- **Health**: ADR-144 decision 1; ADR-112 formula untouched, so no ADR text
  changes.
