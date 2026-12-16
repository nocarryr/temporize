# Decision 004: Literal moment specification analysis

## Status

Accepted for the initial specification-resolution slice; revisitable as relational propagation is added.

## Decisions

- Exact assertions and literal endpoints from bounded assertions are intersected using the engine's generic range operation.
- Relative endpoint references are not treated as absent bounds. Their direction, inclusivity, and source specification ID are retained and keep the analysis unresolved; any intersection of available literal bounds is returned only as a known partial range.
- An empty specification list or unresolved assertions without literal bounds remain unresolved, not an unconstrained feasible interval.
- Contradictions among literal assertions remain contradictions even if the same set also contains unresolved relative references.

## Consequences

This analysis can safely combine immediately evaluable assertions without guessing reference values or calendar semantics. A later constraint solver can resolve the retained references and refine the partial range.
