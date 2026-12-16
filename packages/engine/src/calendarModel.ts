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
  resolveCalendarDurationsWithOrderAnchors,
  singleDateInRange,
} from "./calendarResolution.js";
import type { CalendarOrderAnchor, CalendarResolution } from "./calendarResolution.js";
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
  const allOrderConstraints = [
    ...momentConstraints,
    ...[...moments.values()].flatMap(extractMomentReferenceConstraints),
  ];
  const orderConsistency = checkMomentConstraints(allOrderConstraints);
  const independentOrder = propagateMomentRanges(
    moments, allOrderConstraints, compare, undefined, rangeHasDate,
  );
  const baseline = resolveCalendarDurations(moments, durations, calendarConstraints);
  const anchors = new Map<EntityId, CalendarOrderAnchor>();
  if (orderConsistency.kind === "consistent" && independentOrder.kind === "consistent" &&
      baseline.status !== "contradiction" && baseline.cycles.kind !== "cyclic") {
    for (const result of independentOrder.momentRanges) {
      if (result.kind !== "feasible" ||
          calendarConstraints.some((edge) => edge.end.id === result.moment.id) ||
          !calendarConstraints.some((edge) => edge.start.id === result.moment.id)) continue;
      const moment = moments.get(result.moment.id)!;
      const analysis = analyzeMomentSpecifications(moment.specifications, compare);
      if (analysis.kind === "contradiction" ||
          (analysis.kind === "unresolved" && analysis.reason === "relative-reference")) continue;
      const authoredRange = analysis.kind === "feasible" ? analysis.range : analysis.knownRange;
      if (authoredRange !== undefined && singleDateInRange(authoredRange) !== undefined) continue;
      const value = singleDateInRange(result.range);
      if (value === undefined) continue;
      anchors.set(moment.id, {
        value,
        provenance: {
          kind: "derived",
          method: "independent-order-projection",
          inputs: [
            ...result.assertionIds.map((id) => ({ kind: "assertion", id })),
            ...result.constraintIds.map((id) => ({ kind: "constraint", id })),
          ],
        },
      });
    }
  }
  const calendar = anchors.size === 0
    ? baseline
    : resolveCalendarDurationsWithOrderAnchors(moments, durations, calendarConstraints, anchors);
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
  const orderRangePropagation = propagateMomentRanges(
    moments, allOrderConstraints, compare, derivedRanges, rangeHasDate,
  );
  const projectedSingletons = new Set<EntityId>();
  for (const result of orderRangePropagation.momentRanges) {
    if (result.kind !== "feasible" || values.has(result.moment.id)) continue;
    const value = singleDateInRange(result.range);
    if (value !== undefined) {
      values.set(result.moment.id, value);
      projectedSingletons.add(result.moment.id);
    }
  }
  const exactOrderChecks = checkMomentConstraintValueMap(
    values, allOrderConstraints, compare,
  );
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
  const calendarUnresolved = calendar.unresolved.some((issue) => {
    if (issue.reason === "relative-bound" && relativeBoundsAreChecked(issue.momentId)) {
      return false;
    }
    if (issue.reason === "missing-anchor" && issue.momentId !== undefined &&
        projectedSingletons.has(issue.momentId) &&
        !calendarConstraints.some((edge) =>
          edge.start.id === issue.momentId || edge.end.id === issue.momentId)) {
      return false;
    }
    return true;
  });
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
