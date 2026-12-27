# Decision 006: Moment-set analysis

## Status

Superseded: the initial integrated analysis API was removed after the canonical
temporal model replaced its consumers. The decisions below describe that
historical API.

## Decisions

- Moment analysis combines each moment's authored specification analysis with explicit constraints and constraints extracted from relative specification bounds.
- It checks ordering cycles independently from relations whose two endpoints have exact literal values.
- Missing referenced moments and unresolved specifications remain visible in the result rather than being treated as unconstrained.
- The aggregate status is `contradiction` if any sub-analysis finds a contradiction, otherwise `unresolved` if any reference or value remains unresolved, otherwise `consistent`.
- This API does not propagate ranges through ordering paths or calendar durations.

## Consequences

Consumers get one deterministic result containing per-moment specification analysis, structural relation diagnostics, exact-value checks, and missing references. The source specifications and constraints remain authoritative; this result is an analysis projection, not replacement state.
