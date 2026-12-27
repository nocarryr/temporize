# Initial implementation plan and handoff

## Purpose and guardrails

This is the maintained handoff for the initial implementation, not a
replacement for [the project outline](../project-outline.md). The outline
remains the product end goal and must not be changed to match an incomplete
implementation. Record domain decisions in [decisions](./decisions/), and
update this plan when scope or status changes. Historical commit-by-commit
progress and session-specific operational notes are intentionally omitted.

Prioritize correctness. Keep the portable domain and engine independent of
Convex, and reuse their rules in both the client and backend. Persist authored
assertions separately from derived calculations and their provenance. Calendar
expressions retain their authored component order and require an appropriate
real anchor; never flatten calendar durations to fixed elapsed units or assume
fixed month or year lengths. A dependency cycle is not automatically a
contradiction, and incomplete or contradictory analyses must not be presented
as authoritative.

The constraint editor needs a substantially better usability baseline before
work begins on the full timeline view. Mutation-time projection of derived
Moment values, potentially using Convex triggers, is future work and does not
block the initial phase 4 handoff.

## Implementation history

The initial implementation history runs from scaffold commit `fc6f532` through
bounded-inverse commit `5327eb1`, inclusive. To inspect it in chronological
order, run `git log --reverse --oneline 5e65d96..5327eb1`. The handoff
document itself and later work are outside that fixed range; use
`git log --reverse --oneline 5327eb1..HEAD` for subsequent commits and
`git log --diff-filter=A -- docs/initial-implementation-plan.md` to find the
commit that first adds this document.

## Status

1. **Scaffold and Convex handoff — complete.** The pnpm workspace, React/Vite
   app, TypeScript, ESLint, Vitest, documentation, and Convex setup are in place.
2. **Application boundary — complete for the initial slice.** Convex Auth,
   owner-scoped project lifecycle, server-side checks, and backend tests exist.
3. **Portable domain foundation — complete for the initial slice.** Stable
   identity, typed references, specifications, provenance, and separate authored
   and derived values are in place. Richer entity kinds and reference semantics
   remain future work.
4. **Temporal resolution — date-only initial slice complete.** The
   bounded-inverse and generated-regression follow-ups are included and the
   repository checks have passed; broader temporal resolution remains future work.
5. **Connected views — started, not complete.** The primary workspace uses a
   resizable inventory, selected-item editor, and dependency graph for one
   timeline at a time; it is not the full set of views described in the outline.
   The [workspace POC](./initial-ui-poc.md) guides this UI, rather than the
   older phase 5 sequence below.
6. **Portability and readiness — started, not complete.** Versioned JSON
   archives and CI exist; broader portability, identity, and release work remain.

## Phase 4: initial handoff endpoint

Phase 4's endpoint is the **date-only, conservative-resolution slice**, rather
than every temporal capability in the outline. Its handoff criteria are:

- Exact, unresolved, and bounded authored Moment specifications and defined
  exact, bounded, and unresolved calendar Durations remain distinct from
  calculated results.
- Supported acyclic exact calendar relationships resolve forward and backward
  from sufficiently precise anchors across ordered year, month, week, and day
  components. Unique results are exact; ambiguous inverse dates remain
  ranges. A resolvable graph portion is not discarded just because another
  relationship cannot resolve.
- Exact-anchor bounded Durations provide forward ranges. Finite two-sided
  day/week bounds can also be inverted from an exact end, including signed
  ordered components and exclusive endpoints, within representable date
  limits. Supported order/range interactions preserve the documented
  conservative behavior. Unsupported cases remain explicitly unresolved
  rather than being guessed.
- Missing references, impossible bounds, conflicting assertions, dependency
  cycles, and calendar overflow are reported without conflating cycles with
  contradictions or overwriting authored input.
- Focused engine regressions cover the above, including the five-Moment
  backward-resolution case, partial graphs, calendar boundaries, and bounded
  Duration behavior. Run the repository's applicable lint, typecheck, test,
  and build checks for the handoff; report failures and build warnings.
- The remaining limitations and the chosen scope are documented here and in
  [calendar-duration decisions](./decisions/015-calendar-duration-constraints.md).

Deterministic generated tests cross-check exact inverse results against forward
evaluation near month ends, leap days, and date limits, including mixed signs
and ordered components. Bounded inverse cases are also checked against forward
evaluation. These samples are regression coverage, not a proof of completeness.

### Engine handoff notes

- [calendarDurations.ts](../packages/engine/src/calendarDurations.ts) applies
  expressions in order. Exact inverse evaluation reverses the order, preserves
  ambiguous calendar preimages, and checks candidates against forward
  arithmetic. Bounds are endpoint expressions, not fixed elapsed conversions.
