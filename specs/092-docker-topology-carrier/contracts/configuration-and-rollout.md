# Contract: configuration UX and rollout

## Ordinary importer form

The Docker manifest's generated JSON Schema exposes
`importObservedTopology` as a boolean defaulting to `false`. The existing
schema-driven create/edit form therefore renders it as a first-class switch
with the schema description as help text. It is not hidden in the Docker
advanced disclosure because it controls a major collection boundary.

Expected operator copy:

- label derived from the key: **Import observed topology**;
- meaning: import provider-reported engine placement, network attachments,
  and volume mounts for supported Docker workloads;
- default/off state: no topology collection claims are written.

No custom React widget or new API endpoint is required.

## Guided Docker setup

The guided setup remains a minimal transport/credential/schedule flow and is
not required to grow inventory-option steps in this feature. The Docker guide
must tell operators that observed topology can be enabled afterward by editing
the Docker importer configuration.

## Rollout semantics

1. Existing and new configs default off.
2. Enabling affects subsequent runs; immutable historical run payloads are not
   rewritten.
3. While enabled, carrier instances report complete supported topology or omit
   the field when exact resolution is impossible.
4. Disabling stops new writes and causes existing rows to be hidden by the
   core's current-binding visibility rule; it does not itself erase preserved
   rows.
5. Deleting the config leaves the Source unmonitored; topology visibility and
   disappearance reconciliation continue to follow spec-091 core semantics.

## Documentation obligations

`docs/importers/docker.md` must document:

- the default and exact config key;
- supported container facts and Swarm limitations;
- anonymous-volume behavior;
- `none`/unsupported network behavior;
- exclusions and sensitive data boundary;
- same-run resolution, hidden-on-disable behavior, and failed-run protection;
- Hub/Agent parity.

The generated contract table is refreshed through the owning docs generator,
not hand-edited.
