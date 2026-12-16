# Temporize — Architecture & Domain Model Exploration

## Current architectural direction

The working direction is a TypeScript application backed by Convex, with the temporal domain model and calculation logic kept independent of infrastructure.

### Deployment and backend

- **Convex** is the leading backend choice.
- Use Convex for persistence, backend functions, authentication, authorization checks, reactive queries/subscriptions, and rate limiting.
- Keep authorization close to the data operations: queries and mutations enforce project ownership, collaborator access, and operation-level permissions.
- Convex functions remain the authoritative boundary for persisted changes. Client-side calculations improve responsiveness, but mutations validate inputs and enforce invariants.
- Prefer managed infrastructure over operating a custom API server, database, authentication service, or synchronization layer.
- Keep the schema conventional and domain-oriented. Avoid making Convex-specific identifiers or storage concepts fundamental to the portable domain model.
- Production deployment is a later lifecycle concern, not an initial development prerequisite. Defer production environment setup until the application has matured enough to justify deployment.
- When deployment becomes appropriate, use Netlify for the web application and follow the established Convex/Netlify integration guidance for builds and deployments rather than introducing a custom deployment pipeline.

### Client and source of truth

The guiding separation is:

> The client owns the experience; Convex owns the authoritative persisted state.
>

No specific UI framework has been selected. Choose the framework based on the application's actual needs, including the interaction complexity of the constraint and timeline views, performance, accessibility, and maintainability. Do not treat the provisional monorepo layout or framework-specific tooling preferences as a framework decision.

The client can maintain a responsive working representation and optimistically calculate derived fields while editing. Convex stores the source data and, where useful, durable projections of calculated results. Derived projections should be reproducible from the underlying source specifications and constraints rather than becoming the only copy of the truth.

Offline editing/draft recovery may be worth exploring later; reactive persistence alone does not constitute a complete offline-first design.

### Monorepo direction

Use pnpm workspaces so the client and Convex backend can import the same foundational logic.

A possible starting layout:

```
temporize/
├── apps/
│   └── web/                 # Web application and interactive UI (framework TBD)
├── packages/
│   ├── core/                # Domain primitives, types, invariants
│   ├── engine/              # Temporal calculations and constraint resolution
│   └── serialization/       # Canonical project format and import/export
├── convex/                  # Schema, queries, mutations, actions, auth
├── pnpm-workspace.yaml
└── package.json
```

This is a proposal, not a finalized package boundary. In particular, `core` should define what domain concepts are; `engine` should define how they are evaluated. Serialization may ultimately live in core or a separate package depending on its scope.

Keep the temporal engine independent of Convex so it can be tested without a deployment and reused by the client, backend, CLI, or a future alternative persistence layer.

Use pnpm’s workspace catalogs for shared dependency versions rather than defining the same dependencies independently in multiple sub-packages.

### Development tooling and engineering standards

- Use Oxlint as the preferred linter, with type-aware linting enabled where supported.
- Prioritize correctness and prevention of problematic practices over stylistic enforcement. Rule coverage should include TypeScript best practices, general JavaScript/TypeScript correctness, and framework-specific best practices where applicable.
- If React is selected, include React and hooks best-practice rules. Include Convex-specific rules through `@convex-dev/eslint-plugin`.
- A separate formatter is optional; formatting is not currently a priority and should not drive tooling choices by itself.
- Maintain a shared base TypeScript configuration, with package-specific `tsconfig` files extending it. Use high strictness throughout and apply recommended compiler settings appropriate to each package's domain. Avoid weakening settings without a documented reason.
- Use Vitest as the preferred test runner, including with `convex-test`.
- Treat the core domain model and temporal engine as the authority for domain correctness. Convex and the client should reuse that logic rather than independently reimplementing domain rules.

### Testing expectations

