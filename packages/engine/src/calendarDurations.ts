import type {
  BoundedCalendarDuration,
  CalendarDurationBounds,
  CalendarDurationConstraint,
  CalendarDurationExpression,
  DefinedCalendarDuration,
  DerivedProvenance,
} from "@temporize/core";
import { Temporal } from "@js-temporal/polyfill";
import type { LiteralRange } from "./ranges.js";

const earliestDate = Temporal.PlainDate.from("-271821-04-19");
const latestDate = Temporal.PlainDate.from("+275760-09-13");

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

export type CalendarDurationBoundsEvaluation =
  | {
      readonly kind: "unresolved";
      readonly reason: "missing-anchor";
      readonly bounds: CalendarDurationBounds;
    }
  | {
      readonly kind: "resolved" | "contradiction";
      readonly bounds: CalendarDurationBounds;
      readonly range: LiteralRange<Temporal.PlainDate>;
      readonly minimum?: Extract<CalendarDurationEvaluation, { kind: "resolved" }>;
      readonly maximum?: Extract<CalendarDurationEvaluation, { kind: "resolved" }>;
    };

export type BoundedCalendarDurationConstraintEvaluation =
  | {
      readonly kind: "unresolved";
      readonly reason: "missing-anchor";
    }
  | {
      readonly kind: "derived" | "consistent" | "contradiction";
      readonly evaluation: Exclude<CalendarDurationBoundsEvaluation, { kind: "unresolved" }>;
      readonly provenance: DerivedProvenance;
    };

export type InverseCalendarDurationConstraintEvaluation =
  | {
      readonly kind: "unresolved";
      readonly reason: "missing-end" | "non-invertible-expression";
    }
  | {
      readonly kind: "derived" | "consistent" | "contradiction";
      readonly expectedStart: Temporal.PlainDate;
      readonly evaluation: Extract<CalendarDurationEvaluation, { kind: "resolved" }>;
      readonly provenance: DerivedProvenance;
    };

export type InverseCalendarDurationRangeConstraintEvaluation =
  | {
      readonly kind: "unresolved";
      readonly reason:
        | "non-finite-end-range"
        | "non-invertible-expression";
    }
  | {
      readonly kind: "derived" | "consistent";
      readonly expectedStart: LiteralRange<Temporal.PlainDate>;
      readonly provenance: DerivedProvenance;
    }
  | {
      readonly kind: "contradiction";
      readonly expectedStart?: LiteralRange<Temporal.PlainDate>;
      readonly provenance: DerivedProvenance;
    };

export function evaluateInverseCalendarDurationConstraint(
  constraint: CalendarDurationConstraint,
  duration: DefinedCalendarDuration,
  end?: Temporal.PlainDate,
  assertedStart?: Temporal.PlainDate,
): InverseCalendarDurationConstraintEvaluation {
  if (constraint.duration.id !== duration.id) {
    throw new Error("Duration does not match the constraint reference.");
  }
  if (
    constraint.start.id === constraint.end.id &&
    end !== undefined &&
    assertedStart !== undefined &&
    !end.equals(assertedStart)
  ) {
    throw new Error("The same Moment cannot have two different exact dates.");
  }
  if (end === undefined) {
    return { kind: "unresolved", reason: "missing-end" };
  }
  if (duration.expression.components.some((component) =>
    component.unit !== "days" && component.unit !== "weeks",
  )) {
    return { kind: "unresolved", reason: "non-invertible-expression" };
  }

  let start = end;
  for (const component of [...duration.expression.components].reverse()) {
    switch (component.unit) {
      case "days":
        start = start.subtract({ days: component.value });
        break;
      case "weeks":
        start = start.subtract({ weeks: component.value });
        break;
      default:
        throw new Error("Only day and week components are invertible.");
    }
  }
  const evaluation = evaluateCalendarDurationExpressions([duration.expression], start);
  if (evaluation.kind !== "resolved" || !evaluation.end.equals(end)) {
    throw new Error("Inverse calendar duration failed forward validation.");
  }
  const expected = assertedStart ??
    (constraint.start.id === constraint.end.id ? end : undefined);

  return {
    kind: expected === undefined
      ? "derived"
      : start.equals(expected)
        ? "consistent"
        : "contradiction",
    expectedStart: start,
    evaluation,
    provenance: {
      kind: "derived",
      inputs: [
        constraint.end,
        constraint.duration,
        { id: constraint.id, kind: "constraint" },
      ],
      method: "inverse-day-week-duration-constraint",
    },
  };
}

