import { Temporal } from "@js-temporal/polyfill";
import type {
  BoundedCalendarDuration,
  CalendarDurationConstraint,
  DefinedCalendarDuration,
  EntityId,
  MomentConstraint,
  MomentEntity,
} from "@temporize/core";
import { resolveCalendarDurations } from "./calendarResolution.js";
import type { CalendarResolution } from "./calendarResolution.js";
import { checkMomentConstraintValueMap } from "./exactRelations.js";
import type { ExactMomentConstraintAnalysis } from "./exactRelations.js";
import { analyzeMomentModel } from "./model.js";
import type { MomentModelAnalysis, MomentModelStatus } from "./model.js";
import { extractMomentReferenceConstraints } from "./relations.js";
import { analyzeMomentSpecifications } from "./specifications.js";

export interface CalendarMomentModelAnalysis {
  readonly status: MomentModelStatus;
  readonly calendar: CalendarResolution;
  readonly orderConsistency: MomentModelAnalysis<Temporal.PlainDate>["relationConsistency"];
  readonly orderRangePropagation: MomentModelAnalysis<Temporal.PlainDate>["rangePropagation"];
  readonly exactOrderChecks: ExactMomentConstraintAnalysis<Temporal.PlainDate>;
}

/**
 * Combines exact calendar derivations with Moment ordering checks. Calendar
 * derivations are conditional until the combined model is consistent.
 */
export function analyzeCalendarMomentModel(
  moments: ReadonlyMap<EntityId, MomentEntity<Temporal.PlainDate>>,
  durations: ReadonlyMap<EntityId, DefinedCalendarDuration | BoundedCalendarDuration>,
  calendarConstraints: readonly CalendarDurationConstraint[],
  momentConstraints: readonly MomentConstraint[],
): CalendarMomentModelAnalysis {
  const compare = (left: Temporal.PlainDate, right: Temporal.PlainDate) =>
    Temporal.PlainDate.compare(left, right);
  const calendar = resolveCalendarDurations(moments, durations, calendarConstraints);
  const order = analyzeMomentModel(moments, momentConstraints, compare);
  const allOrderConstraints = [
    ...momentConstraints,
    ...[...moments.values()].flatMap(extractMomentReferenceConstraints),
  ];
  const values = new Map<EntityId, Temporal.PlainDate>();
  for (const { moment, derived } of calendar.moments) {
    if (derived !== undefined) {
      values.set(moment.id, derived.value);
      continue;
    }
    const analysis = analyzeMomentSpecifications(moment.specifications, compare);
    const range = analysis.kind === "feasible"
      ? analysis.range
      : analysis.kind === "unresolved"
        ? analysis.knownRange
        : undefined;
    const lower = range?.lower;
    const upper = range?.upper;
    if (lower && upper && lower.inclusive && upper.inclusive &&
      compare(lower.value, upper.value) === 0) {
      values.set(moment.id, lower.value);
    }
  }
  const exactOrderChecks = checkMomentConstraintValueMap(
    values, allOrderConstraints, compare,
  );
  const contradiction = calendar.status === "contradiction" ||
    order.relationConsistency.kind === "contradiction" ||
    order.rangePropagation.kind === "contradiction" ||
    exactOrderChecks.kind === "contradiction";
  const unresolved = calendar.status === "unresolved" ||
    order.rangePropagation.kind === "unresolved" ||
    exactOrderChecks.kind === "unresolved";

  return {
    status: contradiction ? "contradiction" : unresolved ? "unresolved" : "consistent",
    calendar,
    orderConsistency: order.relationConsistency,
    orderRangePropagation: order.rangePropagation,
    exactOrderChecks,
  };
}