- Test domain logic thoroughly across combinations of entity types, relationships, constraints, and specifications, including exact, unresolved, bounded, relative, and absolute cases.
- Cover dependency chains, constraint interactions, cycles, contradictions, boundary conditions, invalid configurations, and feasible-range calculations.
- Include calendar-aware duration cases, especially mixed-unit duration definitions that Temporal.Duration cannot safely balance or normalize without an appropriate `relativeTo` context. Verify that authored expressions are preserved when they cannot yet be evaluated or balanced, and that calculations use an appropriate anchor when required.
- Use property-based testing where it adds value, particularly for combinations of temporal relationships and constraint resolution.
- Use `convex-test` to test authorization on both permitted and denied paths; query and mutation behavior; input validation; project ownership and collaborator permissions; and consistency between the persistence layer and the core domain model.
- Prefer tests that assert externally observable domain semantics and expected results over tests coupled to internal implementation details.

### Continuous integration

When CI is introduced, it should run linting, TypeScript type checking, automated tests, and build validation. CI is a planned development practice; production deployment and production environment setup remain deferred until the project reaches an appropriate level of maturity.

### Portability and interchange

- Treat JSON as the likely canonical project interchange format, with an explicit schema/version.
- Prefer ISO 8601 / Temporal-compatible duration strings for human-readable duration serialization where they preserve the intended components (for example, `P7Y3M11D`), but do not make this an absolute requirement.
- Keep anchor/reference context, calendar, precision, defined-versus-derived status, and provenance in the surrounding structured data; an ISO duration string alone does not capture all Temporize semantics. Be mindful that some Temporal-supported ISO 8601 extensions (such as combining weeks with other units) may not be accepted by every external parser.
- Support exports such as Mermaid, CSV, JSON, and YAML as appropriate.
- Preserve source assertions, relationships, constraints, provenance, and metadata in portable project data.
- A future backend migration should require an adapter/mapping, not a rewrite of the temporal domain model.

## Project structure, timelines, and interaction model

The following are proposed product/domain decisions to guide the next design pass; details remain open where noted.

### Project as the root container

A **Project** is the top-level user-facing container for a Temporize workspace of temporal reasoning. It owns or scopes the project's timelines, temporal entities, constraints/relationships, metadata, and project-level settings. Persistence identifiers and backend implementation details should not leak into the portable domain model.

A project should be independently nameable and portable, with its contents exportable as one coherent unit. The exact ownership boundary for entities and constraints that participate in relationships across timelines remains to be defined.

### Timelines as named, independently meaningful groups

A **Timeline** should be a named, self-standing temporal context within a Project, rather than merely a visual filter over one global list. It should have its own identifiable temporal content and one or more anchors where appropriate.

Timelines should also be linkable. In particular, one Timeline's Anchor may be related directly to an Anchor in another Timeline. This provides a way to express temporal relationships between otherwise separate contexts without requiring the timelines to be merged into one chronology.

The inter-timeline link should be an explicit, typed relationship/constraint, preserving which anchors are connected and what temporal assertion is being made. The semantics of shared entities, cross-timeline constraints, and whether a Timeline can be reused across Projects remain open design questions.

### Two complementary interactive views

The application should provide two distinct but connected primary views, each optimized for a different task:

- **Constraint view:** define, inspect, visualize, and edit temporal entities and the relationships/constraints between them. This view should make dependencies, references, constraint cycles, unresolved values, and conflicts understandable. It is the primary workspace for expressing the model.
- **Timeline view:** visualize and interact with the temporal arrangement and feasible ranges of events/moments. This view should make chronology, duration, overlap, uncertainty, and relative placement easy to understand, and support appropriate direct editing of temporal information.

These are not separate models or duplicate data stores. They are different interactive projections of the same underlying Project data and resolution state. Selecting an entity or relationship in one view should be able to identify/highlight the corresponding item in the other. Editing in either view should update the same underlying specification, subject to validation and recalculation.

The precise visualization and editing affordances are open UI design questions; avoid assuming the constraint view is only a static graph or the timeline view is only a read-only Gantt chart.

### Identity, semantic names, and entity-type recognition

Every persisted domain entity should have a stable, immutable, unique identifier, independent of its display name. IDs are for identity and references; they should not be used as the primary human-facing label and should not change when an entity is renamed.

