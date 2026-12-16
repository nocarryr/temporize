# Decision 014: Versioned JSON project archives

## Status

Version 2 is implemented in serialization and Convex import/export. Version 1
archives remain accepted for backward compatibility; current Convex exports use
version 2.

## Decisions

- Use the `temporize-project` format discriminator and explicit versions `1`
  and `2`.
- Store one project as nested timelines, exact date-only Moments with one
  authored specification each, and same-timeline order-only constraints.
- Version 2 keeps the version-1 records unchanged and additionally requires
  defined calendar durations and duration constraints on every timeline.
  Duration expressions contain one or more year, month, week, or day
  components with safe integer values. Duration-constraint references are
  resolved only against Moments and durations in the same timeline.
- Preserve domain entity, assertion, and constraint IDs plus authored
  provenance, including the optional authored source. Exclude Convex IDs,
  owner IDs, and persistence timestamps.
- Import creates a new project and preserves the archive's domain IDs; it does
  not merge into or overwrite an existing project.
- Reject unsupported fields, malformed records, duplicate domain IDs, invalid
  dates, and references outside their timeline rather than silently dropping
  information.
- Require domain IDs to be unique across every project record. Bound one
  archive to 1,000 combined records (including durations and duration
  constraints in version 2) and 500,000 UTF-8 bytes. The serializer enforces
  both limits, and Convex export bounds database reads to the same record cap.

## Consequences

Version 1 remains a backward-compatible import contract, while current
round-trips use version 2 so persistence and serialization cover calendar
durations. Metadata, multiple specifications per Moment, bounded or relative
specifications, cross-timeline relationships, anchors, and additional entity
kinds require another schema extension. The limits avoid unbounded work in one
Convex transaction. Import creates a new owner-scoped project atomically;
export is available from the project's timeline workspace, while import is
available from the project list.
