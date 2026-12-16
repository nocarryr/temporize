# Decision 013: Selectable date rail

## Status

Accepted for the initial exact-date timeline projection.

## Decisions

- Display exact date-only Moments in chronological order on a horizontally
  scrollable date rail.
- Use equal visual spacing and state clearly that spacing is not an elapsed-time
  scale; no interval length is inferred from card positions.
- Moment selection is shared by the rail, Moment list, and relationship list.
  Selecting either endpoint of a relationship highlights the related assertion.
- Selection is transient UI state and is not persisted.

## Consequences

The initial timeline view communicates ordering while the model only supports
exact date-only Moments. A proportional time axis and feasible-range rendering
remain future work once their semantics are supported.
