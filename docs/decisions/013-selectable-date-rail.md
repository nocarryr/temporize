# Decision 013: Selectable date rail

## Status

Accepted for the initial date-only timeline projection.

## Decisions

- Display exact date-only Moments in chronological order on a horizontally
  scrollable date rail.
- Use equal visual spacing and state clearly that spacing is not an elapsed-time
  scale; no interval length is inferred from card positions.
- Moment selection is shared by the rail, Moment list, and relationship list.
  Separately selecting a loaded order, Duration, or Moment-reference bound
  identifies each loaded endpoint on the rail, with subject/reference,
  start/end, or bound owner/referenced Moment labels.
  Relationship selection does not replace the independently selected Moment.
- Allow relationship selection from the timeline as well as the constraint map,
  using the same transient selection and only loaded relationships.
- Derive relationship endpoints from the current pages. Identify unavailable
  endpoints and stale or unloaded relationships instead of inventing markers;
  allow relationship selection to be cleared.
- Provide a direct link from the selected rail Moment to its existing editor.
- Selection is transient UI state and is not persisted.
- Show derived dates and calculated bounds from combined calendar and ordering
  analysis without changing authored values. Distinguish derived from
  specified results without inferring model consistency from their origin;
  dates within calculated bounds may not all be attainable.
- Suppress calculated results until all relevant paginated Moments, Durations,
  and relationships are loaded. Further pages are loaded explicitly.

## Consequences

The rail orders authored exact dates first; it does not position derived dates
or ranges proportionally. A proportional time axis and graphical interval
rendering remain future work.
