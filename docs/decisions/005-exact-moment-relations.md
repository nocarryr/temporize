# Decision 005: Checking relations between exact moments

## Status

Accepted for the initial value-checking slice; revisitable as range propagation is added.

## Decisions

- A moment is treated as exact when its literal specifications intersect to a closed singleton, even if separate relative bounds remain unresolved. Those bounds must still be checked independently.
- Ordering relations are evaluated only when both referenced moments are exact. Constraints without two exact values remain explicitly unresolved.
- The caller supplies the value comparator; this check does not infer values from bounded ranges or perform temporal arithmetic.
- Structural ordering-cycle checks and exact-value checks remain separate analyses so unresolved values are not mistaken for dependency cycles or contradictions.

## Consequences

The engine can detect direct contradictions between known moment values while keeping bounded or referenced moments unresolved until relational propagation is implemented. Authored specifications and constraints remain intact as the source of the analysis.
