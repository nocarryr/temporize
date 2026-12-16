import { Temporal } from "@js-temporal/polyfill";
import type {
  CalendarDurationExpression,
  DerivedProvenance,
  EntityReference,
} from "@temporize/core";
import type { LiteralRange, RangeEndpoint } from "./ranges.js";

interface DerivedDurationEndpoints {
  readonly startMoment: EntityReference<"moment">;
  readonly endMoment: EntityReference<"moment">;
}

export type DerivedCalendarDuration =
  | (DerivedDurationEndpoints & {
      readonly kind: "unresolved";
      readonly reason: "missing-endpoint";
      readonly missing: readonly ("start" | "end")[];
      readonly anchor: Temporal.PlainDate | undefined;
      readonly end: Temporal.PlainDate | undefined;
    })
  | (DerivedDurationEndpoints & {
      readonly kind: "resolved";
      readonly anchor: Temporal.PlainDate;
      readonly end: Temporal.PlainDate;
      readonly elapsedDays: number;
      readonly expression: CalendarDurationExpression;
      readonly provenance: DerivedProvenance;
    });

export function deriveCalendarDuration(
  startMoment: EntityReference<"moment">,
  endMoment: EntityReference<"moment">,
  anchor?: Temporal.PlainDate,
  end?: Temporal.PlainDate,
): DerivedCalendarDuration {
  if (anchor === undefined || end === undefined) {
    const missing: ("start" | "end")[] = [];
    if (anchor === undefined) missing.push("start");
    if (end === undefined) missing.push("end");
    return {
      kind: "unresolved",
      reason: "missing-endpoint",
      missing,
      startMoment,
      endMoment,
      anchor,
      end,
    };
  }

  if (startMoment.id === endMoment.id && !anchor.equals(end)) {
    throw new Error("The same Moment cannot have two different exact dates.");
  }

  const elapsedDays = anchor.until(end, { largestUnit: "day" }).days;
  return {
    kind: "resolved",
    startMoment,
    endMoment,
    anchor,
    end,
    elapsedDays,
    expression: { components: [{ unit: "days", value: elapsedDays }] },
    provenance: {
      kind: "derived",
      inputs: [startMoment, endMoment],
      method: "elapsed-calendar-days",
    },
  };
}

interface IndependentCalendarDurationRangeInputs extends DerivedDurationEndpoints {
  readonly startRange: LiteralRange<Temporal.PlainDate> | undefined;
  readonly endRange: LiteralRange<Temporal.PlainDate> | undefined;
  readonly provenance: DerivedProvenance;
}

export type DerivedIndependentCalendarDurationRange =
  | (IndependentCalendarDurationRangeInputs & {
      readonly kind: "resolved";
      readonly range: {
        readonly lower: RangeEndpoint<number>;
        readonly upper: RangeEndpoint<number>;
      };
    })
  | (IndependentCalendarDurationRangeInputs & {
      readonly kind: "unresolved";
      readonly reason:
        | "missing-range"
        | "unbounded-range"
        | "empty-or-nonrepresentable-range"
        | "same-moment";
      readonly affected: readonly ("start" | "end")[];
    });

/**
 * Derives inclusive signed elapsed-day bounds from independently specified
 * date ranges. The caller must ensure every start/end combination is possible:
 * correlated endpoints can make these bounds incorrect. The same Moment is
 * necessarily correlated and is rejected. Dates are compared by ISO day,
 * regardless of their calendar representation.
 */
export function deriveIndependentCalendarDurationRange(
  startMoment: EntityReference<"moment">,
  endMoment: EntityReference<"moment">,
  startRange?: LiteralRange<Temporal.PlainDate>,
  endRange?: LiteralRange<Temporal.PlainDate>,
): DerivedIndependentCalendarDurationRange {
  const inputs = {
    startMoment,
    endMoment,
    startRange,
    endRange,
    provenance: {
      kind: "derived",
      inputs: [startMoment, endMoment],
      method: "independent-elapsed-calendar-day-range",
    } satisfies DerivedProvenance,
  };
  if (startMoment.id === endMoment.id) {
    return { ...inputs, kind: "unresolved", reason: "same-moment", affected: ["start", "end"] };
  }
  const missing: ("start" | "end")[] = [];
  if (startRange === undefined) missing.push("start");
  if (endRange === undefined) missing.push("end");
  if (startRange === undefined || endRange === undefined) {
    return { ...inputs, kind: "unresolved", reason: "missing-range", affected: missing };
  }
  const unbounded: ("start" | "end")[] = [];
  if (startRange.lower === undefined || startRange.upper === undefined) unbounded.push("start");
  if (endRange.lower === undefined || endRange.upper === undefined) unbounded.push("end");
  if (unbounded.length > 0) {
    return { ...inputs, kind: "unresolved", reason: "unbounded-range", affected: unbounded };
  }

  const start = finiteDateBounds(startRange);
  const end = finiteDateBounds(endRange);
  if (start === undefined || end === undefined) {
    const affected: ("start" | "end")[] = [];
    if (start === undefined) affected.push("start");
    if (end === undefined) affected.push("end");
    return { ...inputs, kind: "unresolved", reason: "empty-or-nonrepresentable-range", affected };
  }
  return {
    ...inputs,
    kind: "resolved",
    range: {
      lower: { value: start.latest.until(end.earliest, { largestUnit: "day" }).days, inclusive: true },
      upper: { value: start.earliest.until(end.latest, { largestUnit: "day" }).days, inclusive: true },
    },
  };
}

function finiteDateBounds(
  range: LiteralRange<Temporal.PlainDate>,
): { earliest: Temporal.PlainDate; latest: Temporal.PlainDate } | undefined {
  if (range.lower === undefined || range.upper === undefined) return undefined;
  try {
    const lower = range.lower.value.withCalendar("iso8601");
    const upper = range.upper.value.withCalendar("iso8601");
    const earliest = range.lower.inclusive ? lower : lower.add({ days: 1 });
    const latest = range.upper.inclusive ? upper : upper.subtract({ days: 1 });
    return Temporal.PlainDate.compare(earliest, latest) <= 0
      ? { earliest, latest }
      : undefined;
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return undefined;
  }
}
