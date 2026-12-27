# Decision 012: Order-only Moment constraints

## Status

Accepted for the initial constraint-authoring slice.

This document records the initial implementation, not the complete current
constraint contract. Moment relationships can now carry optional calendar
offsets for `before` and `after`, and Moment reference bounds can also carry
offsets. Order-only analysis does not evaluate these offsets.

## Decisions

- The first persisted Moment-to-Moment relationships use the existing
  `before`, `after`, `at`, `atOrBefore`, and `atOrAfter` predicates.
- These assertions express temporal ordering only. They do not include elapsed
  offsets, duration bounds, calendar arithmetic, or cross-timeline references.
- Each authored assertion is stored independently with a stable domain ID and
  stable Moment entity IDs. Multiple assertions between the same Moments are
  allowed; editing an assertion preserves its ID.
- A constraint can reference Moments only in its owning project and timeline.
- A Moment cannot be deleted while an authored constraint references it.
  Remove the relevant constraints first; deleting the parent Timeline or
  Project removes its constraints as part of the cascade.

## Consequences

The UI can use the existing order-consistency and exact-value analysis without
inventing duration semantics. Cross-timeline relationships, relative offsets,
and richer assertion provenance remain future decisions.
