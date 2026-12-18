# Contract: settings and importer policy API

## `PATCH /api/v1/settings` (existing)
Body gains optional `requireOpenshiftTarget: boolean` (strict; unknown keys rejected). Permission `settings:update` (ADMIN). Response `{ settings }` includes the key. Audit: `entityType settings`, `action updated`, `changes` includes `requireOpenshiftTargetPrevious` and `nonCompliantOpenshiftConfigs` when the key is present in the patch.

## `GET /api/v1/settings` (existing)
`settings.requireOpenshiftTarget` (boolean, default `false`) added to the `AppSettings` schema.

## `GET /api/v1/settings/importer-policy` (new)
Permission `settings:update` (ADMIN). Side-effect free.
```json
{ "policy": { "requireOpenshiftTarget": true, "nonCompliantConfigCount": 3 } }
```
`nonCompliantConfigCount` is `0` when the setting is off. 401 anonymous, 403 non-admin.

## Error code
`TARGET_REQUIRED` — HTTP 400 `{ code, message }`; added to core `ERROR_CODES`, `docs/api.md` error table and ADR-138 Amendment 10.
