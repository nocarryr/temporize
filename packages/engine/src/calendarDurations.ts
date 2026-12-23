import type {
  BoundedCalendarDuration,
  CalendarDurationBounds,
  CalendarDurationConstraint,
  CalendarDurationExpression,
  DefinedCalendarDuration,
  DerivedProvenance,
  MomentDurationOffset,
} from "@temporize/core";
import { Temporal } from "@js-temporal/polyfill";
import type { LiteralRange } from "./ranges.js";

const earliestDate = Temporal.PlainDate.from("-271821-04-19");
const latestDate = Temporal.PlainDate.from("+275760-09-13");

/**
 * A calendar relationship supplied for evaluation.
 *
 * @remarks
 * An inline specification represents an authored Moment offset projected
 * into a calendar edge, not a separate Duration. The duration reference
 * remains present for compatibility with evaluation.
 */
export interface CalendarDurationResolutionConstraint extends CalendarDurationConstraint {
  /** The inline offset used by resolution instead of looking up a Duration. */
  readonly durationSpecification?: MomentDurationOffset;
}

function durationReferenceInputs(constraint: CalendarDurationResolutionConstraint) {
  return constraint.durationSpecification === undefined ? [constraint.duration] : [];
}

function dayWeekValidOrdinalInterval(
  expression: CalendarDurationExpression,
  finalOrdinal: number,
): { readonly minimum: number; readonly maximum: number } | undefined {
  let minimumOffset = 0n;
  let maximumOffset = 0n;
  let offset = 0n;
  for (const component of expression.components) {
    if (!Number.isSafeInteger(component.value)) {
      throw new RangeError("Calendar duration values must be safe integers.");
    }
    offset += BigInt(component.value) * (component.unit === "weeks" ? 7n : 1n);
    if (offset < minimumOffset) minimumOffset = offset;
    if (offset > maximumOffset) maximumOffset = offset;
  }
  const final = BigInt(finalOrdinal);
  const minimum = -minimumOffset;
  const maximum = final - maximumOffset;
  return minimum > maximum
    ? undefined
    : { minimum: Number(minimum), maximum: Number(maximum) };
}

function validOrdinalInterval(
  expression: CalendarDurationExpression,
  finalOrdinal: number,
): { readonly minimum: number; readonly maximum: number } | undefined {
  if (expression.components.every((component) =>
    component.unit === "days" || component.unit === "weeks")) {
    return dayWeekValidOrdinalInterval(expression, finalOrdinal);
  }
  let minimum = 0;
  let maximum = finalOrdinal;
  const prefix: CalendarDurationExpression["components"][number][] = [];
  for (const component of expression.components) {
    if (!Number.isSafeInteger(component.value)) {
      throw new RangeError("Calendar duration values must be safe integers.");
    }
    // Refine one prefix step at a time: negative additions can only
    // invalidate the lower side, and positive additions only the upper side.
    prefix.push(component);
    const evaluateAt = (ordinal: number) => {
      try {
        let date = dateAtOrdinal(ordinal);
        for (const item of prefix) date = addComponent(date, item);
        return date;
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        return undefined;
      }
    };
    if (component.value < 0) {
      if (evaluateAt(maximum) === undefined) return undefined;
      if (evaluateAt(minimum) === undefined) {
        let lower = minimum - 1;
        let upper = maximum;
        while (lower + 1 < upper) {
          const middle = Math.floor((lower + upper) / 2);
          if (evaluateAt(middle) === undefined) lower = middle;
          else upper = middle;
        }
        minimum = upper;
      }
    } else if (component.value > 0) {
      if (evaluateAt(minimum) === undefined) return undefined;
      if (evaluateAt(maximum) === undefined) {
        let lower = minimum;
        let upper = maximum + 1;
        while (lower + 1 < upper) {
          const middle = Math.floor((lower + upper) / 2);
          if (evaluateAt(middle) === undefined) upper = middle;
          else lower = middle;
        }
        maximum = lower;
      }
    }
  }
  return { minimum, maximum };
}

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
      readonly reason: "missing-end" | "ambiguous-start";
      readonly possibleStarts?: LiteralRange<Temporal.PlainDate>;
    }
  | {
      readonly kind: "derived" | "consistent";
      readonly expectedStart: Temporal.PlainDate;
      readonly evaluation: Extract<CalendarDurationEvaluation, { kind: "resolved" }>;
      readonly provenance: DerivedProvenance;
    }
  | {
      readonly kind: "contradiction";
      readonly expectedStart?: Temporal.PlainDate;
      readonly evaluation?: Extract<CalendarDurationEvaluation, { kind: "resolved" }>;
      readonly provenance: DerivedProvenance;
    };

