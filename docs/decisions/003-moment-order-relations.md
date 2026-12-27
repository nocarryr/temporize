# Decision 003: Moment ordering relations

## Status

Accepted for the first relational consistency slice; revisitable as richer constraints are introduced.

This decision describes the initial order-only analysis. The current domain
also supports optional calendar offsets on `before` and `after` relationships
and on Moment reference bounds; those offsets require separate calendar
evaluation and are not checked by the order-only projection.

## Decisions

- The initial authored moment predicates are `before`, `after`, `atOrBefore`, `atOrAfter`, and `at`.
- `before` and `after` are strict ordering assertions; `atOrBefore` and `atOrAfter` are inclusive ordering assertions; `at` asserts the same temporal position.
- These predicates describe ordering only. They do not encode a duration, offset, calendar, or precision.
- A minimum reference bound becomes `after` or `atOrAfter`; a maximum reference bound becomes `before` or `atOrBefore`. Extracted relationships retain the specification ID and provenance.
- Any cycle containing a strict ordering assertion is contradictory. Cycles composed only of inclusive ordering and `at` assertions are consistent.
- This checker concerns authored temporal constraints, not calculation dependencies. Dependency-cycle diagnostics remain a separate engine concern.
- The checker reports one deterministic cycle witness per contradictory component, with the participating moment and constraint IDs; it does not enumerate every possible cycle.

## Consequences

The model preserves the user's original predicate and subject/reference direction. The engine can normalize the predicates for consistency checking without converting moments or durations into a numeric time scale. Exact temporal values, relative offsets, range propagation, and calendar-aware durations remain separate implementation steps.
