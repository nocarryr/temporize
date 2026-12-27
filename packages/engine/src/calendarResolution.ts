import { Temporal } from "@js-temporal/polyfill";
import type {
  CalendarDuration,
  CalendarDurationExpression,
  DerivedProvenance,
  EntityId,
  MomentEntity,
  MomentDuration,
} from "@temporize/core";
import {
  evaluateBoundedCalendarDurationConstraint,
  evaluateCalendarDurationBounds,
  evaluateCalendarDurationConstraint,
  evaluateCalendarDurationExpressions,
  evaluateInverseBoundedCalendarDurationConstraint,
  evaluateInverseCalendarDurationRangeConstraint,
} from "./calendarDurations.js";
import type { CalendarDurationResolutionConstraint } from "./calendarDurations.js";
import { analyzeCalculationDependencies } from "./dependencies.js";
import { analyzeMomentSpecifications } from "./specifications.js";
import { intersectRanges } from "./ranges.js";
import type { LiteralRange } from "./ranges.js";

type DateValue = Temporal.PlainDate;
const earliestDate = Temporal.PlainDate.from("-271821-04-19");
const latestDate = Temporal.PlainDate.from("+275760-09-13");

export interface CalendarResolutionIssue {
  readonly reason:
    | "incompatible-specifications"
    | "conflicting-candidates"
    | "asserted-date-mismatch"
    | "literal-bound-violation"
    | "no-inverse-date"
    | "missing-moment"
    | "missing-duration"
    | "unresolved-duration"
    | "missing-anchor"
    | "blocked-dependency"
    | "relative-bound"
    | "range-dependencies-unresolved"
    | "unsupported-evaluation"
    | "unresolved-moment-duration";
  readonly momentId?: EntityId;
  readonly constraintId?: EntityId;
  readonly message?: string;
}

export interface CalendarResolutionMoment {
  /** The original entity, including its unchanged authored specifications. */
  readonly moment: MomentEntity<DateValue>;
  /** Checked against the supplied calendar relationships and literal bounds. */
  readonly derived?: {
    readonly value: DateValue;
    readonly provenance: readonly DerivedProvenance[];
  };
  /** A conservative date-only range from fully checked incoming constraints. */
  readonly bounded?: {
    readonly range: LiteralRange<DateValue>;
    readonly provenance: readonly DerivedProvenance[];
  };
  /** A Moment-attached duration projects an end without inventing another Moment. */
  readonly duration?: MomentDurationResolution;
}

export type MomentDurationResolution =
  | { readonly kind: "unresolved"; readonly reason: "unknown-duration" | "missing-anchor" | "unsupported-evaluation" }
  | {
      readonly kind: "exact";
      readonly range: LiteralRange<DateValue>;
      /** Attainability within the local supplied start domain, not the whole model. */
      readonly precision: MomentDurationPrecision;
      readonly provenance: DerivedProvenance;
    }
  | {
      readonly kind: "bounded";
      readonly range: LiteralRange<DateValue>;
      /** Attainability within the local supplied start domain, not the whole model. */
      readonly precision: MomentDurationPrecision;
      readonly provenance: DerivedProvenance;
    }
  | { readonly kind: "contradiction"; readonly provenance: DerivedProvenance };

/**
 * Local attainability of every date in the result range:
 * - `exact`: the envelope is fully attained by the supplied start domain and authored span.
 * - `known-inexact`: finite proof found at least one excluded date in the sound envelope.
 * - `unknown`: no sound conclusion was established.
 *
 * This never claims attainability under constraints elsewhere in the model.
 */
export type MomentDurationPrecision = "exact" | "known-inexact" | "unknown";

export interface CalendarResolution {
  /** Status covers supplied calendar relationships, Moment specifications, and direct Moment durations. */
  readonly status: "consistent" | "unresolved" | "contradiction";
  readonly moments: readonly CalendarResolutionMoment[];
  readonly contradictions: readonly CalendarResolutionIssue[];
  readonly unresolved: readonly CalendarResolutionIssue[];
  /** Cycles are structural dependencies, not necessarily logical contradictions. */
  readonly cycles: ReturnType<typeof analyzeCalculationDependencies>;
}

interface MomentState {
  readonly range: LiteralRange<DateValue> | undefined;
  readonly asserted: DateValue | undefined;
  readonly assertionIds: readonly EntityId[];
  readonly relative: boolean;
  readonly hasUnmatchedOffsetBound: boolean;
  readonly incompatible: boolean;
}

interface Candidate {
  readonly value: DateValue;
}

/** A date projected without calendar-derived inputs, not an authored specification.
 * The caller must establish order consistency and absence of missing references.
 */
export interface CalendarOrderAnchor {
  readonly value: DateValue;
  readonly provenance: DerivedProvenance;
  /** Singleton reference dates established by the independent order projection. */
  readonly verifiedRelativeValues?: ReadonlyMap<EntityId, DateValue>;
}

const compareIds = (left: EntityId, right: EntityId): number =>
  left < right ? -1 : left > right ? 1 : 0;

/** Resolves forward and verified inverse relationships without rewriting authored inputs.
 * Unresolved portions retain their structural dependencies and diagnostics.
 */
export function resolveCalendarDurations(
  moments: ReadonlyMap<EntityId, MomentEntity<DateValue>>,
  durations: ReadonlyMap<EntityId, CalendarDuration>,
  constraints: readonly CalendarDurationResolutionConstraint[],
): CalendarResolution {
  return resolveCalendarDurationsWithOrderAnchors(moments, durations, constraints, new Map());
}

