# Decision 015: Initial calendar-duration constraints

## Status

Accepted for the portable exact-date calculation slice.

## Decisions

- A defined calendar Duration is a named entity with a stable ID, an ordered
  authored expression, and authored provenance.
- An authored duration constraint references a start Moment, an end Moment,
  and a defined Duration by typed IDs. It asserts that applying the expression
  to the start produces the end.
- A known date anchor yields a candidate end and its calculation steps. If an
  end date is asserted, compare it with the candidate and report consistency
  or contradiction; without an asserted end, the candidate is only a derived
  value, not a complete analysis of the model.
- Without a sufficiently precise anchor, retain the assertion as unresolved;
  never infer an anchor or invert calendar arithmetic. The derived provenance
  records the start, duration, and constraint as inputs.

## Consequences

The workspace persists and exposes defined Durations and their relationships;
version-2 project archives preserve them. Duration diagnostics are currently
per relationship and are not integrated with whole-model cycle and range
analysis. Moments still require exact dates. Unresolved Moments, bounded and
derived Duration entities, mixed precision, and cross-timeline relationships
remain future work.