export function evaluateInverseCalendarDurationRangeConstraint(
  constraint: CalendarDurationConstraint,
  duration: DefinedCalendarDuration,
  endRange: LiteralRange<Temporal.PlainDate>,
  assertedStart?: Temporal.PlainDate,
): InverseCalendarDurationRangeConstraintEvaluation {
  if (constraint.duration.id !== duration.id) {
    throw new Error("Duration does not match the constraint reference.");
  }
  if (endRange.lower === undefined || endRange.upper === undefined) {
    return { kind: "unresolved", reason: "non-finite-end-range" };
  }
  if (duration.expression.components.some((component) =>
    component.unit !== "days" && component.unit !== "weeks",
  )) {
    return { kind: "unresolved", reason: "non-invertible-expression" };
  }

  if (!finiteDateRangeHasDate(endRange)) {
    return {
      kind: "contradiction",
      provenance: inverseRangeProvenance(constraint),
    };
  }

  const selfConstraint = constraint.start.id === constraint.end.id;
  if (selfConstraint && assertedStart !== undefined &&
      !dateIsInRange(assertedStart, endRange)) {
    throw new Error("The same Moment cannot have two different exact dates.");
  }
  const anchoredEndRange = selfConstraint && assertedStart !== undefined
    ? {
        lower: { value: assertedStart, inclusive: true },
        upper: { value: assertedStart, inclusive: true },
      }
    : endRange;
  let range = anchoredEndRange;
  for (const component of [...duration.expression.components].reverse()) {
    if (!Number.isSafeInteger(component.value)) {
      throw new RangeError("Calendar duration values must be safe integers.");
    }
    const shifted = subtractComponentRange(range, component);
    if (shifted === undefined) {
      return {
        kind: "contradiction",
        provenance: inverseRangeProvenance(constraint),
      };
    }
    range = shifted;
  }

  const totalDays = duration.expression.components.reduce(
    (total, component) =>
      total + BigInt(component.value) * (component.unit === "weeks" ? 7n : 1n),
    0n,
  );
  if (selfConstraint && totalDays !== 0n) {
    return {
      kind: "contradiction",
      expectedStart: range,
      provenance: inverseRangeProvenance(constraint),
    };
  }

  return {
    kind: selfConstraint || assertedStart === undefined
      ? selfConstraint
        ? "consistent"
        : "derived"
      : dateIsInRange(assertedStart, range) ? "consistent" : "contradiction",
    expectedStart: range,
    provenance: inverseRangeProvenance(constraint),
  };
}

function subtractComponentRange(
  range: LiteralRange<Temporal.PlainDate>,
  component: CalendarDurationExpression["components"][number],
): LiteralRange<Temporal.PlainDate> | undefined {
  const lower = range.lower;
  const upper = range.upper;
  if (lower === undefined || upper === undefined) {
    return undefined;
  }

  const shiftedLower = subtractComponent(lower.value, component);
  const shiftedUpper = subtractComponent(upper.value, component);

  if (
    shiftedLower.kind === "overflow" ||
    shiftedUpper.kind === "underflow"
  ) {
    return undefined;
  }

  const nextLower = shiftedLower.kind === "underflow"
    ? { value: earliestDate, inclusive: true }
    : { value: shiftedLower.value, inclusive: lower.inclusive };
  const nextUpper = shiftedUpper.kind === "overflow"
    ? { value: latestDate, inclusive: true }
    : { value: shiftedUpper.value, inclusive: upper.inclusive };
  const nextRange = { lower: nextLower, upper: nextUpper };
  if (!finiteDateRangeHasDate(nextRange)) {
    return undefined;
  }
  return nextRange;
}

function subtractComponent(
  date: Temporal.PlainDate,
  component: CalendarDurationExpression["components"][number],
): { kind: "date"; value: Temporal.PlainDate } | {
  kind: "underflow";
} | {
  kind: "overflow";
} {
  const days = BigInt(component.value) *
    (component.unit === "weeks" ? 7n : 1n);
  const availableBefore = BigInt(
    earliestDate.until(date, { largestUnit: "day" }).days,
  );
  const availableAfter = BigInt(
    date.until(latestDate, { largestUnit: "day" }).days,
  );
  if (days > availableBefore) {
    return { kind: "underflow" };
  }
  if (-days > availableAfter) {
    return { kind: "overflow" };
  }
  const value = date.subtract({ days: Number(days) });
  return { kind: "date", value };
}

function finiteDateRangeHasDate(
  range: LiteralRange<Temporal.PlainDate>,
): boolean {
  const lower = range.lower;
  const upper = range.upper;
  if (lower === undefined || upper === undefined) {
    return false;
  }
  const distance = Temporal.PlainDate.compare(lower.value, upper.value);
  if (distance > 0) {
    return false;
  }
  const daysBetween = BigInt(
    lower.value.until(upper.value, { largestUnit: "day" }).days,
  );
  const excludedEndpoints =
    (lower.inclusive ? 0n : 1n) + (upper.inclusive ? 0n : 1n);
  return daysBetween + 1n - excludedEndpoints > 0n;
}

