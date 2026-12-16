# Decision 009: Initial calendar-duration evaluation

## Status

Accepted for calendar durations evaluated against a `Temporal.PlainDate`.

## Decisions

- Portable authored calendar-duration expressions contain ordered year, month, week, or day component entries. Their authored order and individual components are retained; the engine does not normalize them or replace them with an aggregate duration.
- The engine evaluates an ordered expression list by applying every component with a separate `Temporal.PlainDate.add()` call, passing `{ overflow: "constrain" }` explicitly. Every step retains its start, end, expression, component, and indices in the authored sequence.
- Without a `Temporal.PlainDate` anchor, evaluation is explicitly unresolved and retains the authored expressions. It does not manufacture an anchor or derive an end date.
- Elapsed calendar days are derived from the anchored start and calculated end with Temporal date difference semantics. They are a derived result, not a flattened representation of the authored expressions.
- Temporal validation is not duplicated in Temporize. Invalid component values and other invalid `PlainDate` additions surface as Temporal errors.

## Consequences

This slice intentionally selects no global comparison semantics between date, date-time, instant, or mixed-precision values. It implements only `Temporal.PlainDate` evaluation and does not add local date-time or instant support.

Calendar arithmetic depends on the anchor, calendar, authored order, and overflow policy. Sequential constraining can differ from a combined add (for example, adding one month twice can move an end-of-month date differently from adding two months at once). Non-ISO calendars and large or signed calendar components retain Temporal's behavior. A missing anchor therefore remains unresolved rather than being assigned a hypothetical calendar interpretation.
