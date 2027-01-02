---
"componode": patch
---

Remaining role gaps (spec `118-bugfix-role-gaps`):

- **Non-ADMIN users now see a general reason for a failed import**, such as
  "Credential problem", instead of the full error text, which could name an
  Import Agent or a credential. ADMIN sees the same text as before.
- Import Agent names are no longer returned to VIEWER and EDITOR on importer,
  run, monitoring setup or URL Check reads. Entity history of agents and
  credentials is ADMIN-only.
- Importer screens no longer request credentials for other roles, and creating
  or editing an importer is offered to ADMIN only.
- The Importers page no longer crashes while an importer's latest run is still
  pending or running.
- VIEWER is no longer offered importer actions it cannot perform.
