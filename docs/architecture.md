# Architecture Guide

*Fundamental architectural principles, responsibilities, and boundaries.*

## 1. Purpose

This document defines the intended architecture of Temporize. It describes what the system should be, rather than documenting the current state of its implementation.

Its purpose is to establish clear responsibilities and boundaries between architectural layers, provide a consistent basis for implementation decisions, and prevent domain logic from becoming scattered across unrelated parts of the application.

These principles should remain stable over time. Changes to the fundamental architecture should be deliberate and reflected in this document. This is an architectural reference, not an implementation or migration plan.

## 2. Architectural overview

Temporize consists of three primary architectural layers:

1. **Persistence Layer** — stores and retrieves authored information.
2. **Temporal Domain Layer** — defines, interprets, and resolves temporal information.
3. **Presentation Layer** — communicates temporal information to users and external consumers.

```mermaid
---
config:
  layout: dagre
---

flowchart TB
    subgraph P["Persistence Layer"]
        DB["Schema & Documents"]
        Q["Queries & Mutations"]
        S["Persistence Adapters"]
        DB --- Q
        Q --- S
    end

    subgraph D["Temporal Domain Layer"]
        C["Core: Domain Types & Contracts"]
        E["Engine: Domain Behavior & Resolution"]
        R["Canonical Temporal Representation"]
        C --> E
        E --> R
    end

    subgraph UI["Presentation Layer"]
        W["Application & Workspace UI"]
        F["Formatting & Descriptions"]
        V["Timeline & Graph Views"]
        X["Exports & Visualizations"]
        W --> F
        W --> V
        W --> X
    end

    P -->|"Authored data"| D
    D -->|"Resolved domain model"| UI
    UI -->|"User changes"| P
```

The diagram illustrates conceptual responsibilities and information flow, not necessarily individual packages or direct runtime dependencies.

## 3. Persistence Layer

**Responsibility: Store and retrieve authored information reliably.**

This layer owns the persisted representation of workspaces and their entities.

### Belongs here

- Database schema definitions.
- Persisted document types and inferred public document aliases.
- Queries and mutations.
- Persistence-specific validation.
- Serialization and deserialization adapters.
- Mapping between persisted documents and domain inputs.
- Materialized or cached projections, when appropriate.

### Does not belong here

- Temporal resolution algorithms.
- Interpretation of chronological relationships.
- Derivation of dates or durations.
- Determination of exactness, uncertainty, or provenance.
- Domain-level temporal calculations.
- UI formatting or presentation logic.

The persistence layer should preserve authored information faithfully. Calculated information may be persisted for performance, but must remain distinguishable from its authored source.

Serialization is a boundary concern. The domain model should not be weakened or shaped around the limitations of the persistence system.

## 4. Temporal Domain Layer

**Responsibility: Define what temporal information means and determine what can be known about it.**

This is the conceptual heart and foundational layer of Temporize.

It consists of two closely related responsibilities:

- **Core:** Defines domain entities, types, contracts, constraints, and temporal concepts.
- **Engine:** Implements the behavior that interprets those concepts, resolves constraints, and derives temporal information.

### Belongs here

- Domain entities and relationships.
- Temporal specifications and constraints.
- Strongly typed Temporal primitives and representations.
- Chronological ordering and duration semantics.
- Resolution and constraint propagation.
- Exactness, uncertainty, and feasible ranges.
- Derivation and provenance.
- Contradiction and unresolved-state analysis.
- Canonical temporal representations.

### Does not belong here

- React components or hooks.
- Database queries or mutations.
- Persistence-specific serialization.
- UI selection state.
- Graph layout algorithms.
- Locale-specific display strings.
- CSS, visual styling, or other presentation concerns.

### Foundational requirements

The Temporal Domain Layer is the foundation upon which all other layers depend. Its importance is not measured by how independently it can operate, but by the correctness and clarity of the contracts it provides to the rest of the system.

It must maintain rigorous standards for:

