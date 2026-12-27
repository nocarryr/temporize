import { Temporal } from "@js-temporal/polyfill";
import type {
  CalendarDuration,
  CalendarDurationExpression,
  CalendarDurationConstraint,
  EntityId,
  MomentConstraint,
  MomentDurationOffset,
  MomentEntity,
} from "@temporize/core";
import type { CalendarDurationResolutionConstraint } from "./calendarDurations.js";
import {
  rangeHasDate,
  resolveCalendarDurations,
  resolveCalendarDurationsWithOrderAnchors,
  resolveMomentDuration,
  singleDateInRange,
} from "./calendarResolution.js";
import type { CalendarOrderAnchor, CalendarResolution } from "./calendarResolution.js";
import { checkMomentConstraintValueMap } from "./exactRelations.js";
import type { ExactMomentConstraintAnalysis } from "./exactRelations.js";
import type { LiteralRange } from "./ranges.js";
import {
  propagateMomentRanges,
  type DerivedMomentRangeSeed,
  type MomentRangePropagation,
} from "./rangePropagation.js";
import {
  checkMomentConstraints,
  extractMomentReferenceConstraints,
  type MomentConstraintConsistency,
} from "./relations.js";
import { analyzeMomentSpecifications } from "./specifications.js";

export type MomentModelStatus =
  | "consistent"
  | "unresolved"
  | "contradiction";

export interface CalendarMomentModelAnalysis {
  readonly status: MomentModelStatus;
  readonly calendar: CalendarResolution;
  readonly orderConsistency: MomentConstraintConsistency;
  readonly orderRangePropagation: MomentRangePropagation<Temporal.PlainDate>;
  readonly exactOrderChecks: ExactMomentConstraintAnalysis<Temporal.PlainDate>;
  /** Relationship offsets stay separate from durations that describe a Moment's span. */
  readonly offsets: readonly MomentOffsetResolution[];
}

export interface MomentOffsetResolution {
  readonly constraintId: EntityId;
  readonly subject: EntityId;
  readonly reference: EntityId;
  readonly kind: "exact" | "bounded" | "unresolved";
  readonly state: "consistent" | "unresolved" | "contradiction";
}

/** Convert an authored threshold shift into a one-sided calendar bound.
 * For a bounded offset, the lower edge is the earliest possible threshold;
 * the Moment bound remains an inequality beyond that threshold.
 */
function thresholdDuration(
  offset: MomentDurationOffset,
  side: "minimum" | "maximum",
  inclusive: boolean,
): MomentDurationOffset {
  if (offset.kind === "unresolved") return offset;
  const offsetMinimum = offset.kind === "exact"
    ? { expression: offset.expression, inclusive: true }
    : offset.bounds.minimum ?? {
        expression: { components: [{ unit: "days" as const, value: 0 }] },
        inclusive: true,
      };
  const expression: CalendarDurationExpression = side === "minimum"
    ? offsetMinimum.expression
    : { components: offsetMinimum.expression.components.map((component) => ({
        ...component,
        value: -component.value,
      })) };
  const bound = { expression, inclusive: inclusive && offsetMinimum.inclusive };
  return {
    kind: "bounded",
    bounds: side === "minimum" ? { minimum: bound } : { maximum: bound },
    provenance: offset.provenance,
  };
}

function sameDateRange(
  left: LiteralRange<Temporal.PlainDate>,
  right: LiteralRange<Temporal.PlainDate>,
): boolean {
  const sameEndpoint = (
    a: LiteralRange<Temporal.PlainDate>["lower"],
    b: LiteralRange<Temporal.PlainDate>["lower"],
  ) => a === undefined
    ? b === undefined
    : b !== undefined && a.inclusive === b.inclusive && a.value.equals(b.value);
  return sameEndpoint(left.lower, right.lower) && sameEndpoint(left.upper, right.upper);
}

/**
 * Combines calendar derivations with Moment ordering checks.
 *
 * The legacy status summarizes this analysis; it is not a proof of global
 * satisfiability. Derived results may depend on constraints that the
 * analysis cannot fully resolve.
 */
