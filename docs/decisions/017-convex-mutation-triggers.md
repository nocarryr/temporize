# Decision 017: Convex mutation triggers

## Status

Implemented.

## Context

Database integrity checks and cascading deletion logic were previously
distributed across individual Convex mutations.

This made consistency dependent on which application mutation was used
to modify a record. It also duplicated related cleanup and validation
logic across multiple mutation handlers.

The implementation introduces centralized Convex mutation triggers
using `convex-helpers/server/triggers`. Registrations and handlers are
defined in `convex/functions.ts` alongside the wrapped function exports.

## Decisions

- All Convex queries, mutations, and actions must be registered through
  the centralized exports in `convex/functions.ts`.
- Public and internal mutations must both use the trigger-wrapped
  database context.
- Direct imports of query, mutation, and action definitions from
  `convex/_generated/server` are prohibited outside the centralized
  registration module. ESLint enforces this restriction.
- Consider triggers for database invariants and relationship maintenance
  that should apply across multiple write paths. Keep operation-specific
  validation and authorization in the appropriate helpers and mutations.
- Trigger handlers own the implemented deletion restrictions and cascading
  cleanup rather than duplicating them across application mutations.
- A Duration insert or update must have exactly one authored specification:
  components, bounds, or an unresolved marker. The trigger uses the existing
  `validateStoredDuration` persistence helper.
- Trigger failures must propagate from the originating mutation. Integrity
  enforcement and related cleanup remain in the same atomic database
  operation; callers must not catch an integrity failure and continue.
- Cascading deletion must follow the ownership hierarchy:
  Project → Timelines → Timeline-owned records.
- Individual entity deletion must respect existing references and
  constraints. Referenced entities cannot be deleted until their
  dependencies are removed.
- Removing a source Moment must also remove its outgoing
  moment-reference records, without deleting the referenced Moments.
- Trigger-side queries and cleanup operations should use appropriate database
  indexes and bounded reads. A bounded read does not by itself bound total
  work when a handler loops over multiple batches.

## Current scope

The current implementation handles deletion restrictions, cascading cleanup,
and Duration specification shape on insert and update.

Other creation and update validation currently remains in the existing
mutation and helper modules. In particular, constraint endpoint checks and
maintenance of Moment bound-reference records have not moved to triggers.
Authentication, authorization, ownership checks, input parsing, and
operation-specific validation remain with their current handlers.

The archive parser checks domain ID uniqueness across the project archive.
The current trigger implementation does not enforce that rule, or general
database-wide uniqueness, on writes.

## Execution and limits

The wrapped database writer performs a write before running its handlers.
Trigger-originated writes can enqueue further handlers, which execute in
breadth-first write order. Related handlers may observe intermediate state
while the queue is being processed. An uncaught handler failure rejects the
mutation and rolls back its transaction.

The triggers apply to writes through the wrapped public and internal mutation
contexts. Raw database writers, the dashboard, `npx convex import`, and
`ctx.innerDb` in a trigger bypass them. Existing read-side validation remains
necessary for records written through bypasses or before a trigger existed.

Project deletion queues Timeline deletion, which removes Duration constraints
before Durations and removes Moment constraints and bound-reference records
before Moments. The Timeline handler deletes Durations and Moments through
`ctx.innerDb`, bypassing their individual deletion triggers after removing the
relevant dependent records. This avoids redundant per-entity reads during the
cascade. Direct Moment and Duration deletions through wrapped mutations still
run their individual checks. Future handlers on those tables should account
for this cascade bypass.

Each cascade query takes at most 100 records, but the loops and their recursive
handlers run within the originating transaction. Total reads, writes, and
execution time remain subject to Convex transaction limits; archive record
limits are not a general cap on database size.

## Consequences

The implemented checks run consistently for writes through the wrapped
mutation contexts, regardless of which such mutation initiates the change.
They do not constitute complete database-wide referential integrity.

Individual mutation handlers can focus on application-level
authorization, input validation, and the requested operation rather
than duplicating relationship cleanup and deletion restrictions.

Future schema changes that introduce new relationships or
entity dependencies must consider their corresponding trigger
behavior, including deletion restrictions and cascading cleanup.

All future Convex mutations must use the centralized registration module to
participate in trigger enforcement.
