# Decision 014: Versioned JSON project archives

## Status

Version 7 is implemented in serialization and Convex import/export. Versions 1
through 6 remain accepted for backward compatibility. Convex exports the
lowest compatible version unless any group exists, in which case it exports
version 7, including when every group is empty.

## Decisions

- Use the `temporize-project` format discriminator and explicit versions `1`
  through `7`.
- Versions 1 and 2 store exact date-only Moments with one authored
  specification each, and same-timeline order-only constraints.
- Version 2 keeps the version-1 records unchanged and additionally requires
  defined calendar durations and duration constraints on every timeline.
  Duration expressions contain one or more year, month, week, or day
  components with safe integer values. Duration-constraint references are
  resolved only against Moments and durations in the same timeline.
- Version 3 preserves multiple authored Moment specifications, including
  unresolved values and literal or same-timeline Moment-reference bounds.
  Specifications count toward the record limit. References are indexed so a
  referenced Moment cannot be removed while another Moment depends on it.
- Version 4 also preserves bounded calendar Durations with an authored minimum,
  maximum, or both, including each ordered expression and endpoint inclusivity.
- Version 5 also preserves explicitly unresolved calendar Durations without
  inventing an expression or replacing authored data with derived results.
- Version 6 also preserves direct Moment duration specifications and
  relationship offsets.
- Version 7 adds independent project group definitions and optional group-name
  assignments on Moments and Durations. Empty groups are retained, and the
  assignment is organizational only; group membership is never part of the
  temporal domain model.
- Group names are project-local identity for archive references. Import creates
  definitions before entities and resolves assignments transactionally. Group
  database IDs are never serialized.
- Preserve domain entity, assertion, and constraint IDs plus authored
  provenance, including the optional authored source. Exclude Convex IDs,
  owner IDs, and persistence timestamps.
- Import creates a new project and preserves the archive's domain IDs; it does
  not merge into or overwrite an existing project.
- Reject unsupported fields, malformed records, duplicate domain IDs, invalid
  dates, and references outside their timeline rather than silently dropping
  information.
- Require domain IDs to be unique across every project record. Reject duplicate
  or empty group names and group references not defined in the same project.
  Bound one archive to 1,000 combined records (including group definitions,
  durations, specifications, and duration constraints where applicable) and
  500,000 UTF-8 bytes. The serializer enforces both limits, and Convex export
  bounds database reads to the same record cap.

## Consequences

Versions 1 through 6 remain backward-compatible import contracts. The workspace
can create unresolved Moments, edit existing assertions as literal or
same-timeline reference bounds, and convert a single bounded assertion to
exact or unresolved. Multiple assertions remain independently editable as
bounds; adding or removing assertions is not yet supported. Metadata,
cross-timeline relationships, anchors, and additional entity kinds
require further schema extensions. The limits avoid unbounded work in one
Convex transaction. Import creates a new owner-scoped project atomically;
export is available from the project's timeline workspace, while import is
available from the project list.