export function analyzeCalendarMomentModel(
  moments: ReadonlyMap<EntityId, MomentEntity<Temporal.PlainDate>>,
  durations: ReadonlyMap<EntityId, CalendarDuration>,
  calendarConstraints: readonly CalendarDurationConstraint[],
  momentConstraints: readonly MomentConstraint[],
): CalendarMomentModelAnalysis {
  const compare = (left: Temporal.PlainDate, right: Temporal.PlainDate) =>
    Temporal.PlainDate.compare(left, right);
  const allOrderConstraints = [
    ...momentConstraints,
    ...[...moments.values()].flatMap(extractMomentReferenceConstraints),
  ];
  const inlineRelationshipOffsets: CalendarDurationResolutionConstraint[] = momentConstraints.flatMap((constraint) => {
    if (constraint.offset === undefined) return [];
    if (constraint.relation !== "before" && constraint.relation !== "after") {
      throw new Error("A duration offset requires a before or after Moment relationship.");
    }
    const start = constraint.relation === "before" ? constraint.subject : constraint.reference;
    const end = constraint.relation === "before" ? constraint.reference : constraint.subject;
    return [{
      id: constraint.id,
      start,
      end,
      duration: { id: constraint.id, kind: "duration" },
      durationSpecification: constraint.offset,
      provenance: constraint.provenance,
    }];
  });
  const inlineBoundOffsets: CalendarDurationResolutionConstraint[] = [...moments.values()].flatMap((moment) =>
    moment.specifications.flatMap((specification) => {
      if (specification.kind !== "bounded") return [];
      return ([
        ["minimum", specification.range.minimum],
        ["maximum", specification.range.maximum],
      ] as const).flatMap(([side, endpoint]) => {
        if (endpoint?.kind !== "reference" || endpoint.offset === undefined) return [];
        // A minimum bound is reference -> subject; a maximum bound is
        // subject -> reference. Both use a positive minimum elapsed duration.
        const start = endpoint.reference.id;
        const end = moment.id;
        return [{
          id: specification.id,
          start: { kind: "moment" as const, id: start },
          end: { kind: "moment" as const, id: end },
          duration: { id: specification.id, kind: "duration" as const },
          durationSpecification: thresholdDuration(endpoint.offset, side, endpoint.inclusive),
          provenance: specification.provenance,
        }];
      });
    }),
  );
  const allCalendarConstraints = [
    ...calendarConstraints,
    ...inlineRelationshipOffsets,
    ...inlineBoundOffsets,
  ];
  const orderConsistency = checkMomentConstraints(allOrderConstraints);
  const independentOrder = propagateMomentRanges(
    moments, allOrderConstraints, compare, undefined, rangeHasDate,
  );
  const baseline = resolveCalendarDurations(moments, durations, allCalendarConstraints);
  const anchors = new Map<EntityId, CalendarOrderAnchor>();
  if (orderConsistency.kind === "consistent" && independentOrder.kind === "consistent" &&
      baseline.status !== "contradiction" && baseline.cycles.kind !== "cyclic") {
    const singletonRanges = new Map(independentOrder.momentRanges.flatMap((result) => {
      if (result.kind !== "feasible") return [];
      const value = singleDateInRange(result.range);
      return value === undefined ? [] : [[result.moment.id, { value, result }] as const];
    }));
    const independentValues = new Map(
      [...singletonRanges].map(([id, entry]) => [id, entry.value]),
    );
    const specificationIds = new Set(
      [...moments.values()].flatMap((moment) => moment.specifications.map((specification) => specification.id)),
    );
    for (const result of independentOrder.momentRanges) {
      if (result.kind !== "feasible" ||
          allCalendarConstraints.some((edge) => edge.end.id === result.moment.id) ||
          !allCalendarConstraints.some((edge) => edge.start.id === result.moment.id)) continue;
      const moment = moments.get(result.moment.id)!;
      const analysis = analyzeMomentSpecifications(moment.specifications, compare);
      if (analysis.kind === "contradiction") continue;
      const authoredRange = analysis.kind === "feasible" ? analysis.range : analysis.knownRange;
      if (authoredRange !== undefined && singleDateInRange(authoredRange) !== undefined &&
          (analysis.kind !== "unresolved" || analysis.reason !== "relative-reference")) continue;
      const value = singleDateInRange(result.range);
      if (value === undefined) continue;
      const relativeConstraints = extractMomentReferenceConstraints(moment);
      if (checkMomentConstraintValueMap(independentValues, relativeConstraints, compare).kind !== "consistent") {
        continue;
      }
      const relativeReferences = analysis.kind === "unresolved" ? analysis.references : [];
      const referenceRanges = relativeReferences.map((reference) => singletonRanges.get(reference.id));
      if (referenceRanges.some((entry) => entry === undefined)) continue;
      const assertionIds = new Set(result.assertionIds);
      const constraintIds = new Set(result.constraintIds);
      for (const constraint of relativeConstraints) {
        assertionIds.add(constraint.id);
        constraintIds.add(constraint.id);
      }
      for (const entry of referenceRanges) {
        for (const id of entry!.result.assertionIds) assertionIds.add(id);
        for (const id of entry!.result.constraintIds) constraintIds.add(id);
      }
      if (relativeReferences.length > 0) {
        for (const id of constraintIds) {
          if (specificationIds.has(id)) assertionIds.add(id);
        }
      }
      anchors.set(moment.id, {
        value,
        ...(relativeReferences.length === 0 ? {} : {
          verifiedRelativeValues: new Map(relativeReferences.map((reference) =>
            [reference.id, independentValues.get(reference.id)!] as const)),
        }),
        provenance: {
          kind: "derived",
          method: "independent-order-projection",
          inputs: [
            ...[...assertionIds].sort().map((id) => ({ kind: "assertion", id })),
            ...[...constraintIds].sort().map((id) => ({ kind: "constraint", id })),
            ...relativeReferences,
          ],
        },
      });
    }
  }
  let calendar = anchors.size === 0
    ? baseline
    : resolveCalendarDurationsWithOrderAnchors(moments, durations, allCalendarConstraints, anchors);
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
  const orderRanges = new Map(orderRangePropagation.momentRanges.map((result) => [result.moment.id, result]));
  const newlyResolvedDurationMoments = new Set<EntityId>();
  const durationContradictions: CalendarResolution["contradictions"][number][] = [];
  const durationUnresolved: CalendarResolution["unresolved"][number][] = [];
  const momentsWithOrderResolvedDurations = calendar.moments.map((result) => {
    if (result.moment.duration === undefined) return result;
    const projected = orderRanges.get(result.moment.id);
    if (projected?.kind !== "feasible") return result;
    const duration = resolveMomentDuration(result.moment.duration, projected.range, result.moment.id);
    if (duration.kind === "unresolved") {
      if (duration.reason === "unsupported-evaluation") {
        durationUnresolved.push({ reason: "unsupported-evaluation", momentId: result.moment.id });
      }
      return result;
    }
    newlyResolvedDurationMoments.add(result.moment.id);
    if (duration.kind === "contradiction") {
      durationContradictions.push({ reason: "incompatible-specifications", momentId: result.moment.id, message: "Moment duration produces an empty end range." });
    }
    const authored = analyzeMomentSpecifications(result.moment.specifications, compare);
    const original = result.duration;
    if (
      authored.kind === "feasible" &&
      original !== undefined &&
      (original.kind === "exact" || original.kind === "bounded") &&
      original.precision !== "unknown" &&
      (duration.kind === "exact" || duration.kind === "bounded") &&
      sameDateRange(authored.range, projected.range)
    ) {
      return { ...result, duration: { ...duration, precision: original.precision } };
    }
    return { ...result, duration };
  });
  const unresolvedAfterOrderResolution = [
    ...calendar.unresolved.filter((issue) => !(
      (issue.reason === "unresolved-moment-duration" ||
        (issue.reason === "unsupported-evaluation" && issue.constraintId === undefined)) &&
      issue.momentId !== undefined && newlyResolvedDurationMoments.has(issue.momentId)
    )),
    ...durationUnresolved,
  ];
  const contradictionsAfterOrderResolution = [...calendar.contradictions, ...durationContradictions];
  if (newlyResolvedDurationMoments.size > 0 || durationContradictions.length > 0 || durationUnresolved.length > 0) {
    calendar = {
      ...calendar,
      moments: momentsWithOrderResolvedDurations,
      unresolved: unresolvedAfterOrderResolution,
      contradictions: contradictionsAfterOrderResolution,
      status: contradictionsAfterOrderResolution.length > 0 ? "contradiction"
        : unresolvedAfterOrderResolution.length > 0 ? "unresolved" : "consistent",
    };
  }

  const projectedSingletons = new Set<EntityId>();
  const calendarExactIds = new Set(
    calendar.moments.flatMap(({ moment, derived }) =>
      derived === undefined ? [] : [moment.id]),
  );
  const calendarUnattainedIds = new Set(
    calendar.moments.flatMap(({ moment, derived, bounded }) =>
      bounded === undefined || derived !== undefined ? [] : [moment.id]),
  );
  for (const result of orderRangePropagation.momentRanges) {
    if (result.kind !== "feasible" || values.has(result.moment.id)) continue;
    if (calendarUnattainedIds.has(result.moment.id)) continue;
    if ((result.derivedFrom ?? []).some((reference) =>
      !calendarExactIds.has(reference.id))) {
      continue;
    }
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
        !allCalendarConstraints.some((edge) =>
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

  const offsets: MomentOffsetResolution[] = momentConstraints.flatMap((constraint) => {
    const offset = constraint.offset;
    if (offset === undefined) return [];
    const contradiction = calendar.contradictions.some((issue) => issue.constraintId === constraint.id) ||
      (exactOrderChecks.kind === "contradiction" && exactOrderChecks.conflicts.some((conflict) => conflict.constraintId === constraint.id));
    const unresolvedOffset = calendar.unresolved.some((issue) => issue.constraintId === constraint.id) ||
      (exactOrderChecks.kind === "unresolved" && exactOrderChecks.unresolvedConstraintIds.includes(constraint.id));
    return [{
      constraintId: constraint.id,
      subject: constraint.subject.id,
      reference: constraint.reference.id,
      kind: offset.kind,
      state: contradiction ? "contradiction" as const : unresolvedOffset ? "unresolved" as const : "consistent" as const,
    }];
  });

  return {
    status: contradiction ? "contradiction" : unresolved ? "unresolved" : "consistent",
    calendar,
    orderConsistency,
    orderRangePropagation,
    exactOrderChecks,
    offsets,
  };
}
