import type { CalendarDurationExpression } from "@temporize/core";
import type { Temporal } from "@js-temporal/polyfill";

export interface CalendarDurationEvaluationStep {
  readonly expressionIndex: number;
  readonly componentIndex: number;
  readonly expression: CalendarDurationExpression;
  readonly component: CalendarDurationExpression["components"][number];
  readonly start: Temporal.PlainDate;
  readonly end: Temporal.PlainDate;
}

export type CalendarDurationEvaluation =
  | {
      readonly kind: "unresolved";
      readonly reason: "missing-anchor";
      readonly expressions: readonly CalendarDurationExpression[];
    }
  | {
      readonly kind: "resolved";
      readonly expressions: readonly CalendarDurationExpression[];
      readonly anchor: Temporal.PlainDate;
      readonly steps: readonly CalendarDurationEvaluationStep[];
      readonly end: Temporal.PlainDate;
      readonly elapsedDays: number;
    };

export function evaluateCalendarDurationExpressions(
  expressions: readonly CalendarDurationExpression[],
  anchor?: Temporal.PlainDate,
): CalendarDurationEvaluation {
  const authoredExpressions = [...expressions];
  if (anchor === undefined) {
    return {
      kind: "unresolved",
      reason: "missing-anchor",
      expressions: authoredExpressions,
    };
  }

  const steps: CalendarDurationEvaluationStep[] = [];
  let end = anchor;
  for (const [expressionIndex, expression] of authoredExpressions.entries()) {
    for (const [componentIndex, component] of expression.components.entries()) {
      const start = end;
      end = addComponent(start, component);
      steps.push({
        expressionIndex,
        componentIndex,
        expression,
        component,
        start,
        end,
      });
    }
  }

  return {
    kind: "resolved",
    expressions: authoredExpressions,
    anchor,
    steps,
    end,
    elapsedDays: anchor.until(end, { largestUnit: "day" }).days,
  };
}

function addComponent(
  date: Temporal.PlainDate,
  component: CalendarDurationExpression["components"][number],
): Temporal.PlainDate {
  switch (component.unit) {
    case "years":
      return date.add(
        { years: component.value },
        { overflow: "constrain" },
      );
    case "months":
      return date.add(
        { months: component.value },
        { overflow: "constrain" },
      );
    case "weeks":
      return date.add({ weeks: component.value }, { overflow: "constrain" });
    case "days":
      return date.add({ days: component.value }, { overflow: "constrain" });
    default:
      throw new RangeError(
        `Unsupported calendar duration unit: ${String(component.unit)}.`,
      );
  }
}
