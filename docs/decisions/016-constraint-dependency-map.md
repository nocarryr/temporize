# Decision 016: Constraint and dependency map

## Status

Accepted for the initial connected constraint workspace.

## Decisions

- Show loaded authored Moment order relationships, Duration relationships, and
  Moment-reference bounds as typed relationships. Moment endpoints share the
  workspace's transient selection with the timeline and editing controls.
- Distinguish references absent from fully loaded pages from those that may
  simply be unloaded. Report incomplete pages rather than presenting the map
  or its cycle warnings as complete.
- Warn about cycles in the loaded Duration start-to-end calculation
  dependencies without calling them contradictions. Ordering and reference
  bounds are not included in this initial cycle view.

## Consequences

The map is a navigable list, not yet a graphical constraint builder. Existing
forms remain the authoring and editing surface; broader dependency types and
graphical interaction remain future work.
