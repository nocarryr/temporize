# Decision 001: Portable domain foundation

## Status

Accepted for the initial domain package; revisitable as the engine semantics mature.

## Decisions

- Domain IDs are opaque branded strings. New IDs are UUID-backed; imported IDs are preserved and are not tied to Convex IDs or another storage format.
- Named entities keep a stable ID, a discriminating kind, and an independently editable semantic name. References pair the stable ID with its kind, never the display name.
- Authored temporal specifications have three explicit forms: exact, unresolved, and bounded. A bounded specification can use literal endpoints or direct references, with inclusive/exclusive boundaries.
- A moment retains a list of independent authored specifications rather than collapsing multiple source assertions into one value. Each specification has its own stable ID and provenance.
- Authored specifications and derived values are separate types. Derived values carry input references and an optional method so calculated data does not replace source assertions.
- The core package remains generic over temporal values and entity kinds. It does not choose date/time representations, entity schemas, solver behavior, or persistence details.
- This first range shape handles direct bounds only. Offsets, predicate vocabulary, richer relative constraints, and how multiple assertions combine remain engine design work; they are not inferred from a bound reference.

## Consequences

The initial core package can be imported by the client and backend without depending on Convex. It establishes identity and authored-versus-derived boundaries while leaving calendar arithmetic, constraint resolution, and the open questions in the project outline for later phases. The outline remains unchanged.
