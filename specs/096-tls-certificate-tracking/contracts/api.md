# Contract: API changes (ADR-104 — update `docs/openapi.yaml` in the same change)

1. `AttentionItem.kind` enum += `CERTIFICATE_CHANGED`.
2. `POST /api/v1/components/{id}/certificate/acknowledge`
   - `x-permission: component:update`, session required.
   - 200 `{ component }` with updated `details.acknowledgedAt`; idempotent.
   - 404 `NOT_FOUND` when the Component is not a certificate Component; 401/403 standard.
   - Body: none (reject unknown fields).
3. Component `details` for certificate Components documented as free-form object (no schema change to `GET /components/{id}`).
No new controlled error codes.
