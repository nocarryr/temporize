import { Temporal } from "@js-temporal/polyfill";
import type {
  BoundedCalendarDuration,
  CalendarDurationConstraint,
  DefinedCalendarDuration,
  EntityId,
  MomentConstraint,
  MomentEntity,
  UnresolvedCalendarDuration,
} from "@temporize/core";
import {
  rangeHasDate,
  resolveCalendarDurations,
  singleDateInRange,
} from "./calendarResolution.js";
import type { CalendarResolution } from "./calendarResolution.js";
import { checkMomentConstraintValueMap } from "./exactRelations.js";
import type { ExactMomentConstraintAnalysis } from "./exactRelations.js";
import type { MomentModelAnalysis, MomentModelStatus } from "./model.js";
import {
  propagateMomentRanges,
  type DerivedMomentRangeSeed,
} from "./rangePropagation.js";
import {
  checkMomentConstraints,
  extractMomentReferenceConstraints,
} from "./relations.js";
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
  durations: ReadonlyMap<EntityId, DefinedCalendarDuration | BoundedCalendarDuration | UnresolvedCalendarDuration>,
  calendarConstraints: readonly CalendarDurationConstraint[],
  momentConstraints: readonly MomentConstraint[],
): CalendarMomentModelAnalysis {
  const compare = (left: Temporal.PlainDate, right: Temporal.PlainDate) =>
    Temporal.PlainDate.compare(left, right);
  const calendar = resolveCalendarDurations(moments, durations, calendarConstraints);
  const allOrderConstraints = [
    ...momentConstraints,
    ...[...moments.values()].flatMap(extractMomentReferenceConstraints),
  ];
  const values = new Map<EntityId, Temporal.PlainDate>();
  const derivedRanges = new Map<EntityId, DerivedMomentRangeSeed<Temporal.PlainDate>>();
  for (const { moment, derived, bounded } of calendar.moments) {
    const provenance = bounded?.provenance ?? derived?.provenance;
    if (provenance !== undefined) {
      const range = bounded?.range ?? (derived === undefined ? undefined : {
        lower: { value: derived.value, inclusive: true },
        upper: { value: derived.value, inclusive: true },
      });
      if (range !== undefined) {
        derivedRanges.set(moment.id, {
          range,
          constraintIds: [...new Set(provenance.flatMap((source) =>
            source.inputs.filter((input) => input.kind === "constraint")
              .map((input) => input.id),
          ))],
        });
      }
    }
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
    const value = range === undefined ? undefined : singleDateInRange(range);
    if (value !== undefined) values.set(moment.id, value);
  }
  const exactOrderChecks = checkMomentConstraintValueMap(
    values, allOrderConstraints, compare,
  );
  const orderRangePropagation = propagateMomentRanges(
    moments, allOrderConstraints, compare, derivedRanges, rangeHasDate,
  );
  const orderConsistency = checkMomentConstraints(allOrderConstraints);
  const checkedIds = new Set(exactOrderChecks.checkedConstraintIds);
  const unresolvedIds = new Set(
    exactOrderChecks.kind === "consistent"
      ? []
      : exactOrderChecks.unresolvedConstraintIds,
  );
  const relativeBoundsAreChecked = (momentId: EntityId | undefined) => {
    const moment = momentId === undefined ? undefined : moments.get(momentId);
    if (moment === undefined) return false;
    const bounds = extractMomentReferenceConstraints(moment);
    return bounds.length > 0 && bounds.every((bound) =>
      checkedIds.has(bound.id) && !unresolvedIds.has(bound.id),
    );
  };
  const calendarUnresolved = calendar.unresolved.some((issue) =>
    issue.reason !== "relative-bound" || !relativeBoundsAreChecked(issue.momentId),
  );
  const contradiction = calendar.status === "contradiction" ||
    orderConsistency.kind === "contradiction" ||
    orderRangePropagation.kind === "contradiction" ||
    exactOrderChecks.kind === "contradiction";
  const unresolved = calendarUnresolved ||
    orderRangePropagation.kind === "unresolved" ||
    exactOrderChecks.kind === "unresolved";

  return {
    status: contradiction ? "contradiction" : unresolved ? "unresolved" : "consistent",
    calendar,
    orderConsistency,
    orderRangePropagation,
    exactOrderChecks,
  };
}
