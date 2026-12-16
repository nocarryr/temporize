import type {
  CalendarDurationConstraint,
  CalendarDurationExpression,
  DefinedCalendarDuration,
  DerivedProvenance,
} from "@temporize/core";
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

export type CalendarDurationConstraintEvaluation =
  | {
      readonly kind: "unresolved";
      readonly reason: "missing-anchor";
    }
  | {
      readonly kind: "derived" | "consistent" | "contradiction";
      readonly expectedEnd: Temporal.PlainDate;
      readonly evaluation: Extract<
        CalendarDurationEvaluation,
        { kind: "resolved" }
      >;
      readonly provenance: DerivedProvenance;
    };

export function evaluateCalendarDurationConstraint(
  constraint: CalendarDurationConstraint,
  duration: DefinedCalendarDuration,
  anchor?: Temporal.PlainDate,
  assertedEnd?: Temporal.PlainDate,
): CalendarDurationConstraintEvaluation {
  if (constraint.duration.id !== duration.id) {
    throw new Error("Duration does not match the constraint reference.");
  }
  if (
    constraint.start.id === constraint.end.id &&
    anchor !== undefined &&
    assertedEnd !== undefined &&
    !anchor.equals(assertedEnd)
  ) {
    throw new Error("The same Moment cannot have two different exact dates.");
  }

  const evaluation = evaluateCalendarDurationExpressions(
    [duration.expression],
    anchor,
  );
  if (evaluation.kind === "unresolved") {
    return { kind: "unresolved", reason: evaluation.reason };
  }
  const end = assertedEnd ??
    (constraint.start.id === constraint.end.id ? anchor : undefined);

  return {
    kind:
      end === undefined
        ? "derived"
        : evaluation.end.equals(end)
          ? "consistent"
          : "contradiction",
    expectedEnd: evaluation.end,
    evaluation,
    provenance: {
      kind: "derived",
      inputs: [
        constraint.start,
        constraint.duration,
        { id: constraint.id, kind: "constraint" },
      ],
      method: "calendar-duration-constraint",
    },
  };
}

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