export function resolveCalendarDurationsWithOrderAnchors(
  moments: ReadonlyMap<EntityId, MomentEntity<DateValue>>,
  durations: ReadonlyMap<EntityId, CalendarDuration>,
  constraints: readonly CalendarDurationResolutionConstraint[],
  orderAnchors: ReadonlyMap<EntityId, CalendarOrderAnchor>,
): CalendarResolution {
  for (const [id, moment] of moments) {
    if (id !== moment.id) throw new Error(`Moment map key does not match entity ID ${moment.id}.`);
  }
  for (const [id, duration] of durations) {
    if (id !== duration.id) throw new Error(`Duration map key does not match entity ID ${duration.id}.`);
  }

  const orderedMoments = [...moments.values()].sort((a, b) => compareIds(a.id, b.id));
  const edges = [...constraints].sort((a, b) =>
    compareIds(a.id, b.id) || compareIds(a.start.id, b.start.id) ||
    compareIds(a.end.id, b.end.id) || compareIds(a.duration.id, b.duration.id));
  const contradictions: CalendarResolutionIssue[] = [];
  const unresolved: CalendarResolutionIssue[] = [];
  const states = new Map<EntityId, MomentState>();
  const incoming = new Map<EntityId, CalendarDurationResolutionConstraint[]>();
  const outgoing = new Map<EntityId, EntityId[]>();

  for (const moment of orderedMoments) {
    const analysis = analyzeMomentSpecifications(
      moment.specifications,
      (left, right) => Temporal.PlainDate.compare(left, right),
    );
    const range = analysis.kind === "feasible" ? analysis.range :
      analysis.kind === "unresolved" ? analysis.knownRange : undefined;
    const incompatible = analysis.kind === "contradiction" || !rangeHasDate(range);
    const asserted = range === undefined ? undefined : singleDateInRange(range);
    const relativeBounds = analysis.kind === "unresolved" && analysis.reason === "relative-reference"
      ? analysis.relativeBounds
      : [];
    const hasUnmatchedOffsetBound = relativeBounds.some((bound) =>
      bound.offset !== undefined && !edges.some((edge) => {
        if (edge.id !== bound.assertionId || edge.start.id !== bound.reference.id ||
            edge.end.id !== moment.id || edge.durationSpecification?.kind !== "bounded") return false;
        return bound.direction === "minimum"
          ? edge.durationSpecification.bounds.minimum !== undefined
          : edge.durationSpecification.bounds.maximum !== undefined;
      }));
    const relative = relativeBounds.some((bound) => bound.offset === undefined) ||
      hasUnmatchedOffsetBound;
    const assertionIds = moment.specifications.flatMap((specification) => {
      if (specification.kind === "exact") return [specification.id];
      if (specification.kind !== "bounded") return [];
      const { minimum, maximum } = specification.range;
      return minimum?.kind === "value" || maximum?.kind === "value"
        ? [specification.id]
        : [];
    });
    states.set(moment.id, {
      range, asserted, assertionIds, relative, hasUnmatchedOffsetBound, incompatible,
    });
    incoming.set(moment.id, []);
    outgoing.set(moment.id, []);
    if (incompatible) contradictions.push({ reason: "incompatible-specifications", momentId: moment.id });
    if (relative && analysis.kind === "unresolved") {
      unresolved.push({ reason: "relative-bound", momentId: moment.id });
      for (const reference of analysis.references) {
        if (!moments.has(reference.id)) {
          unresolved.push({ reason: "missing-moment", momentId: reference.id });
        }
      }
    }
  }

  for (const edge of edges) {
    incoming.get(edge.end.id)?.push(edge);
    if (moments.has(edge.start.id) && moments.has(edge.end.id)) {
      outgoing.get(edge.start.id)?.push(edge.end.id);
    }
    if (!moments.has(edge.start.id)) unresolved.push({ reason: "missing-moment", momentId: edge.start.id, constraintId: edge.id });
    if (!moments.has(edge.end.id)) unresolved.push({ reason: "missing-moment", momentId: edge.end.id, constraintId: edge.id });
    const duration = durationForEdge(edge, durations);
    if (duration === undefined) unresolved.push({ reason: "missing-duration", constraintId: edge.id });
    else if ("unresolved" in duration) {
      unresolved.push({ reason: "unresolved-duration", constraintId: edge.id });
    }
  }

  const cycles = analyzeCalculationDependencies(edges
    .filter((edge) => moments.has(edge.start.id) && moments.has(edge.end.id))
    .map((edge) => ({ result: edge.end, input: edge.start })));
  for (const [id, anchor] of orderAnchors) {
    const state = states.get(id);
    if (state === undefined || cycles.kind === "cyclic" ||
        (incoming.get(id)?.length ?? 0) !== 0 ||
        state.incompatible || (state.asserted !== undefined &&
          (!state.relative || !state.asserted.equals(anchor.value)))) {
      throw new Error(`Invalid order-derived calendar anchor for Moment ${id}.`);
    }
    if (state.relative) {
      const analysis = analyzeMomentSpecifications(
        moments.get(id)!.specifications, (left, right) => Temporal.PlainDate.compare(left, right),
      );
      if (analysis.kind !== "unresolved" || analysis.relativeBounds.some((bound) => {
        const reference = anchor.verifiedRelativeValues?.get(bound.reference.id);
        if (reference === undefined || !moments.has(bound.reference.id)) return true;
        const order = Temporal.PlainDate.compare(anchor.value, reference);
        return bound.direction === "minimum"
          ? order < 0 || (order === 0 && !bound.inclusive)
          : order > 0 || (order === 0 && !bound.inclusive);
      })) {
        throw new Error(`Invalid order-derived calendar anchor for Moment ${id}.`);
      }
    }
  }
  const blocked = new Set<EntityId>();
  const queue: EntityId[] = [];
  if (cycles.kind === "cyclic") {
    for (const cycle of cycles.cycles) {
      for (const entity of cycle.entities) {
        blocked.add(entity.id);
        queue.push(entity.id);
      }
    }
  }
  for (let index = 0; index < queue.length; index += 1) {
    for (const next of outgoing.get(queue[index]!) ?? []) {
      if (!blocked.has(next)) {
        blocked.add(next);
        queue.push(next);
      }
    }
  }

  // Asserted endpoints can be checked independently even inside blocked cycles.
  const checked = new Set<CalendarDurationResolutionConstraint>();
  const failedChecks = new Set<CalendarDurationResolutionConstraint>();
  const invalidAssertions = new Set<EntityId>();
  for (const edge of edges) {
    const start = states.get(edge.start.id);
    const end = states.get(edge.end.id);
    const duration = durationForEdge(edge, durations);
    if (start?.asserted === undefined || end?.asserted === undefined ||
        duration === undefined || "unresolved" in duration) continue;
    try {
      const evaluation = "bounds" in duration
        ? evaluateBoundedCalendarDurationConstraint(edge, duration, start.asserted, end.asserted)
        : evaluateCalendarDurationConstraint(edge, duration, start.asserted, end.asserted);
      checked.add(edge);
      if (evaluation.kind === "contradiction") {
        invalidAssertions.add(edge.end.id);
        contradictions.push({ reason: "asserted-date-mismatch", momentId: edge.end.id, constraintId: edge.id });
      }
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      failedChecks.add(edge);
      unresolved.push({
        reason: "unsupported-evaluation",
        constraintId: edge.id,
        message: error.message,
      });
    }
  }

  const values = new Map<EntityId, DateValue>();
  const ranges = new Map<EntityId, LiteralRange<DateValue>>();
  const rangeAnchors = new Set<EntityId>();
  const derived = new Map<EntityId, CalendarResolutionMoment["derived"]>();
  const bounded = new Map<EntityId, CalendarResolutionMoment["bounded"]>();
  const orderProvenance = new Map<EntityId, readonly DerivedProvenance[]>();
  const inverseSeeds = new Map<EntityId, {
    readonly range: LiteralRange<DateValue>;
    readonly provenance: DerivedProvenance;
  }[]>();
  const invalidInverseSeeds = new Set<EntityId>();
  const inverseChainSources = new Set<EntityId>();
  const indegree = new Map<EntityId, number>();
  for (const moment of orderedMoments) {
    if (!blocked.has(moment.id)) {
      indegree.set(moment.id, (incoming.get(moment.id) ?? []).filter((edge) => moments.has(edge.start.id)).length);
    }
  }
  const topologicalIndegree = new Map(indegree);
  const topologicalReady = orderedMoments.map((moment) => moment.id)
    .filter((id) => topologicalIndegree.get(id) === 0);
  const topologicalOrder: EntityId[] = [];
  while (topologicalReady.length > 0) {
    topologicalReady.sort(compareIds);
    const id = topologicalReady.shift()!;
    topologicalOrder.push(id);
    for (const next of outgoing.get(id) ?? []) {
      if (blocked.has(next)) continue;
      const count = topologicalIndegree.get(next)! - 1;
      topologicalIndegree.set(next, count);
      if (count === 0) topologicalReady.push(next);
    }
  }

  const backwardRanges = new Map<EntityId, LiteralRange<DateValue>>();
  for (const id of [...topologicalOrder].reverse()) {
    const state = states.get(id)!;
    if (state.incompatible || state.relative || invalidAssertions.has(id)) continue;
    const seedRanges = (inverseSeeds.get(id) ?? []).map((seed) => seed.range);
    const availableRanges = [
      ...(state.range === undefined ? [] : [state.range]),
      ...seedRanges,
    ];
    let endRange = state.range;
    if (seedRanges.length > 0) {
      const intersection = intersectRanges(
        availableRanges,
        (left, right) => Temporal.PlainDate.compare(left, right),
      );
      if (intersection.kind === "contradiction" || !rangeHasDate(intersection.range)) {
        if (state.asserted === undefined) invalidInverseSeeds.add(id);
        contradictions.push({ reason: "conflicting-candidates", momentId: id });
        continue;
      }
      endRange = intersection.range;
    }
    if (endRange === undefined) continue;
    backwardRanges.set(id, endRange);

    for (const edge of incoming.get(id) ?? []) {
      const source = states.get(edge.start.id);
      const duration = durationForEdge(edge, durations);
      if (source === undefined || source.incompatible || source.relative ||
          blocked.has(edge.start.id) || blocked.has(id) ||
          invalidAssertions.has(id) || invalidInverseSeeds.has(id) ||
          duration === undefined || "unresolved" in duration) {
        continue;
      }
      const predecessors = incoming.get(edge.start.id) ?? [];
      if (predecessors.length > 0 && predecessors.every((predecessor) => {
        const predecessorState = states.get(predecessor.start.id);
        const predecessorDuration = durationForEdge(predecessor, durations);
        const predecessorAnchor = predecessorState?.asserted ??
          orderAnchors.get(predecessor.start.id)?.value;
        return predecessorState !== undefined && predecessorAnchor !== undefined &&
          !predecessorState.incompatible && !invalidAssertions.has(predecessor.start.id) &&
          predecessorDuration !== undefined &&
          !("bounds" in predecessorDuration) && !("unresolved" in predecessorDuration);
      })) {
        continue;
      }
      try {
        const inverse = "bounds" in duration
          ? evaluateInverseBoundedCalendarDurationConstraint(edge, duration, singleDateInRange(endRange))
          : evaluateInverseCalendarDurationRangeConstraint(edge, duration, endRange);
        if (inverse.kind === "unresolved") continue;
        if (inverse.kind === "contradiction") {
          if (source.asserted === undefined) invalidInverseSeeds.add(edge.start.id);
          contradictions.push({
            reason: "no-inverse-date", momentId: edge.start.id, constraintId: edge.id,
          });
          continue;
        }
        const endDate = singleDateInRange(endRange);
        const intersection = intersectRanges(
          [inverse.expectedStart, ...(source.range === undefined ? [] : [source.range])],
          (left, right) => Temporal.PlainDate.compare(left, right),
        );
        if (intersection.kind === "contradiction" || !rangeHasDate(intersection.range)) {
          if (source.asserted !== undefined || ("bounds" in duration && endDate !== undefined)) {
            contradictions.push({
              reason: "asserted-date-mismatch",
              momentId: "bounds" in duration && endDate !== undefined ? edge.end.id : edge.start.id,
              constraintId: edge.id,
            });
            if (source.asserted === undefined) invalidInverseSeeds.add(edge.start.id);
          } else {
            invalidInverseSeeds.add(edge.start.id);
            contradictions.push({
              reason: "literal-bound-violation", momentId: edge.start.id, constraintId: edge.id,
            });
          }
          continue;
        }
        const seeds = inverseSeeds.get(edge.start.id) ?? [];
        const exactResult = endDate !== undefined && singleDateInRange(intersection.range) !== undefined;
        const dayWeekOnly = !("bounds" in duration) && duration.expression.components.every((component) =>
          component.unit === "days" || component.unit === "weeks",
        );
        const provenance = {
          ...inverse.provenance,
          inputs: [
            ...inverse.provenance.inputs,
            ...source.assertionIds.map((assertionId) => ({
              kind: "assertion" as const,
              id: assertionId,
            })),
          ],
        };
        seeds.push({
          range: intersection.range,
          provenance: exactResult && !("bounds" in duration)
            ? {
                ...provenance,
                method: dayWeekOnly
                  ? "inverse-day-week-duration-constraint"
                  : "inverse-calendar-duration-constraint",
              }
            : provenance,
        });
        inverseSeeds.set(edge.start.id, seeds);
        inverseChainSources.add(edge.start.id);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        unresolved.push({
          reason: "unsupported-evaluation",
          constraintId: edge.id,
          message: error.message,
        });
      }
    }
  }

  const ready = orderedMoments.map((moment) => moment.id).filter((id) => indegree.get(id) === 0);
  while (ready.length > 0) {
    ready.sort(compareIds);
    const id = ready.shift()!;
    const state = states.get(id)!;
    const candidates: Candidate[] = [];
    const candidateRanges: LiteralRange<DateValue>[] = [];
    const provenances: DerivedProvenance[] = [];
    const inheritedOrderProvenance = new Set<DerivedProvenance>();
    let hasBoundedIncoming = false;
    const orderAnchor = orderAnchors.get(id);
    if (orderAnchor !== undefined) {
      candidates.push({ value: orderAnchor.value });
      candidateRanges.push({
        lower: { value: orderAnchor.value, inclusive: true },
        upper: { value: orderAnchor.value, inclusive: true },
      });
      provenances.push(orderAnchor.provenance);
      inheritedOrderProvenance.add(orderAnchor.provenance);
    }
    const seeds = [...(inverseSeeds.get(id) ?? [])].sort((left, right) => {
      const leftId = left.provenance.inputs.find((input) => input.kind === "constraint")?.id;
      const rightId = right.provenance.inputs.find((input) => input.kind === "constraint")?.id;
      if (leftId === undefined) return rightId === undefined ? 0 : 1;
      return rightId === undefined ? -1 : compareIds(leftId, rightId);
    });
    for (const seed of seeds) {
      const value = singleDateInRange(seed.range);
      if (value !== undefined) candidates.push({ value });
      else hasBoundedIncoming = true;
      candidateRanges.push(seed.range);
      provenances.push(seed.provenance);
    }
    let incomplete = false;
    let invalid = state.incompatible || invalidAssertions.has(id) || invalidInverseSeeds.has(id);
    for (const edge of incoming.get(id) ?? []) {
      const anchorRange = ranges.get(edge.start.id);
      const anchor = values.get(edge.start.id) ??
        (anchorRange === undefined ? undefined : singleDateInRange(anchorRange));
      const duration = durationForEdge(edge, durations);
      if (duration !== undefined && "unresolved" in duration) {
        incomplete = true;
        continue;
      }
      const rangeAnchorIsUsable = anchorRange !== undefined && (
        duration !== undefined && "bounds" in duration
          ? (duration.bounds.minimum === undefined || anchorRange.lower !== undefined) &&
            (duration.bounds.maximum === undefined || anchorRange.upper !== undefined)
          : anchorRange.lower !== undefined && anchorRange.upper !== undefined
      );
      if ((anchor === undefined && !rangeAnchorIsUsable) || duration === undefined) {
        incomplete = true;
        if (moments.has(edge.start.id) && duration !== undefined && !checked.has(edge)) {
          unresolved.push({ reason: "blocked-dependency", constraintId: edge.id });
        }
        continue;
      }
      try {
        for (const provenance of orderProvenance.get(edge.start.id) ?? []) {
          inheritedOrderProvenance.add(provenance);
        }
        if (anchor === undefined) {
          rangeAnchors.add(edge.start.id);
          const lower = anchorRange!.lower;
          const upper = anchorRange!.upper;
          const expressions = "bounds" in duration
            ? [duration.bounds.minimum?.expression, duration.bounds.maximum?.expression].filter(
                (expression): expression is CalendarDurationExpression => expression !== undefined,
              )
            : [duration.expression];
          if (expressions.some((expression) =>
            expression.components.some((component) => component.unit !== "days" && component.unit !== "weeks"))) {
            throw new RangeError("Range propagation supports only day and week components.");
          }
          if ("bounds" in duration) {
            const first = duration.bounds.minimum === undefined || lower === undefined
              ? undefined
              : evaluateBoundedCalendarDurationConstraint(edge, duration, lower.value);
            const last = duration.bounds.maximum === undefined || upper === undefined
              ? undefined
              : evaluateBoundedCalendarDurationConstraint(edge, duration, upper.value);
            const evaluations = [first, last].filter((item) => item !== undefined);
            if (evaluations.some((item) => item.kind === "unresolved")) {
              incomplete = true;
              continue;
            }
            if (evaluations.some((item) => item.kind === "contradiction")) {
              invalid = true;
              contradictions.push({ reason: "conflicting-candidates", momentId: id });
              continue;
            }
            const firstResolved = first !== undefined && "evaluation" in first ? first : undefined;
            const lastResolved = last !== undefined && "evaluation" in last ? last : undefined;
            const firstBound = firstResolved?.evaluation.range.lower;
            const lastBound = lastResolved?.evaluation.range.upper;
            const range: LiteralRange<DateValue> = {
              ...(firstBound === undefined || lower === undefined ? {} : {
                lower: {
                  value: !lower?.inclusive && !firstBound.inclusive
                    ? firstBound.value.add({ days: 1 }) : firstBound.value,
                  inclusive: lower?.inclusive === true && firstBound.inclusive,
                },
              }),
              ...(lastBound === undefined || upper === undefined ? {} : {
                upper: {
                  value: !upper?.inclusive && !lastBound.inclusive
                    ? lastBound.value.subtract({ days: 1 }) : lastBound.value,
                  inclusive: upper?.inclusive === true && lastBound.inclusive,
                },
              }),
            };
            candidateRanges.push(range);
            const firstProvenance = firstResolved?.provenance ?? lastResolved?.provenance;
            if (!inverseChainSources.has(id) && firstProvenance !== undefined) provenances.push(firstProvenance);
            if (state.asserted !== undefined && !withinRange(state.asserted, range)) {
              invalid = true;
              contradictions.push({ reason: "asserted-date-mismatch", momentId: id, constraintId: edge.id });
            }
          } else {
            const first = evaluateCalendarDurationConstraint(edge, duration, lower!.value);
            const last = evaluateCalendarDurationConstraint(edge, duration, upper!.value);
            if (first.kind === "unresolved" || last.kind === "unresolved") {
              incomplete = true;
              continue;
            }
            const range: LiteralRange<DateValue> = {
              lower: { value: first.expectedEnd, inclusive: lower!.inclusive },
              upper: { value: last.expectedEnd, inclusive: upper!.inclusive },
            };
            candidateRanges.push(range);
            if (!inverseChainSources.has(id)) provenances.push(first.provenance);
            if (state.asserted !== undefined && !withinRange(state.asserted, range)) {
              invalid = true;
              contradictions.push({ reason: "asserted-date-mismatch", momentId: id, constraintId: edge.id });
            }
          }
          hasBoundedIncoming = true;
          continue;
        }
        if ("bounds" in duration) {
          const evaluation = evaluateBoundedCalendarDurationConstraint(edge, duration, anchor, state.asserted);
          if (evaluation.kind === "unresolved") {
            incomplete = true;
            continue;
          }
          hasBoundedIncoming = true;
          candidateRanges.push(evaluation.evaluation.range);
          provenances.push(evaluation.provenance);
          if (evaluation.kind === "contradiction") {
            invalid = true;
            if (!checked.has(edge) && state.asserted !== undefined) {
              contradictions.push({ reason: "asserted-date-mismatch", momentId: id, constraintId: edge.id });
            }
          }
        } else {
          const evaluation = evaluateCalendarDurationConstraint(edge, duration, anchor, state.asserted);
          if (evaluation.kind === "unresolved") {
            incomplete = true;
            continue;
          }
          candidateRanges.push({
            lower: { value: evaluation.expectedEnd, inclusive: true },
            upper: { value: evaluation.expectedEnd, inclusive: true },
          });
          candidates.push({ value: evaluation.expectedEnd });
          if (!inverseChainSources.has(id)) provenances.push(evaluation.provenance);
          if (evaluation.kind === "contradiction") {
            invalid = true;
            if (!checked.has(edge)) contradictions.push({ reason: "asserted-date-mismatch", momentId: id, constraintId: edge.id });
          }
          if (!withinRange(evaluation.expectedEnd, state.range)) {
            invalid = true;
            // An exact assertion mismatch is already reported above.
            if (state.asserted === undefined) contradictions.push({ reason: "literal-bound-violation", momentId: id, constraintId: edge.id });
          }
        }
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        incomplete = true;
        if (!failedChecks.has(edge)) {
          unresolved.push({
            reason: "unsupported-evaluation",
            constraintId: edge.id,
            message: error.message,
          });
        }
      }
    }
    let feasibleRange: LiteralRange<DateValue> | undefined;
    if (candidateRanges.length > 0) {
      const incomingIntersection = intersectRanges(
        candidateRanges,
        (left, right) => Temporal.PlainDate.compare(left, right),
      );
      if (incomingIntersection.kind === "contradiction" || !rangeHasDate(incomingIntersection.range)) {
        invalid = true;
        contradictions.push({ reason: "conflicting-candidates", momentId: id });
      } else {
        const boundedIntersection = intersectRanges(
          [incomingIntersection.range, ...(state.range === undefined ? [] : [state.range])],
          (left, right) => Temporal.PlainDate.compare(left, right),
        );
        if (boundedIntersection.kind === "contradiction" || !rangeHasDate(boundedIntersection.range)) {
          invalid = true;
          if (state.asserted === undefined) {
            contradictions.push({ reason: "literal-bound-violation", momentId: id });
          }
        } else {
          feasibleRange = boundedIntersection.range;
        }
      }
    }
    const hasOffsetProjection = feasibleRange !== undefined &&
      (incoming.get(id) ?? []).some((edge) => edge.durationSpecification !== undefined);
    if (!invalid && (!incomplete || inverseSeeds.has(id)) &&
        (!state.relative ||
          (!state.hasUnmatchedOffsetBound && (orderAnchor !== undefined || hasOffsetProjection)))) {
      for (const provenance of inheritedOrderProvenance) {
        if (!provenances.includes(provenance)) provenances.push(provenance);
      }
      if (inheritedOrderProvenance.size > 0) {
        orderProvenance.set(id, [...new Set(provenances)]);
      }
      const availableRange = feasibleRange ?? backwardRanges.get(id) ??
        (candidateRanges.length === 0 ? state.range : undefined);
      if (availableRange !== undefined) ranges.set(id, availableRange);
      const value = state.asserted ?? (feasibleRange === undefined
        ? candidates[0]?.value
        : singleDateInRange(feasibleRange));
      if (value !== undefined) {
        values.set(id, value);
        if (state.asserted === undefined) {
          derived.set(id, { value, provenance: provenances });
        }
        if (hasBoundedIncoming && feasibleRange !== undefined) {
          bounded.set(id, {
            range: feasibleRange,
            provenance: provenances,
          });
        }
      } else if (hasBoundedIncoming && feasibleRange !== undefined) {
        bounded.set(id, {
          range: feasibleRange,
          provenance: provenances,
        });
      } else if (availableRange?.lower === undefined || availableRange.upper === undefined) {
        unresolved.push({ reason: "missing-anchor", momentId: id });
      }
    }
    for (const next of outgoing.get(id) ?? []) {
      if (blocked.has(next)) continue;
      const count = indegree.get(next)! - 1;
      indegree.set(next, count);
      if (count === 0) ready.push(next);
    }
  }

  for (const id of [...blocked].sort(compareIds)) {
    unresolved.push({ reason: "blocked-dependency", momentId: id });
  }
  for (const [id, result] of bounded) {
    if (result !== undefined && singleDateInRange(result.range) === undefined) {
      rangeAnchors.add(id);
    }
  }
  for (const id of [...rangeAnchors].sort(compareIds)) {
    unresolved.push({ reason: "range-dependencies-unresolved", momentId: id });
  }
  const momentDurationResolutions = new Map<EntityId, MomentDurationResolution>();
  for (const moment of orderedMoments) {
    if (moment.duration === undefined) continue;
    const anchor = values.get(moment.id);
    const startRange = anchor === undefined
      ? ranges.get(moment.id) ?? states.get(moment.id)?.range
      : { lower: { value: anchor, inclusive: true }, upper: { value: anchor, inclusive: true } };
    const state = states.get(moment.id)!;
    const authoredRange = state.range;
    const rangeIsAuthored = startRange !== undefined && authoredRange !== undefined &&
      !state.relative && sameRange(startRange, authoredRange);
    const resolved = resolveMomentDurationInternal(
      moment.duration,
      startRange,
      moment.id,
      rangeIsAuthored,
    );
    momentDurationResolutions.set(moment.id, resolved);
    if (resolved.kind === "unresolved") {
      unresolved.push({
        reason: resolved.reason === "unsupported-evaluation" ? "unsupported-evaluation" : "unresolved-moment-duration",
        momentId: moment.id,
      });
    } else if (resolved.kind === "contradiction") {
      contradictions.push({ reason: "incompatible-specifications", momentId: moment.id, message: "Moment duration produces an empty end range." });
    }
  }

  return {
    status: contradictions.length > 0 ? "contradiction" : unresolved.length > 0 ? "unresolved" : "consistent",
    moments: orderedMoments.map((moment) => ({
      moment,
      ...(derived.has(moment.id) ? { derived: derived.get(moment.id)! } : {}),
      ...(bounded.has(moment.id) ? { bounded: bounded.get(moment.id)! } : {}),
      ...(momentDurationResolutions.has(moment.id) ? { duration: momentDurationResolutions.get(moment.id)! } : {}),
    })),
    contradictions,
    unresolved,
    cycles,
  };
}