Entities should also have user-defined semantic names that communicate their meaning in the model (for example, “OA begins telling her story”). Names are for human recognition and may be edited without breaking references. The design should not assume names are globally unique; selection and disambiguation should use context such as entity type, containing Timeline, or other useful metadata when names collide.

The UI should make entity types immediately distinguishable wherever entities appear, especially in relationship editors and dependent-entity selectors. Use consistent type labels and visual treatments (such as icons or shapes, with color as a supplementary cue rather than the only cue). Selection results should clearly communicate both the semantic name and the entity type, and ideally its Timeline/context, so users can confidently choose the intended dependency.

References and relationships must store stable entity IDs, never display names. Renaming an entity must not invalidate or silently redirect any existing relationship.

## Domain model: emerging concepts

The central problem is not simply storing dates and durations. Temporize models temporal assertions and relationships whose combined constraints establish what can and cannot be true.

### Candidate entities and concepts

These are working concepts; not all are necessarily first-class persisted entities.

- **Moment:** an identifiable point in time.
- **Event:** an occurrence with temporal extent; may ultimately be modeled as a composite of start/end Moments and a duration relationship.
- **Anchor:** a known or partially known temporal reference point.
- **Temporal constraint / relationship:** an assertion describing how temporal entities relate.
- **Temporal specification:** what is known or asserted about a temporal value.
- **Resolution:** calculated feasible values or intervals derived from the specifications and constraints.
- **Provenance:** where an assertion came from and whether it is directly specified or inferred.

**Duration** should be a first-class entity. Distinguish a **Defined Duration** from a **Derived Duration**:

- **Defined Duration:** a duration supplied or explicitly asserted in the model. It may be exact, fuzzy/unresolved, or bounded by a range or relational constraints. “Defined” describes its origin, not its precision or certainty.
- **Derived Duration:** a duration produced by the engine from other temporal entities, specifications, and constraints. It is a calculated output, not a replacement for the original defined assertions.

These are best treated as distinct dimensions from precision: either kind of duration may resolve to an exact value or remain a range. A defined duration can be calendar-relative (for example, “7 years, 3 months, and 11 days”) and may require an anchor to interpret or balance. Preserve the original expression and its anchor/context separately from any normalized or derived result.

### Three kinds of temporal specification

The same broad distinction should apply to Moments, Events, Anchors, and temporal relationships.

1. **Exact / known value**
    - A value is asserted to be known precisely.
    - Examples: a Moment is on a specified date; a Duration is exactly 3 days.
2. **Fuzzy / unresolved value**
    - A value is not currently known or cannot yet be resolved.
    - It may still be constrained by other facts and relationships.
    - “Unknown” does not mean “unconstrained.”
3. **Bounded / range**
    - A value is constrained by limits, which may be absolute or relative.
    - Examples: a Duration is at least 1 day and no more than 1 month; a Moment falls between two other Moments.

A value can be initially unresolved and later become calculable as other constraints are added. Preserve the distinction between:

- **Specified:** what the source data explicitly asserts.
- **Derived:** what the engine infers from the full constraint set.
- **Unresolved:** what remains undetermined.

Do not overwrite original specifications with derived values.

An open question is whether an exact value should be a distinct semantic type or a special case of a range whose minimum equals its maximum. One possible compromise: preserve the semantic distinction in the domain model while allowing the calculation engine to normalize both into interval mathematics internally.

### Constraints and references are relational

Every entity should be able to reference other entities. References should be a universal domain capability, not a special mechanism available only to constraints or particular primitive types. A Moment may refer to another Moment; a Duration may refer to another Duration, Moment, or Event; an Event may refer to Moments and Durations; and an Anchor may refer to another Anchor or other temporal entities. The specific meaning of each reference should be typed and explicit.

Bounds and temporal specifications can therefore refer to other entities rather than requiring every value to be an absolute timestamp or fixed duration. This creates a dependency/constraint graph.

For example:

- Moment A is known.
- Moment B occurs 5–10 days after A.
- Moment C occurs exactly 20 days after A.
- Moment D occurs after B and at least 1 day before C.

