# Decision 014: Versioned JSON project archives

## Status

Accepted as the standalone version-1 serialization contract; Convex integration
is pending.

## Decisions

- Use the `temporize-project` format discriminator and explicit version `1`.
- Store one project as nested timelines, exact date-only Moments with one
  authored specification each, and same-timeline order-only constraints.
- Preserve domain entity, assertion, and constraint IDs plus authored
  provenance. Exclude Convex IDs, owner IDs, and persistence timestamps.
- Import creates a new project and preserves the archive's domain IDs; it does
  not merge into or overwrite an existing project.
- Reject unsupported fields, malformed records, duplicate domain IDs, invalid
  dates, and references outside their timeline rather than silently dropping
  information.
- Bound one archive to 1,000 combined timeline/Moment/constraint records and
  500,000 UTF-8 bytes. The standalone serializer enforces these limits; the
  future Convex import/export path must retain them.

## Consequences

Version 1 preserves the data the application currently supports. Metadata,
multiple specifications per Moment, bounded or relative specifications,
cross-timeline relationships, durations, anchors, and additional entity kinds
require a later versioned schema extension. The limits avoid unbounded work in
one Convex transaction.