export function resolveMomentDuration(
  duration: MomentDuration,
  startRange: LiteralRange<DateValue> | undefined,
  momentId: EntityId,
): MomentDurationResolution {
  return resolveMomentDurationInternal(duration, startRange, momentId, false);
}

function resolveMomentDurationInternal(
  duration: MomentDuration,
  startRange: LiteralRange<DateValue> | undefined,
  momentId: EntityId,
  mayProvePrecision: boolean,
): MomentDurationResolution {
  const provenance: DerivedProvenance = {
    kind: "derived", inputs: [{ id: momentId, kind: "moment" }], method: "moment-duration",
  };
  if (duration.kind === "unresolved") return { kind: "unresolved", reason: "unknown-duration" };
  if (startRange === undefined || (startRange.lower === undefined && startRange.upper === undefined)) {
    return { kind: "unresolved", reason: "missing-anchor" };
  }
  try {
    if (duration.kind === "bounded" && duration.bounds.minimum !== undefined &&
        duration.bounds.maximum !== undefined) {
      const dayWeekTotal = (expression: CalendarDurationExpression) => {
        if (expression.components.some((component) =>
          !Number.isSafeInteger(component.value) ||
          (component.unit !== "days" && component.unit !== "weeks"))) {
          return undefined;
        }
        return expression.components.reduce((total, component) =>
          total + BigInt(component.value) * (component.unit === "weeks" ? 7n : 1n), 0n);
      };
      const minimum = duration.bounds.minimum;
      const maximum = duration.bounds.maximum;
      const minimumDays = dayWeekTotal(minimum.expression);
      const maximumDays = dayWeekTotal(maximum.expression);
      if (minimumDays !== undefined && maximumDays !== undefined &&
          (minimumDays + (minimum.inclusive ? 0n : 1n) >
            maximumDays - (maximum.inclusive ? 0n : 1n))) {
        return { kind: "contradiction", provenance };
      }
    }
    const includedStartRange: LiteralRange<DateValue> = {
      ...(startRange.lower === undefined ? {} : {
        lower: {
          value: startRange.lower.inclusive ? startRange.lower.value : startRange.lower.value.add({ days: 1 }),
          inclusive: true,
        },
      }),
      ...(startRange.upper === undefined ? {} : {
        upper: {
          value: startRange.upper.inclusive ? startRange.upper.value : startRange.upper.value.subtract({ days: 1 }),
          inclusive: true,
        },
      }),
    };
    if (!rangeHasDate(includedStartRange)) return { kind: "contradiction", provenance };
    if (duration.kind === "bounded" && duration.bounds.minimum !== undefined &&
        duration.bounds.maximum !== undefined) {
      const evaluatesFeasibly = (start: DateValue) => {
        const evaluation = evaluateCalendarDurationBounds(duration.bounds, start);
        if (evaluation.kind === "unresolved") {
          throw new RangeError("Duration anchor is unavailable.");
        }
        return evaluation.kind === "resolved";
      };
      const lowerStart = includedStartRange.lower?.value;
      const upperStart = includedStartRange.upper?.value;
      if (
        (lowerStart === undefined || !evaluatesFeasibly(lowerStart)) &&
        (upperStart === undefined || !evaluatesFeasibly(upperStart))
      ) {
        const first = lowerStart ?? upperStart!;
        const direction = lowerStart === undefined ? -1 : 1;
        const boundary = lowerStart === undefined ? earliestDate : latestDate;
        const rangeEnd = lowerStart === undefined ? upperStart! : lowerStart;
        const availableDays = lowerStart !== undefined && upperStart !== undefined
          ? lowerStart.until(upperStart, { largestUnit: "day" }).days
          : Math.abs(first.until(boundary, { largestUnit: "day" }).days);
        // The starting date was already checked. Search at most one complete
        // 400-year Gregorian cycle beyond it.
        const daysToCheck = Math.min(availableDays, 146_096);
        let feasible = false;
        for (let offset = 1; offset <= daysToCheck && !feasible; offset += 1) {
          const start = rangeEnd.add({ days: direction * offset });
          feasible = evaluatesFeasibly(start);
        }
        if (!feasible) return { kind: "contradiction", provenance };
      }
    }
    const shift = (value: DateValue, expression: CalendarDurationExpression) => {
      const evaluation = evaluateCalendarDurationExpressions([expression], value);
      if (evaluation.kind !== "resolved") throw new RangeError("Duration anchor is unavailable.");
      return evaluation.end;
    };
    if (duration.kind === "exact") {
      const range: LiteralRange<DateValue> = {
        ...(includedStartRange.lower === undefined ? {} : { lower: { value: shift(includedStartRange.lower.value, duration.expression), inclusive: true } }),
        ...(includedStartRange.upper === undefined ? {} : { upper: { value: shift(includedStartRange.upper.value, duration.expression), inclusive: true } }),
      };
      return rangeHasDate(range)
        ? {
            kind: "exact",
            range,
            precision: momentSpanPrecision(
              [duration.expression],
              includedStartRange,
              range,
              mayProvePrecision,
              shift,
            ),
            provenance,
          }
        : { kind: "contradiction", provenance };
    }
    const range: LiteralRange<DateValue> = {
      ...(includedStartRange.lower === undefined || duration.bounds.minimum === undefined ? {} : {
        lower: { value: shift(includedStartRange.lower.value, duration.bounds.minimum.expression), inclusive: duration.bounds.minimum.inclusive },
      }),
      ...(includedStartRange.upper === undefined || duration.bounds.maximum === undefined ? {} : {
        upper: { value: shift(includedStartRange.upper.value, duration.bounds.maximum.expression), inclusive: duration.bounds.maximum.inclusive },
      }),
    };
    return rangeHasDate(range)
      ? {
          kind: "bounded",
          range,
          precision: boundedMomentSpanPrecision(
            duration.bounds,
            includedStartRange,
            range,
            mayProvePrecision,
          ),
          provenance,
        }
      : { kind: "contradiction", provenance };
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return { kind: "unresolved", reason: "unsupported-evaluation" };
  }
}