- Bounded inversion is deliberately narrower: both bounds must contain only
  day/week components and the end range must be a singleton. The inverse range
  uses inclusive whole-day endpoints and records the end, Duration, and
  constraint in derived provenance. If any candidate would overflow at an
  intermediate step, the entire inverse stays unresolved; don't silently clip
  it and claim completeness. Cycles, self-relations, one-sided bounds, and
  month/year bounds are not solved by this path.
- For day/week inversion, the inclusive start interval reverses the duration
  bounds: an exclusive maximum advances the earliest start by one day, and an
  exclusive minimum moves the latest start back by one day. Check every
  component prefix against Temporal limits, not just the net offset; mixed-sign
  expressions can overflow and then return to an otherwise representable date.
- [calendarResolution.ts](../packages/engine/src/calendarResolution.ts)
  identifies structural cycles separately, processes acyclic portions
  backward and forward, intersects candidates with authored literal bounds,
  and preserves independently resolvable portions. Non-singleton range chains
  remain unresolved because interval overlap alone does not establish joint
  satisfiability.
- [calendarModel.ts](../packages/engine/src/calendarModel.ts) combines calendar
  and order analysis. Independently order-derived singleton roots may anchor
  calendar work only when their references are verified; calendar-dependent
  order projections are not fed back into the resolver.
- The web projection waits for all required pages and distinguishes derived
  results from specified values without inferring consistency from their
  origin. Authored Moment specifications in persistence are not rewritten with
  derived values. Archives preserve authored data, not derived calendar
  projections.
  See [archive decisions](./decisions/014-versioned-json-project-archives.md).
- Persisted Moments support exact, unresolved, and literal or same-timeline
  Moment-reference bounded ISO date-only specifications. Moment relationships
  are order predicates within a timeline; calendar Duration constraints are
  supported separately. Cross-timeline relationships, mixed temporal precision,
  and time zones remain future work.

### Future temporal implementation

- Support additional safe propagation through bounded Durations, non-singleton
  month/year anchors, correlated paths, and calendar-dependent order projections.
  General relative Moment bounds are not fully resolved today.
- Design mixed temporal precision, local and zoned date-times, calendars, and
  elapsed versus calendar duration semantics. Do not silently coerce precision.
- Define richer relative Duration bounds and references, additional temporal
  entity kinds, and cross-timeline relationships. Preserve the outline's open
  questions until their semantics are decided.
- Extend derived Duration support beyond the existing signed elapsed-day
  calculations; decide how derived Duration entities and projections are
  persisted and archived. Mutation-time projection must remain reproducible
  from source assertions.
- Expand property-based and integration coverage as semantics stabilize.

## Phase 5: future connected views

The existing workspace is a starting point, not completion of this phase.

1. Refine the constraint editor first: make authoring, editing, reference
   selection, dependency direction, cycles, contradictions, unresolved
   states, and accessibility understandable for realistic projects. Preserve
   meaningful labels, keyboard navigation, pagination diagnostics, and
   owner-scoped persistence. Improve the ability to manage multiple assertions.
2. Once that baseline is usable, design and implement the timeline view:
   chronological and proportional positioning, feasible ranges, uncertainty,
   duration/overlap, and suitable direct editing. The existing rail is not a
   proportional timeline.
3. Keep selection and edits synchronized through shared model and resolution
   state rather than a second source of truth. Include focused domain, backend
   authorization, UI, and end-to-end round-trip tests as features are added.
4. Extend persistence and archives alongside new entity and relationship
   shapes; do not silently drop unsupported data.

## Phase 6: future portability and readiness

- Extend versioned archives to preserve supported assertions, relationships,
  provenance, metadata, anchors, and calendar context. Maintain deliberate
  backward compatibility and reject unsupported data explicitly; see
  [archive decisions](./decisions/014-versioned-json-project-archives.md).
  Consider other export formats only where useful.
- Expand domain, integration, and accessibility validation. CI already runs
  lint, typechecks, tests, and build; keep it aligned with new functionality.
- Near release readiness, introduce required method-appropriate user identifiers
  without inventing email addresses or breaking existing accounts and project
  ownership. Use an optional field, authentic collection/backfill, verification,
  and only then enforcement; test signup, migration, login, and ownership.
- Near deployment readiness, add Google OAuth alongside the existing method.
  Obtain configuration and credentials from the user through appropriate
  secure channels; define and test verified identity and account linking rather
  than assuming automatic linking or domain restrictions. Never commit secrets.
- Defer production deployment and environment setup until the product is ready;
  distinguish development and production targets and obtain the required
  authorization for production actions.

## Working practices

Use the commands and tooling in [CONTRIBUTING.md](../CONTRIBUTING.md). Consult
installed Convex documentation before editing Convex code. Preserve the
repository's authorization and data-validation boundaries, choose focused
checks for changes, and use broader checks for handoff. Do not put credentials,
deployment-specific values, private project data, or session permission logs in
repository planning documents.
The current package boundaries are a starting organization, not immutable
architecture; revisit them as domain and serialization responsibilities evolve.