function dateIsInRange(
  date: Temporal.PlainDate,
  range: LiteralRange<Temporal.PlainDate>,
): boolean {
  return (
    (range.lower === undefined ||
      Temporal.PlainDate.compare(date, range.lower.value) > 0 ||
      (range.lower.inclusive && date.equals(range.lower.value))) &&
    (range.upper === undefined ||
      Temporal.PlainDate.compare(date, range.upper.value) < 0 ||
      (range.upper.inclusive && date.equals(range.upper.value)))
  );
}

function inverseRangeProvenance(
  constraint: CalendarDurationConstraint,
): DerivedProvenance {
  return {
    kind: "derived",
    inputs: [
      constraint.end,
      constraint.duration,
      { id: constraint.id, kind: "constraint" },
    ],
    method: "inverse-day-week-duration-range-constraint",
  };
}

export function evaluateBoundedCalendarDurationConstraint(
  constraint: CalendarDurationConstraint,
  duration: BoundedCalendarDuration,
  anchor?: Temporal.PlainDate,
  assertedEnd?: Temporal.PlainDate,
): BoundedCalendarDurationConstraintEvaluation {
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

  const evaluation = evaluateCalendarDurationBounds(duration.bounds, anchor);
  if (evaluation.kind === "unresolved") {
    return { kind: "unresolved", reason: evaluation.reason };
  }
  const end = assertedEnd ??
    (constraint.start.id === constraint.end.id ? anchor : undefined);
  const { lower, upper } = evaluation.range;
  const lowerOrder = end === undefined || lower === undefined
    ? undefined
    : Temporal.PlainDate.compare(end, lower.value);
  const upperOrder = end === undefined || upper === undefined
    ? undefined
    : Temporal.PlainDate.compare(end, upper.value);
  const below = end !== undefined && lower !== undefined &&
    lowerOrder !== undefined &&
    (lowerOrder < 0 || (!lower.inclusive && lowerOrder === 0));
  const above = end !== undefined && upper !== undefined &&
    upperOrder !== undefined &&
    (upperOrder > 0 || (!upper.inclusive && upperOrder === 0));

  return {
    kind: evaluation.kind === "contradiction" || below || above
      ? "contradiction"
      : end === undefined
        ? "derived"
        : "consistent",
    evaluation,
    provenance: {
      kind: "derived",
      inputs: [
        constraint.start,
        constraint.duration,
        { id: constraint.id, kind: "constraint" },
      ],
      method: "bounded-calendar-duration-constraint",
    },
  };
}

export function evaluateCalendarDurationBounds(
  bounds: CalendarDurationBounds,
  anchor?: Temporal.PlainDate,
): CalendarDurationBoundsEvaluation {
  if (anchor === undefined) {
    return { kind: "unresolved", reason: "missing-anchor", bounds };
  }

  const evaluate = (bound: NonNullable<CalendarDurationBounds["minimum"]>) => {
    const result = evaluateCalendarDurationExpressions([bound.expression], anchor);
    if (result.kind !== "resolved") {
      throw new Error("An anchored calendar duration must resolve.");
    }
    return result;
  };
  const minimum = bounds.minimum === undefined ? undefined : evaluate(bounds.minimum);
  const maximum = bounds.maximum === undefined ? undefined : evaluate(bounds.maximum);
  const range: LiteralRange<Temporal.PlainDate> = {
    ...(minimum === undefined || bounds.minimum === undefined
      ? {}
      : { lower: { value: minimum.end, inclusive: bounds.minimum.inclusive } }),
    ...(maximum === undefined || bounds.maximum === undefined
      ? {}
      : { upper: { value: maximum.end, inclusive: bounds.maximum.inclusive } }),
  };
  const distance = minimum === undefined || maximum === undefined
    ? undefined
    : minimum.end.until(maximum.end, { largestUnit: "day" }).days;
  const minimumDistance =
    (bounds.minimum?.inclusive === false ? 1 : 0) +
    (bounds.maximum?.inclusive === false ? 1 : 0);
  const beyondDateLimits =
    (range.lower !== undefined && !range.lower.inclusive &&
      Temporal.PlainDate.compare(range.lower.value, latestDate) === 0) ||
    (range.upper !== undefined && !range.upper.inclusive &&
      Temporal.PlainDate.compare(range.upper.value, earliestDate) === 0);

  return {
    kind: beyondDateLimits || (distance !== undefined && distance < minimumDistance)
      ? "contradiction"
      : "resolved",
    bounds,
    range,
    ...(minimum === undefined ? {} : { minimum }),
    ...(maximum === undefined ? {} : { maximum }),
  };
}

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
