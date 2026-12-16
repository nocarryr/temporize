import type { Temporal } from "@js-temporal/polyfill";
import type {
  CalendarDurationExpression,
  DerivedProvenance,
  EntityReference,
} from "@temporize/core";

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