export type InverseCalendarDurationRangeConstraintEvaluation =
  | {
      readonly kind: "unresolved";
      readonly reason:
        | "non-finite-end-range"
        | "self-constraint";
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

export type InverseBoundedCalendarDurationEvaluation =
  | { readonly kind: "unresolved"; readonly reason: "missing-end" | "unsupported-bounds" | "date-limit" }
  | {
      readonly kind: "derived";
      readonly expectedStart: LiteralRange<Temporal.PlainDate>;
      readonly provenance: DerivedProvenance;
    }
  | {
      readonly kind: "contradiction";
      readonly provenance: DerivedProvenance;
    };

/** Inverts finite day/week bounds at an exact end without assuming overflow is impossible. */
export function evaluateInverseBoundedCalendarDurationConstraint(
  constraint: CalendarDurationResolutionConstraint,
  duration: BoundedCalendarDuration,
  end?: Temporal.PlainDate,
): InverseBoundedCalendarDurationEvaluation {
  if (constraint.duration.id !== duration.id) {
    throw new Error("Duration does not match the constraint reference.");
  }
  if (end === undefined) return { kind: "unresolved", reason: "missing-end" };
  const { minimum, maximum } = duration.bounds;
  if (constraint.start.id === constraint.end.id || (minimum === undefined && maximum === undefined)) {
    return { kind: "unresolved", reason: "unsupported-bounds" };
  }
  if (minimum === undefined || maximum === undefined) {
    const bound = minimum ?? maximum!;
    const thresholdProvenance: DerivedProvenance = {
      kind: "derived",
      inputs: [constraint.end, ...durationReferenceInputs(constraint), { id: constraint.id, kind: "constraint" }],
      method: "inverse-threshold-duration-constraint",
    };
    let minOrdinal = 0;
    let maxOrdinal = Number(earliestDate.until(latestDate, { largestUnit: "day" }).days);
    const compareAt = (ordinal: number) => {
      try {
        const shifted = evaluateCalendarDurationExpressions([bound.expression], dateAtOrdinal(ordinal));
        if (shifted.kind !== "resolved") return undefined;
        return Temporal.PlainDate.compare(shifted.end, end);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        return undefined;
      }
    };
    const validDomain = validOrdinalInterval(bound.expression, maxOrdinal);
    if (validDomain === undefined) return { kind: "unresolved", reason: "date-limit" };
    minOrdinal = validDomain.minimum;
    maxOrdinal = validDomain.maximum;
    let first: number;
    let last: number;
    if (minimum !== undefined) {
      // A minimum duration permits starts whose shifted threshold is at or
      // before the fixed end (strictly before for an exclusive minimum).
      const allowed = (comparison: number | undefined) => comparison !== undefined &&
        (comparison < 0 || (minimum.inclusive && comparison === 0));
      if (!allowed(compareAt(minOrdinal))) {
        return { kind: "contradiction", provenance: thresholdProvenance };
      }
      let lo = minOrdinal;
      let hi = maxOrdinal + 1;
      while (lo + 1 < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (allowed(compareAt(mid))) lo = mid;
        else hi = mid;
      }
      last = lo;
      first = minOrdinal;
    } else {
      // A maximum duration permits starts whose shifted threshold is at or
      // after the fixed end (strictly after for an exclusive maximum).
      const allowed = (comparison: number | undefined) => comparison !== undefined &&
        (comparison > 0 || (maximum!.inclusive && comparison === 0));
      if (!allowed(compareAt(maxOrdinal))) {
        return { kind: "contradiction", provenance: thresholdProvenance };
      }
      let lo = minOrdinal - 1;
      let hi = maxOrdinal;
      while (lo + 1 < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (allowed(compareAt(mid))) hi = mid;
        else lo = mid;
      }
      first = hi;
      last = maxOrdinal;
    }
    return {
      kind: "derived",
      expectedStart: {
        lower: { value: dateAtOrdinal(first), inclusive: true },
        upper: { value: dateAtOrdinal(last), inclusive: true },
      },
      provenance: thresholdProvenance,
    };
  }
  const finalOrdinal = BigInt(earliestDate.until(latestDate, { largestUnit: "day" }).days);
  let validLower = 0n;
  let validUpper = finalOrdinal;
  const offset = (expression: CalendarDurationExpression): bigint | undefined => {
    if (expression.components.length === 0 || expression.components.some((component) =>
      component.unit !== "days" && component.unit !== "weeks")) return undefined;
    let total = 0n;
    for (const component of expression.components) {
      if (!Number.isSafeInteger(component.value)) {
        throw new RangeError("Calendar duration values must be safe integers.");
      }
      total += BigInt(component.value) * (component.unit === "weeks" ? 7n : 1n);
      if (-total > validLower) validLower = -total;
      if (finalOrdinal - total < validUpper) validUpper = finalOrdinal - total;
    }
    return total;
  };
  const min = offset(minimum.expression);
  const max = offset(maximum.expression);
  if (min === undefined || max === undefined) {
    return { kind: "unresolved", reason: "unsupported-bounds" };
  }
  if (validLower > validUpper) return { kind: "unresolved", reason: "date-limit" };
  const provenance: DerivedProvenance = {
    kind: "derived",
    inputs: [constraint.end, ...durationReferenceInputs(constraint), { id: constraint.id, kind: "constraint" }],
    method: "inverse-bounded-day-week-duration-constraint",
  };
  const ordinal = BigInt(earliestDate.until(end.withCalendar("iso8601"), { largestUnit: "day" }).days);
  const lower = ordinal - max + (maximum.inclusive ? 0n : 1n);
  const upper = ordinal - min - (minimum.inclusive ? 0n : 1n);
  if (lower > upper) return { kind: "contradiction", provenance };
  if (lower < validLower || upper > validUpper) {
    return { kind: "unresolved", reason: "date-limit" };
  }
  return {
    kind: "derived",
    expectedStart: {
      lower: { value: dateAtOrdinal(Number(lower)), inclusive: true },
      upper: { value: dateAtOrdinal(Number(upper)), inclusive: true },
    },
    provenance,
  };
}

export function evaluateInverseCalendarDurationConstraint(
  constraint: CalendarDurationResolutionConstraint,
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
  if (constraint.start.id === constraint.end.id) {
    const evaluation = evaluateCalendarDurationExpressions([duration.expression], end);
    if (evaluation.kind !== "resolved") {
      throw new Error("An anchored calendar duration must resolve.");
    }
    return {
      kind: evaluation.end.equals(end) ? "consistent" : "contradiction",
      expectedStart: end,
      evaluation,
      provenance: inverseProvenance(constraint, duration),
    };
  }

  const inverse = evaluateInverseCalendarDurationRangeConstraint(
    constraint,
    duration,
    { lower: { value: end, inclusive: true }, upper: { value: end, inclusive: true } },
    assertedStart,
  );
  if (inverse.kind === "unresolved") {
    throw new Error("An exact end date must have a finite inverse range.");
  }
  if (inverse.kind === "contradiction") {
    const possibleStart = inverse.expectedStart === undefined
      ? undefined
      : singleDateInRange(inverse.expectedStart);
    const evaluation = possibleStart === undefined
      ? undefined
      : evaluateCalendarDurationExpressions([duration.expression], possibleStart);
    return {
      kind: "contradiction",
      ...(possibleStart === undefined ? {} : { expectedStart: possibleStart }),
      ...(evaluation?.kind === "resolved" ? { evaluation } : {}),
      provenance: inverse.provenance,
    };
  }
  const start = assertedStart ?? singleDateInRange(inverse.expectedStart);
  if (start === undefined) {
    return {
      kind: "unresolved",
      reason: "ambiguous-start",
      possibleStarts: inverse.expectedStart,
    };
  }
  const evaluation = evaluateCalendarDurationExpressions([duration.expression], start);
  if (evaluation.kind !== "resolved" || !evaluation.end.equals(end)) {
    throw new Error("Inverse calendar duration failed forward validation.");
  }

  return {
    kind: assertedStart === undefined
      ? "derived"
      : start.equals(assertedStart) ? "consistent" : "contradiction",
    expectedStart: start,
    evaluation,
    provenance: inverse.provenance,
  };
}

export function evaluateInverseCalendarDurationRangeConstraint(
  constraint: CalendarDurationResolutionConstraint,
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
  if (!finiteDateRangeHasDate(endRange)) {
    return {
      kind: "contradiction",
      provenance: inverseRangeProvenance(constraint, duration),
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
    const shifted = component.unit === "days" || component.unit === "weeks"
      ? subtractComponentRange(range, component)
      : inverseCalendarComponentRange(range, component);
    if (shifted === undefined) {
      return {
        kind: "contradiction",
        provenance: inverseRangeProvenance(constraint, duration),
      };
    }
    range = shifted;
  }

  if (selfConstraint) {
    if (assertedStart !== undefined) {
      const evaluation = evaluateCalendarDurationExpressions([duration.expression], assertedStart);
      if (evaluation.kind !== "resolved" || !evaluation.end.equals(assertedStart)) {
        return {
          kind: "contradiction",
          expectedStart: range,
          provenance: inverseRangeProvenance(constraint, duration),
        };
      }
    } else if (duration.expression.components.some((component) =>
      component.unit !== "days" && component.unit !== "weeks",
    )) {
      return { kind: "unresolved", reason: "self-constraint" };
    } else {
      const totalDays = duration.expression.components.reduce(
        (total, component) =>
          total + BigInt(component.value) * (component.unit === "weeks" ? 7n : 1n),
        0n,
      );
      if (totalDays !== 0n) {
        return {
          kind: "contradiction",
          expectedStart: range,
          provenance: inverseRangeProvenance(constraint, duration),
        };
      }
    }
  }

  return {
    kind: selfConstraint || assertedStart === undefined
      ? selfConstraint
        ? "consistent"
        : "derived"
      : dateIsInRange(assertedStart, range) ? "consistent" : "contradiction",
    expectedStart: range,
    provenance: inverseRangeProvenance(constraint, duration),
  };
}

function inverseCalendarComponentRange(
  range: LiteralRange<Temporal.PlainDate>,
  component: CalendarDurationExpression["components"][number],
): LiteralRange<Temporal.PlainDate> | undefined {
  const bounds = finiteDateBounds(range);
  if (bounds === undefined) return undefined;

  const finalOrdinal = earliestDate.until(latestDate, { largestUnit: "day" }).days;
  const lowerOrdinal = firstMatchingOrdinal((ordinal) =>
    compareAddedComponent(dateAtOrdinal(ordinal), component, bounds.earliest) >= 0,
    finalOrdinal,
  );
  const afterUpperOrdinal = firstMatchingOrdinal((ordinal) =>
    compareAddedComponent(dateAtOrdinal(ordinal), component, bounds.latest) > 0,
    finalOrdinal,
  );
  const upperOrdinal = afterUpperOrdinal - 1;
  if (lowerOrdinal > upperOrdinal || lowerOrdinal > finalOrdinal || upperOrdinal < 0) {
    return undefined;
  }
  return {
    lower: { value: dateAtOrdinal(lowerOrdinal), inclusive: true },
    upper: { value: dateAtOrdinal(upperOrdinal), inclusive: true },
  };
}

function finiteDateBounds(
  range: LiteralRange<Temporal.PlainDate>,
): { earliest: Temporal.PlainDate; latest: Temporal.PlainDate } | undefined {
  const lower = range.lower;
  const upper = range.upper;
  if (lower === undefined || upper === undefined) return undefined;
  try {
    const lowerValue = lower.value.withCalendar("iso8601");
    const upperValue = upper.value.withCalendar("iso8601");
    const earliest = lower.inclusive ? lowerValue : lowerValue.add({ days: 1 });
    const latest = upper.inclusive ? upperValue : upperValue.subtract({ days: 1 });
    return Temporal.PlainDate.compare(earliest, latest) <= 0
      ? { earliest, latest }
      : undefined;
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return undefined;
  }
}

function singleDateInRange(
  range: LiteralRange<Temporal.PlainDate>,
): Temporal.PlainDate | undefined {
  const bounds = finiteDateBounds(range);
  return bounds !== undefined && bounds.earliest.equals(bounds.latest)
    ? bounds.earliest
    : undefined;
}

function firstMatchingOrdinal(
  matches: (ordinal: number) => boolean,
  finalOrdinal: number,
): number {
  let lower = 0;
  let upper = finalOrdinal + 1;
  while (lower < upper) {
    const middle = Math.floor((lower + upper) / 2);
    if (matches(middle)) upper = middle;
    else lower = middle + 1;
  }
  return lower;
}

function dateAtOrdinal(ordinal: number): Temporal.PlainDate {
  return earliestDate.add({ days: ordinal });
}

function compareAddedComponent(
  date: Temporal.PlainDate,
  component: CalendarDurationExpression["components"][number],
  target: Temporal.PlainDate,
): number {
  try {
    return Temporal.PlainDate.compare(addComponent(date, component), target);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    if (!Number.isSafeInteger(component.value)) throw error;
    return component.value < 0 ? -1 : 1;
  }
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
  return finiteDateBounds(range) !== undefined;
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
  constraint: CalendarDurationResolutionConstraint,
  duration: DefinedCalendarDuration,
): DerivedProvenance {
  const dayWeekOnly = duration.expression.components.every((component) =>
    component.unit === "days" || component.unit === "weeks",
  );
  return {
    kind: "derived",
    inputs: [
      constraint.end,
      ...durationReferenceInputs(constraint),
      { id: constraint.id, kind: "constraint" },
    ],
    method: dayWeekOnly
      ? "inverse-day-week-duration-range-constraint"
      : "inverse-calendar-duration-range-constraint",
  };
}

function inverseProvenance(
  constraint: CalendarDurationResolutionConstraint,
  duration: DefinedCalendarDuration,
): DerivedProvenance {
  const dayWeekOnly = duration.expression.components.every((component) =>
    component.unit === "days" || component.unit === "weeks",
  );
  return {
    kind: "derived",
    inputs: [
      constraint.end,
      ...durationReferenceInputs(constraint),
      { id: constraint.id, kind: "constraint" },
    ],
    method: dayWeekOnly
      ? "inverse-day-week-duration-constraint"
      : "inverse-calendar-duration-constraint",
  };
}

export function evaluateBoundedCalendarDurationConstraint(
  constraint: CalendarDurationResolutionConstraint,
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
        ...durationReferenceInputs(constraint),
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
  constraint: CalendarDurationResolutionConstraint,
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
        ...durationReferenceInputs(constraint),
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
