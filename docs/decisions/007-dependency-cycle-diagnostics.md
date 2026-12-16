# Decision 007: Dependency-cycle diagnostics

## Status

Accepted for the initial dependency graph slice; revisitable as calculation planning develops.

## Decisions

- A calculation dependency is a directed edge from a derived result to an input it depends on.
- Dependency cycles are reported as dependency diagnostics, not as temporal constraint contradictions.
- A cycle report identifies the involved entity references and dependency edges. It does not silently break the cycle or replace source specifications.

## Consequences

The engine can expose dependency diagnostics independently from moment-order consistency. Callers can derive these edges from calculation provenance and decide how to block or present affected results.