The engine can derive feasible positions for B and D without either needing an independently specified absolute date.

Relative bounds should be able to reference other temporal entities, not just literal numbers. This is central to the model's expressiveness.

### Distinguish dependency and constraint graphs

These concepts overlap but may not be identical:

- **Dependency graph:** which values/calculations depend on other values.
- **Constraint graph:** which entities are connected by assertions that must be jointly satisfied.

Cycles must be detected and surfaced to the user. A cycle in the dependency graph may prevent the engine from safely resolving values in dependency order, but it is not automatically proof that the temporal assertions are contradictory. The engine should distinguish a dependency cycle from an unsatisfiable constraint set. Cycles should be reported with clear warnings that identify the involved entities and relationships, explain the calculation impact, and indicate what needs attention. The application should treat affected entities/results differently while the cycle remains unresolved—for example, retain user-entered specifications, mark derived values as blocked or provisional, and avoid presenting stale or incomplete calculations as authoritative. Whether a cycle can be solved as a simultaneous constraint system, or must be explicitly broken by the user, remains an engine-design question.

## Temporal vocabulary and expression semantics

Prefer established semantics from JavaScript's Temporal API wherever they fit, rather than inventing a separate date/time arithmetic vocabulary.

Potentially useful Temporal concepts include:

- `Instant`, `PlainDate`, and `PlainDateTime` for different kinds of known temporal positions.
- `Temporal.Duration` for temporal quantities.
- `.until()` and `.since()` for differences between known temporal values.
- `.add()` and `.subtract()` for offsets.
- `Temporal.*.compare()` for comparisons where supported.

Temporal handles date/time representation and arithmetic; Temporize adds uncertainty, relational constraints, dependency resolution, and consistency checking.

Important caveat: Temporal durations are calendar-aware. Months, days, and hours are not always interchangeable fixed elapsed quantities; interpretation can depend on the calendar and reference point. The engine should follow Temporal's duration-balancing rules rather than inventing its own conversions. In particular, balancing or totaling calendar units such as years, months, and weeks requires an appropriate `relativeTo` value (for example, a `Temporal.PlainDate` or `Temporal.PlainDateTime`). Do not flatten every duration to milliseconds or convert calendar units without the required context.

A compound expression such as “7 years, 3 months, and 11 days” is valid as a defined duration expression. To evaluate it, apply its calendar components relative to an anchor date, then derive the resulting date or elapsed difference as needed. Temporal's `Duration.add()` cannot directly add calendar durations without a reference point; the calendar-aware approach is to apply durations successively to an anchored date and calculate the difference from the start. Preserve the authored components even when a derived result can be normalized.

For example:

```tsx
const start = Temporal.PlainDate.from("2016-02-09");
const end = start
  .add({ years: 7 })
  .add({ months: 3 })
  .add({ days: 11 });
const derived = end.since(start, { largestUnit: "years" });
```

The anchor and overflow behavior are part of the interpretation and should not be silently discarded.

### Anchored duration composition is the only permitted calendar-arithmetic path

When multiple calendar-relative durations must be applied in sequence, Temporize may compose them through a real temporal anchor using successive `Temporal.PlainDate.add()`, `Temporal.PlainDateTime.add()`, or `Temporal.ZonedDateTime.add()` operations, as appropriate to the temporal type. This permits related duration expressions to be calculated together without attempting ambiguous direct arithmetic on `Temporal.Duration` objects.

- Preserve each defined duration and its original authored expression; do not replace the inputs with a normalized aggregate.
- Preserve the anchor and the order in which duration components/expressions are applied. Sequential application is not guaranteed to be equivalent to combining components into one duration, especially where calendar overflow/constraining behavior is involved.
- Use Temporal's specified calendar arithmetic and balancing behavior. Do not invent conversion rules, assume fixed month/year lengths, or silently convert calendar units to elapsed units.
- A real, sufficiently precise anchor is required whenever the operation depends on calendar context. Without one, retain the expression as defined but unresolved; do not guess a reference date or manufacture a derived result.
- Record the calculation chain as provenance for derived Moments or Durations so the engine can explain how the result was obtained.

