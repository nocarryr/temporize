# Decision 011: Exact date-only moments

## Status

Accepted for the next project/timeline vertical slice.

## Decisions

- A Moment initially accepts one authored, exact date-only value in the ISO
  `YYYY-MM-DD` form. The value is parsed as a `Temporal.PlainDate` with
  `overflow: "reject"` and persisted in its canonical ISO form.
- The initial UI does not provide an editor for unresolved or bounded
  specifications, constraints, times of day, calendars, or time zones.
- Every persisted Moment carries a stable domain entity ID and a stable
  assertion ID in addition to its Convex record ID. Editing the value or name
  preserves both IDs.
- Moments belong to an owner, project, and timeline. Parent deletion cascades
  to Moment records.

## Consequences

The first persisted slice is deliberately narrower than the domain model. Its
stable entity and assertion IDs allow later specifications and constraint
editing to extend the model without treating display names or Convex IDs as
domain references.
