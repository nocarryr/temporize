# Decision 013: Selectable date rail

## Status

Accepted for the initial date-only timeline projection.

## Decisions

- Display exact date-only Moments in chronological order on a horizontally
  scrollable date rail.
- Use equal visual spacing and state clearly that spacing is not an elapsed-time
  scale; no interval length is inferred from card positions.
- Moment selection is shared by the rail, Moment list, and relationship list.
  Selecting either endpoint of a relationship highlights the related assertion.
- Provide a direct link from the selected rail Moment to its existing editor.
- Selection is transient UI state and is not persisted.
- Show derived dates and feasible ranges from combined calendar and ordering
  analysis without changing authored values. Mark calculated results as
  conditional whenever the model is unresolved or contradictory.
- Suppress calculated results until all relevant paginated Moments, Durations,
  and relationships are loaded. Further pages are loaded explicitly.

## Consequences

The rail orders authored exact dates first; it does not position derived dates
or ranges proportionally. A proportional time axis and graphical interval
rendering remain future work.
