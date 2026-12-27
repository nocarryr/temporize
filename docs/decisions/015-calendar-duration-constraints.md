# Decision 015: Initial calendar-duration constraints

## Status

Accepted for the portable exact-date calculation slice.

## Decisions

- A defined calendar Duration is a named entity with a stable ID, an ordered
  authored expression, and authored provenance.
- An explicitly unresolved calendar Duration retains its identity and authored
  provenance but has no expression or bounds. Relationships that depend on
  it remain unresolved until sufficient authored information is supplied.
- An authored duration constraint references a start Moment, an end Moment,
  and a Duration by typed IDs. A defined Duration asserts that applying its
  expression or bounds to the start constrains the end.
- A known date anchor yields a candidate end and its calculation steps. If an
  end date is asserted, compare it with the candidate and report consistency
  or contradiction; without an asserted end, the candidate is only a derived
  value, not a complete analysis of the model.
- Without a sufficiently precise anchor, retain the assertion as unresolved;
  never infer an anchor. Any backward calculation must use a verified preimage
  of the authored calendar expression. Forward provenance records the start,
  duration, and constraint as inputs.
- A known end can anchor a backward calculation through a defined exact
  Duration. Reverse the ordered components, calculate the complete set of
  valid start dates under Temporal's constrained calendar arithmetic, and
  validate candidate dates by evaluating the authored expression forward.
  Month/year clamping can produce multiple valid starts; preserve that finite
  range and do not claim an exact date unless the preimage is a singleton.
  Provenance records the end, duration, and constraint as derived inputs.
- Portable bounded Durations retain separately authored minimum and maximum
  expressions and inclusive or exclusive endpoints. With an exact date anchor,
  evaluate each expression independently in its authored order; compare only
  the resulting dates, never unanchored calendar quantities. A bounded
  relationship can derive a date range or check an asserted end. The resulting
  date-only range is contradictory if it contains no representable day.
- Duration conversion is explicit and preserves entity identity, provenance,
  and references. An exact expression converts to matching inclusive bounds;
  converting bounds to an exact expression uses a chosen saved endpoint and
  discards its inclusivity and any other bound.
- Given two exact date-only Moments, a derived Duration records the signed
  calendar-day difference, both endpoints, and derived provenance. This does
  not infer a years-and-months expression or replace authored Durations.
- Finite date-only ranges can produce an inclusive range of signed elapsed
  calendar days only when their endpoints are independent and every
  combination is possible. The caller must establish that independence;
  same-Moment inputs, unbounded and empty ranges remain unresolved. Exclusive
  bounds are converted to representable dates without overflowing Temporal.
- Portable network resolution follows exact calendar relationships forward
  from known dates, checks competing candidates and literal Moment bounds, and
  keeps derived values separate from authored specifications. Dependency cycles
  and their downstream results remain blocked rather than being treated as
  contradictions or inverted.
- Acyclic graph portions can also propagate backward from independently
  asserted finite terminal ranges, relationship by relationship. A missing,
  bounded, unsupported, or ambiguous relationship does not discard other
  valid inverse results; known candidates are intersected with authored
  Moment bounds and competing candidates, while unresolved portions remain
  unresolved. A finite inverse range is retained without claiming a singleton
  date. Ends blocked by dependency cycles or known contradictions are not
  inverse anchors. Finite, two-sided day/week Duration bounds can also be
  inverted from a singleton end date. Signed, ordered components and exclusive
  endpoints are supported. Each intermediate bound-expression step must be
  representable for every candidate start; otherwise inversion remains
  unresolved rather than publishing a partial range or a contradiction.
  One-sided and calendar-unit bounds, non-singleton end ranges, and
  self-relationships remain unsupported for bounded inversion.
- Date-only ordering propagation also detects an empty finite interval
  between adjacent dates, even when its endpoints differ but are exclusive.
- From an exact start date, bounded relationships can produce feasible end
  ranges. Intersect independent ranges and literal bounds, preserving their
  provenance. A finite bounded anchor can propagate forward through day/week
  expressions; month/year expressions still require a singleton anchor.
  Non-singleton range chains remain unresolved because interval intersections
  alone do not account for correlations between dependent paths. Contradictions
  from known inputs remain reportable even if other inputs are unresolved.
- Combined calendar and Moment analysis checks derived dates against supplied
  Moment ordering constraints and can verify relative bounds when both dates
  are exact, including singleton ranges established by ordering propagation,
  without rewriting authored assertions. A matching propagated bound can add
  provenance without invalidating an independently established calendar date;
  a singleton narrowed from an unverified calendar envelope alone does not
  establish attainability. Other missing or blocked inputs
  remain unresolved. Derived origin is distinct from the model's resolution
  and consistency assessments.
- A bounded inline span's attainable-range precision is not exact unless its
  authored bound expressions can be evaluated in order for every enumerated
  start used to establish that precision.
- An independent order-only projection can anchor a calendar root when its
  feasible date range contains exactly one representable date. The projection
  uses authored Moment specifications and supplied order/reference constraints
  only, never calendar-derived ranges. It must have no order contradiction or
  missing references; the calendar network must have no cycle or previously
  known contradiction. Roots with incoming calendar edges or conflicting
  literal assertions are excluded. A root with relative bounds, including an
  authored singleton, can be used only if every bound is explicitly checked against a
  singleton reference date from that same independent order projection,
  including bounds that do not determine the root's projected endpoints.
  The calendar-only resolver retains its relative-bound diagnostic; combined
  checks resolve it only when the bounds are actually checked.
  Order-derived provenance records assertion and ordering constraint IDs, and
  includes the checked relative assertions and their reference projections;
  forward calendar results retain that provenance and the relationship chain.
  Original Moments and their authored assertions are never rewritten. Missing
  and unsupported calendar dependencies remain unresolved.

## Consequences

The workspace persists and exposes exact, bounded, and unresolved Durations
and their relationships; version-5 project archives preserve unresolved
Durations.
Duration diagnostics and the elapsed calendar-day difference between two
independently authored exact Moment dates are displayed per relationship.
The elapsed value is a separate calculation, not a replacement for the
authored Duration or a validation of the complete model. The workspace no
longer displays the independent authored-input elapsed-day envelope; the
domain calculation remains available under its independence precondition.
Portable combined analysis projects derived calendar ranges through ordering
constraints and uses independently order-projected singletons as conservative
root anchors, but does not feed calendar-dependent projections back into
resolution or fully resolve relative Moment bounds. Bounded and unresolved
Moment assertions are persisted and editable, subject to the limitations in
decision 014. Derived calendar-day values are not persisted or included in
archives. Persisted derived Duration entities, mixed precision, and
cross-timeline relationships remain future work.
