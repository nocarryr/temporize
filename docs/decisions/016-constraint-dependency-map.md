# Decision 016: Constraint and dependency map

## Status

Accepted for the initial connected constraint workspace. Its navigable-list UI
has since been replaced by the [workspace POC](../initial-ui-poc.md); the
decisions below describe the original implementation.

## Decisions

- Show loaded authored Moment order relationships, Duration relationships, and
  Moment-reference bounds as typed relationships. Moment endpoints share the
  workspace's transient selection with the timeline and editing controls.
- Select loaded order and Duration relationships by typed record identity, and
  Moment-reference bounds by Moment record, assertion, and minimum/maximum
  side. The rail marks loaded endpoint Moments with their authored roles. This
  selection is independent of Moment selection and can be cleared.
- Resolve selected relationships and endpoints from the current pages; report
  stale or unloaded selections and missing or unloaded endpoints explicitly.
- Distinguish references absent from fully loaded pages from those that may
  simply be unloaded. Report incomplete pages rather than presenting the map
  or its cycle warnings as complete.
- Warn about cycles in loaded Duration start-to-end and authored
  Moment-reference bound dependencies. These cycles are structural, not
  necessarily contradictions; order-only relationships are excluded. List the
  participating loaded relationships and link to their editors.
- Provide edit links from loaded relationships to their existing forms, including
  Moment-reference bounds. Navigation opens collapsed bound editors and moves
  focus to the form. If a target is no longer available, report that explicitly.
- Link each loaded, valid Duration in a relationship to its existing entity
  editor; missing, unloaded, or invalid Durations cannot be edited from the map.
- Link loaded Moment endpoints to their existing editors and synchronize the
  Moment selection when navigating there.
- Share the Duration and Duration-relationship pages between the map and
  DurationManager so every displayed Duration relationship has a loaded form,
  even when more pages remain.

## Consequences

The map is a navigable list, not yet a graphical constraint builder. Existing
forms remain the authoring and editing surface; broader dependency types and
graphical interaction remain future work.