const precisionEnumerationLimit = 512;

function momentSpanPrecision(
  expressions: readonly CalendarDurationExpression[],
  includedStartRange: LiteralRange<DateValue>,
  envelope: LiteralRange<DateValue>,
  mayProvePrecision: boolean,
  shift: (value: DateValue, expression: CalendarDurationExpression) => DateValue,
): MomentDurationPrecision {
  if (!mayProvePrecision || expressions.length === 0) return "unknown";
  if (includedStartRange.lower === undefined || includedStartRange.upper === undefined ||
      envelope.lower === undefined || envelope.upper === undefined) {
    return "unknown";
  }

  const startDays = rangeDayCount(includedStartRange);
  const endDays = rangeDayCount(envelope);
  if (startDays === undefined || endDays === undefined ||
      startDays > precisionEnumerationLimit || endDays > precisionEnumerationLimit) {
    return "unknown";
  }

  const attainable = new Set<string>();
  for (const expression of expressions) {
    for (let offset = 0; offset < startDays; offset += 1) {
      let end: DateValue;
      try {
        end = shift(includedStartRange.lower.value.add({ days: offset }), expression);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        return "unknown";
      }
      if (!withinRange(end, envelope)) return "unknown";
      attainable.add(end.toString());
    }
  }
  for (let offset = 0; offset < endDays; offset += 1) {
    if (!attainable.has(envelope.lower.value.add({ days: offset }).toString())) {
      return "known-inexact";
    }
  }
  return "exact";
}

