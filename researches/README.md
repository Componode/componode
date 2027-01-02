# Research tracking

This directory holds research, review, planning, and gap-register documents.
This README defines their tracking format. ADRs live in `adrs/` and keep their
own format; `architecture-decisions.md` is the ADR index, not a research
document.

Every research, review, planning, or gap-register Markdown document directly
under `researches/` MUST carry one **Research tracking** block immediately
after the title, before the Purpose or any legacy status prose. The block is
the authoritative lifecycle summary. Longer prose may explain detail, but it
must agree with the block.

## Required header

Copy this block and replace only the values:

```markdown
> **Research tracking**
> - **Status:** `awaiting-grilling`
> - **Grilling:** `pending`
> - **Decisions:** none
> - **Implementation:** none
> - **Refreshed by:** none
> - **Superseded by:** none
> - **Next action:** `grill`
> - **Last reviewed:** YYYY-MM-DD
> - **Resolution:** One sentence naming the evidence, remaining scope, or reason.
```

Keep the field names and order unchanged so a reviewer can scan or grep them.
Use links for documents and specs where useful. `none` means exactly that; do
not omit the field.

## Controlled values

### Status

| Value | Meaning |
| --- | --- |
| `draft` | Still being written; do not act on it yet. |
| `awaiting-grilling` | Research is complete enough to review, but its open decisions have not been grilled. |
| `awaiting-spec` | Grilling or owner review settled the design, but the ADR/spec artifacts do not exist yet. |
| `specified` | A spec exists and implementation has not shipped. |
| `implemented` | The ratified or accepted scope shipped. Explicitly deferred or unapproved future ideas do not reopen it. |
| `partially-implemented` | Some accepted scope shipped, and a still-accepted remainder awaits evidence, specification, or implementation. |
| `rejected` | The owner or design review decided not to proceed. `Resolution` must say why. |
| `superseded` | Another research document, ADR, or spec replaced this document. Name the replacement in `Superseded by`. |
| `reference` | Evidence, landscape, or context that is not independently implementable and has no lifecycle of its own. |

### Grilling

Use `pending`, `partial`, `complete`, or `not-required`. Record the date in
`Resolution` or the body when it adds useful evidence.

### Next action

Use one controlled value:

| Value | Use when |
| --- | --- |
| `grill` | Open design decisions need the grilling skill or owner review. |
| `ratify-adr` | Decisions are settled but not yet recorded in an ADR. |
| `create-spec` | Ratified decisions are ready for `speckit-auto` specification. |
| `implement-spec` | A spec exists and remains unimplemented. |
| `review-evidence` | Implementation is waiting on measured evidence or a time/PR-volume gate. |
| `reverify` | The document is old or broad enough that each remaining item needs fresh verification before planning. |
| `none` | No action is expected. |

### Refreshed and superseded documents

- **Refreshed by** names follow-up research or review that materially improves,
  corrects, or refreshes this document while leaving it active. This is the
  tracking signal for an “improved” research document.
- **Superseded by** names the replacement when the document is no longer the
  active source. Use status `superseded` in that case.

## Lifecycle updates

Update the block in the same change that crosses a lifecycle boundary:

1. **Create research** as `draft` or `awaiting-grilling`.
2. **Finish grilling** as `awaiting-spec` with `Grilling: complete`; use
   `Next action: ratify-adr` when ADR work remains, otherwise `create-spec`.
3. **Create the spec** as `specified` with the spec in `Implementation` and
   `Next action: implement-spec`.
4. **Ship the implementation** as `implemented` with every shipping spec in
   `Implementation` and `Next action: none`. If accepted scope remains, use
   `partially-implemented` and name that scope in `Resolution`.
5. **Reject** as `rejected`, with the reason and decision source in
   `Resolution` or `Decisions`.
6. **Refresh or supersede** by updating both documents: the active document
   names the improvement in `Refreshed by`; a replaced document becomes
   `superseded` and names its replacement.
7. **Audit without a lifecycle change** by updating only `Last reviewed` and,
   when needed, clarifying `Resolution`.

## Audit procedure

Never mark implementation from the research text alone. Verify the current
state in at least one authoritative place: a shipped `specs/NNN-*/spec.md`,
`docs/roadmap.md`, the ADR index, or the current code. For importer research,
also check `packages/core/src/importer-registry.ts`; proposal text does not
make an importer exist.

For multi-item opportunity briefs and gap registers, mark the document
`partially-implemented` until every accepted item is either shipped or
explicitly rejected/deferred, and keep the per-item truth in the body. Do not
delete resolved entries; mark them in place so the evidence trail survives.
