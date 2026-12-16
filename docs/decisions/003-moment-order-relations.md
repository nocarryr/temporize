# Decision 003: Moment ordering relations

## Status

Accepted for the first relational consistency slice; revisitable as richer constraints are introduced.

## Decisions

- The initial authored moment predicates are `before`, `after`, and `at`.
- `before` and `after` are strict ordering assertions; `at` asserts the same temporal position.
- These predicates describe ordering only. They do not encode a duration, offset, calendar, or precision.
- A cycle of strict ordering assertions is contradictory. Cycles composed only of `at` assertions are consistent; an `at` group combined with a strict ordering within that group is contradictory.
- This checker concerns authored temporal constraints, not calculation dependencies. Dependency-cycle diagnostics remain a separate engine concern.
- The checker reports one deterministic cycle witness per contradictory component, with the participating moment and constraint IDs; it does not enumerate every possible cycle.

## Consequences

The model preserves the user's original predicate and subject/reference direction. The engine can normalize the predicates for consistency checking without converting moments or durations into a numeric time scale. Exact temporal values, relative offsets, range propagation, and calendar-aware durations remain separate implementation steps.