function boundedMomentSpanPrecision(
  bounds: Extract<MomentDuration, { readonly kind: "bounded" }>["bounds"],
  includedStartRange: LiteralRange<DateValue>,
  envelope: LiteralRange<DateValue>,
  mayProvePrecision: boolean,
): MomentDurationPrecision {
  if (!mayProvePrecision ||
      bounds.minimum === undefined || bounds.maximum === undefined ||
      !isContinuousDayExpression(bounds.minimum.expression) ||
      !isContinuousDayExpression(bounds.maximum.expression) ||
      includedStartRange.lower === undefined || includedStartRange.upper === undefined ||
      envelope.lower === undefined || envelope.upper === undefined) {
    return "unknown";
  }

  const minimum = continuousDayTotal(bounds.minimum.expression);
  const maximum = continuousDayTotal(bounds.maximum.expression);
  const startDays = rangeDayCount(includedStartRange);
  if (minimum === undefined || maximum === undefined) return "unknown";
  const effectiveMinimum = bounds.minimum.inclusive ? minimum : minimum + 1n;
  const effectiveMaximum = bounds.maximum.inclusive ? maximum : maximum - 1n;
  const durationDays =
    effectiveMaximum - effectiveMinimum + 1n;
  if (startDays === undefined || durationDays <= 0n ||
      effectiveMinimum < BigInt(Number.MIN_SAFE_INTEGER) ||
      effectiveMaximum > BigInt(Number.MAX_SAFE_INTEGER) ||
      BigInt(startDays) * durationDays > BigInt(precisionEnumerationLimit)) {
    return "unknown";
  }

  const firstDay = Number(effectiveMinimum);
  const durationCount = Number(durationDays);
  const attainable = new Set<string>();
  for (let startOffset = 0; startOffset < startDays; startOffset += 1) {
    const start = includedStartRange.lower.value.add({ days: startOffset });
    try {
      if (evaluateCalendarDurationBounds(bounds, start).kind !== "resolved") return "unknown";
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      return "unknown";
    }
    for (let durationOffset = 0; durationOffset < durationCount; durationOffset += 1) {
      try {
        const end = start.add({ days: firstDay + durationOffset });
        if (!withinRange(end, envelope)) return "unknown";
        attainable.add(end.toString());
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        return "unknown";
      }
    }
  }

  const envelopeDays = rangeDayCount(envelope);
  if (envelopeDays === undefined || envelopeDays > precisionEnumerationLimit) return "unknown";
  for (let offset = 0; offset < envelopeDays; offset += 1) {
    const date = envelope.lower.value.add({ days: offset });
    if (withinRange(date, envelope) && !attainable.has(date.toString())) {
      return "known-inexact";
    }
  }
  return "exact";
}

