# Decision 008: Generic moment range propagation

## Status

Accepted for the comparator-only interval propagation slice.

## Decisions

- Moment ordering constraints project known interval endpoints through the graph. For `A <= B`, A's lower endpoint propagates to B and B's upper endpoint propagates to A; strict edges make each propagated endpoint exclusive.
- Propagated endpoints retain assertion and relation constraint IDs so an empty interval can report all causes contributing to its final lower and upper boundaries.
- Optional derived range seeds retain their source constraint IDs and identify
  the derived Moment separately, without creating authored assertions. The
  caller retains the derivation details for that Moment.
- Missing moments remain explicit unresolved references. Range propagation does not substitute values for them.
- The projection deliberately uses only the caller's temporal value comparator. It does not choose a concrete Temporal value representation or implement calendar arithmetic.
- A generic interval cannot detect domain-specific gaps between distinct endpoints, such as days absent from a discrete calendar. Consequently, a non-empty projected interval is necessary-but-not-complete evidence of satisfiability.

## Consequences

Consumers receive deterministic propagated intervals and empty-range diagnostics for moment order constraints, including relative specification bounds and supplied derived ranges. Complete domain satisfiability remains separate work.
