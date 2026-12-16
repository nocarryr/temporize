# Decision 002: Literal range intersection

## Status

Accepted for the initial engine slice; revisitable as constraint resolution develops.

## Decisions

- The engine intersects literal ranges with optional lower and upper endpoints. Each endpoint carries its value and whether it is inclusive.
- Ordering is supplied by the caller through a comparator; the engine does not coerce values or assume a numeric time scale.
- Intersecting no ranges produces an unbounded feasible range, the identity result for intersection.
- Equal lower and upper values are feasible only when both endpoints are inclusive. An empty intersection returns a tagged contradiction result rather than throwing.
- Relative entity references, calendar-aware arithmetic, and explanations of which source assertions conflict remain outside this primitive.

## Consequences

This utility supports reusable interval calculations for values with a well-defined comparator without coupling the engine to Convex, a date representation, or fixed-duration conversions. Later resolution layers can add relative constraints and richer diagnostics while reusing or replacing this narrow primitive as needed.