- **Type safety:** Models, inputs, intermediate values, and return types must be strongly and explicitly typed. Avoid `any`, ambiguous structures, and unnecessary type assertions (such as `as` casts).
- **Semantic clarity:** Types should communicate what information represents, not merely how it happens to be stored.
- **Completeness:** Domain operations should return enough information for consumers to use their results without independently reconstructing domain meaning.
- **Correctness:** Temporal behavior and edge cases must be carefully specified and validated.
- **Test coverage:** Domain behavior should have comprehensive tests, including boundary conditions, contradictory constraints, unresolved inputs, and complex relationships.
- **Determinism:** Domain transformations should be pure and predictable wherever practical.

The domain layer should not force consumers to understand its internal calculation mechanisms in order to use its results.

### Canonical temporal representation

The domain layer must provide one authoritative mechanism for constructing the interpreted temporal model.

This mechanism should accept the relevant authored entities and relationships as inputs and return a fully populated, strongly typed representation of their temporal meaning.

The representation should communicate:

- What temporal primitive an entity represents.
- Its chronological position, duration, or feasible range.
- Whether its value is exact, bounded, or unresolved.
- Whether the information was specified or derived.
- The precision and scope of an interpreted range, without implying global
  attainability from a local calculation.
- The provenance and relationships contributing to the result.
- Whether a meaningful temporal value is available.

Representations must preserve actual Temporal primitive types rather than reducing values to strings. Runtime type identifiers must also preserve the identity of Temporal values when different types appear in mixed collections.

The representation must also preserve the identity and all non-temporal fields of its input entities. The Temporal Domain Layer interprets temporal meaning; it must not cause unrelated authored entity information to be lost from the representation.

The canonical builder must be a pure function. It must not perform database queries, depend on React state, or introduce side effects.

**There must be one authoritative interpretation of temporal information.** Other consumers should use its output rather than independently reconstructing chronology, duration, exactness, or derivation.

## 5. Presentation Layer

**Responsibility: Communicate temporal information to users and external consumers.**

The presentation layer consumes the resolved domain model and decides how to display it.

### Belongs here

- React components and hooks.
- Workspace and selection state.
- Locale-aware date and duration formatting.
- Human-readable labels and descriptions.
- Graph and timeline layout.
- Mermaid generation and visualization.
- UI-specific projections and view models.
- Export formatting and presentation-specific serialization.

### Does not belong here

- Independent temporal resolution.
- Reimplementing domain constraint logic.
- Resolving Moment references to determine their temporal meaning.
- Determining whether a date is exact or derived.
- Reconstructing feasible ranges.
- Interpreting authored specifications independently of the domain layer.

Presentation code may decide *how* to communicate a value. It must not independently decide *what that value means*.

## 6. Architectural principles

### One source of temporal truth

There must be one authoritative interpretation of an entity's temporal meaning. Multiple consumers must not develop independent representations of the same information.

### Do not compensate for missing domain functionality

If functionality belongs in the Temporal Domain Layer but does not yet exist there, it should not be independently implemented in the persistence or presentation layer merely because it is currently unavailable.

Instead, identify the missing domain capability and extend the appropriate domain component.

The absence of an implementation in the correct layer is not justification for placing it in the wrong one.

### Strong typing is foundational

The Persistence Layer and Temporal Domain Layer must both maintain rigorous type-safety guarantees, each according to its own responsibilities. The Persistence Layer must accurately model and validate stored data and boundary conversions; the Temporal Domain Layer must express temporal semantics through precise domain types and contracts. Neither layer should weaken its type guarantees to accommodate the other.

Consumers should not need to infer missing types, reconstruct relationships, or interpret ambiguous values.

### Separate meaning from presentation

The domain layer provides structured semantic information. The presentation layer turns that information into readable text, visualizations, and interactions.

### Preserve authored information

Derived values must never obscure or replace original authored specifications and provenance.

### Prefer explicit semantics

A point, a feasible range, a duration span, and an unresolved value are different concepts. They should not be represented by ambiguous combinations of optional fields or inferred from presentation strings.

### Keep transformations pure

Where practical, domain operations should be deterministic functions of their inputs. Data retrieval, state management, and side effects belong outside those operations.

### Optimize without compromising domain correctness

Caching, materialization, incremental resolution, and other performance optimizations may be introduced as needed. They must not create competing sources of temporal truth.

---

*This document describes the intended architecture. Existing implementation details and historical design decisions provide context, but do not override these principles.*