This is a domain rule intended to keep both implementations and AI-assisted modeling from inventing their own duration arithmetic semantics.

### Prefer explicit temporal language over ambiguous arithmetic

Expressions such as:

```
D >= B + 1 day
D <= C - 1 day
C = A + 20 days
```

are mathematically compact but obscure whether A, B, C, and D are Moments, Durations, or something else.

A more approachable expression vocabulary uses explicit temporal verbs:

- D occurs at least 1 day after B.
- D occurs at least 1 day before C.
- C occurs exactly 20 days after A.

The engine can translate these statements into its internal mathematical representation without losing the original relationship semantics.

Potential predicate vocabulary to explore:

- **before / after**
- **at** (same temporal position)
- **within** (between temporal boundaries)
- **minimum separation**
- **maximum separation**
- **exact separation**

Potential structural relationships are distinct from temporal predicates:

- Event X begins at Moment A.
- Event X ends at Moment B.
- The elapsed time from A to B describes the event's duration.

Keep these distinctions clear when designing the domain model.

## A promising constraint shape

An early conceptual TypeScript sketch:

```tsx
interface TemporalConstraint {
  subject: TemporalEntity;
  relation: "before" | "after" | "equal";
  reference: TemporalEntity;

  minimum?: Temporal.Duration;
  maximum?: Temporal.Duration;
}
```

Example interpretation:

```tsx
{
  subject: momentB,
  relation: "after",
  reference: momentA,
  minimum: Temporal.Duration.from({ days: 5 }),
  maximum: Temporal.Duration.from({ days: 10 }),
}
```

Meaning: Moment B occurs between 5 and 10 days after Moment A.

This is a promising sketch, not a finalized API. In particular, the model still needs to account for:

- Relative bounds that reference other temporal entities.
- Exact separation versus minimum/maximum separation.
- Calendar-aware duration semantics.
- Multiple independent assertions about the same pair of entities.
- Assertion provenance and confidence.
- How constraints are combined and how conflicts are explained.

A possible future extension might express an upper boundary relative to another Moment, such as “B occurs at least one day before C.” Avoid prematurely forcing this into the initial interface; first establish the underlying semantics.

## Open design questions

1. **Duration variants:** What exact shape and semantics should Known Duration and Constrained Duration have, including relative bounds and references?
2. **Exact versus degenerate range:** Should exact values and ranges with equal endpoints remain distinct semantic types?
3. **Relative bounds:** What is the cleanest way for a minimum/maximum bound to reference another Moment, Event, Anchor, or temporal value?
4. **Predicate vocabulary:** What is the smallest intuitive set of temporal verbs that can express the needed relationships without a special primitive for every combination?
5. **Events:** Are Events composites of start/end Moments, or do they need their own independent temporal specification?
6. **Anchors:** Are Anchors a distinct entity type, or are they Moments with a particular role and provenance?
7. **Constraint consistency:** How should the engine represent feasible intervals, unresolved values, contradictions, and cycles?
8. **Multiple assertions:** How do we retain independent source assertions while calculating their combined feasible intersection?
9. **Precision and calendars:** How should date-only, local date-time, absolute instants, calendar durations, and elapsed durations interact?
10. **Client/backend calculation boundary:** Which calculations should be optimistic in the client, and which derived projections should be persisted or recomputed authoritatively?

## Working principles

- Keep the domain model independent of Convex and other infrastructure.
- Prefer explicit temporal semantics over opaque arithmetic expressions.
- Preserve original assertions separately from derived results.
- Treat unknown values as potentially constrained, not automatically unconstrained.
- Model relationships and bounds as composable constraints.
- Make the engine capable of explaining why a value has a particular feasible range or why a constraint set is contradictory.
- Favor a small, coherent foundational vocabulary over a large collection of special-case primitives.
- Use Temporal API semantics wherever appropriate, while recognizing that Temporize solves a different problem: reasoning over incomplete and relational temporal information.