function isContinuousDayExpression(expression: CalendarDurationExpression): boolean {
  return expression.components.every(
    (component) =>
      Number.isSafeInteger(component.value) &&
      (component.unit === "days" || component.unit === "weeks"),
  );
}

function continuousDayTotal(expression: CalendarDurationExpression): bigint | undefined {
  if (!isContinuousDayExpression(expression)) return undefined;
  return expression.components.reduce(
    (total, component) => total + BigInt(component.value) * (component.unit === "weeks" ? 7n : 1n),
    0n,
  );
}

function rangeDayCount(range: LiteralRange<DateValue>): number | undefined {
  if (range.lower === undefined || range.upper === undefined) return undefined;
  const days = range.lower.value.until(range.upper.value, { largestUnit: "day" }).days + 1;
  return Number.isSafeInteger(days) && days > 0 ? days : undefined;
}

function sameRange(left: LiteralRange<DateValue>, right: LiteralRange<DateValue>): boolean {
  return sameEndpoint(left.lower, right.lower) && sameEndpoint(left.upper, right.upper);
}

function sameEndpoint(
  left: { readonly value: DateValue; readonly inclusive: boolean } | undefined,
  right: { readonly value: DateValue; readonly inclusive: boolean } | undefined,
): boolean {
  return left === undefined
    ? right === undefined
    : right !== undefined &&
      left.inclusive === right.inclusive &&
      Temporal.PlainDate.compare(left.value, right.value) === 0;
}

function durationForEdge(
  edge: CalendarDurationResolutionConstraint,
  durations: ReadonlyMap<EntityId, CalendarDuration>,
): CalendarDuration | undefined {
  const specification = edge.durationSpecification;
  if (specification === undefined) return durations.get(edge.duration.id);
  const base = {
    id: edge.duration.id,
    kind: "duration" as const,
    name: "Inline offset",
    provenance: specification.provenance,
  };
  if (specification.kind === "unresolved") return { ...base, unresolved: true };
  if (specification.kind === "exact") return { ...base, expression: specification.expression };
  return { ...base, bounds: specification.bounds };
}

export function singleDateInRange(range: LiteralRange<DateValue>): DateValue | undefined {
  try {
    const first = range.lower === undefined
      ? earliestDate
      : range.lower.inclusive ? range.lower.value : range.lower.value.add({ days: 1 });
    const last = range.upper === undefined
      ? latestDate
      : range.upper.inclusive ? range.upper.value : range.upper.value.subtract({ days: 1 });
    return first !== undefined && last !== undefined && first.equals(last) ? first : undefined;
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return undefined;
  }
}

function withinRange(value: DateValue, range?: LiteralRange<DateValue>): boolean {
  const lower = range?.lower;
  const upper = range?.upper;
  const lowerOrder = lower === undefined ? 1 : Temporal.PlainDate.compare(value, lower.value);
  const upperOrder = upper === undefined ? -1 : Temporal.PlainDate.compare(value, upper.value);
  return (lower === undefined || lowerOrder > 0 || (lowerOrder === 0 && lower.inclusive)) &&
    (upper === undefined || upperOrder < 0 || (upperOrder === 0 && upper.inclusive));
}

export function rangeHasDate(range?: LiteralRange<DateValue>): boolean {
  try {
    const lower = range?.lower;
    const upper = range?.upper;
    const first = lower === undefined ? earliestDate :
      lower.inclusive ? lower.value : lower.value.add({ days: 1 });
    const last = upper === undefined ? latestDate :
      upper.inclusive ? upper.value : upper.value.subtract({ days: 1 });
    return Temporal.PlainDate.compare(first, last) <= 0;
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return false;
  }
}
