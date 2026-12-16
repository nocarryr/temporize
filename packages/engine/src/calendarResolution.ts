import { Temporal } from "@js-temporal/polyfill";
import type {
  BoundedCalendarDuration,
  CalendarDurationConstraint,
  DefinedCalendarDuration,
  DerivedProvenance,
  EntityId,
  MomentEntity,
  UnresolvedCalendarDuration,
} from "@temporize/core";
import {
  evaluateBoundedCalendarDurationConstraint,
  evaluateCalendarDurationConstraint,
  evaluateInverseCalendarDurationConstraint,
  evaluateInverseCalendarDurationRangeConstraint,
} from "./calendarDurations.js";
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
    | "unsupported-evaluation";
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
}

export interface CalendarResolution {
  /** Status covers only the supplied calendar relationships and Moment specifications. */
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
  readonly relative: boolean;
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

/** Resolves forward relationships and conservative day/week inverse seeds.
 * Unresolved durations block derivation while retaining structural dependencies.
 */
export function resolveCalendarDurations(
  moments: ReadonlyMap<EntityId, MomentEntity<DateValue>>,
  durations: ReadonlyMap<EntityId, DefinedCalendarDuration | BoundedCalendarDuration | UnresolvedCalendarDuration>,
  constraints: readonly CalendarDurationConstraint[],
): CalendarResolution {
  return resolveCalendarDurationsWithOrderAnchors(moments, durations, constraints, new Map());
}

export function resolveCalendarDurationsWithOrderAnchors(
  moments: ReadonlyMap<EntityId, MomentEntity<DateValue>>,
  durations: ReadonlyMap<EntityId, DefinedCalendarDuration | BoundedCalendarDuration | UnresolvedCalendarDuration>,
  constraints: readonly CalendarDurationConstraint[],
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
  const incoming = new Map<EntityId, CalendarDurationConstraint[]>();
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
    const relative = analysis.kind === "unresolved" && analysis.reason === "relative-reference";
    states.set(moment.id, { range, asserted, relative, incompatible });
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
    const duration = durations.get(edge.duration.id);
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
  const checked = new Set<CalendarDurationConstraint>();
  const failedChecks = new Set<CalendarDurationConstraint>();
  const invalidAssertions = new Set<EntityId>();
  for (const edge of edges) {
    const start = states.get(edge.start.id);
    const end = states.get(edge.end.id);
    const duration = durations.get(edge.duration.id);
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
  const outgoingEdges = new Map<EntityId, CalendarDurationConstraint[]>();
  for (const edge of edges) {
    const list = outgoingEdges.get(edge.start.id) ?? [];
    list.push(edge);
    outgoingEdges.set(edge.start.id, list);
  }

  // Only seed an entire isolated chain from independently asserted terminal bounds.
  for (const root of orderedMoments) {
    if ((incoming.get(root.id)?.length ?? 0) !== 0) continue;
    const chain: CalendarDurationConstraint[] = [];
    let current = root;
    while (!blocked.has(current.id)) {
      const currentState = states.get(current.id)!;
      if (currentState.asserted !== undefined || currentState.relative || currentState.incompatible) break;
      const next = outgoingEdges.get(current.id) ?? [];
      if (next.length !== 1) break;
      const edge = next[0]!;
      const target = moments.get(edge.end.id);
      const duration = durations.get(edge.duration.id);
      if (target === undefined || blocked.has(target.id) ||
          (incoming.get(target.id)?.length ?? 0) !== 1 ||
          duration === undefined || "bounds" in duration || "unresolved" in duration ||
          duration.expression.components.some((component) =>
            component.unit !== "days" && component.unit !== "weeks")) break;
      chain.push(edge);
      current = target;
    }
    const terminal = states.get(current.id)!;
    if (chain.length < 2 || (outgoingEdges.get(current.id)?.length ?? 0) !== 0 ||
        terminal.range?.lower === undefined || terminal.range.upper === undefined ||
        terminal.incompatible || terminal.relative ||
        invalidAssertions.has(current.id)) continue;

    let endRange: LiteralRange<DateValue> = terminal.range;
    const seeds: { id: EntityId; range: LiteralRange<DateValue>; provenance: DerivedProvenance }[] = [];
    let complete = true;
    for (const edge of [...chain].reverse()) {
      const duration = durations.get(edge.duration.id);
      if (duration === undefined || "bounds" in duration || "unresolved" in duration) {
        throw new Error("Inverse chain Duration is missing, bounded, or unresolved.");
      }
      try {
        const inverseRange = evaluateInverseCalendarDurationRangeConstraint(edge, duration, endRange);
        if (inverseRange.kind === "contradiction") {
          contradictions.push({ reason: "no-inverse-date", momentId: edge.start.id, constraintId: edge.id });
          for (const link of chain) invalidInverseSeeds.add(link.start.id);
          complete = false;
          break;
        }
        if (inverseRange.kind !== "derived") {
          complete = false;
          break;
        }
        const end = singleDateInRange(endRange);
        const inverse = end === undefined
          ? undefined
          : evaluateInverseCalendarDurationConstraint(edge, duration, end);
        if (inverse !== undefined && inverse.kind !== "derived") {
          complete = false;
          break;
        }
        const sourceRange = states.get(edge.start.id)!.range;
        const intersection = intersectRanges(
          [inverseRange.expectedStart, ...(sourceRange === undefined ? [] : [sourceRange])],
          (left, right) => Temporal.PlainDate.compare(left, right),
        );
        if (intersection.kind === "contradiction" || !rangeHasDate(intersection.range)) {
          contradictions.push({ reason: "literal-bound-violation", momentId: edge.start.id, constraintId: edge.id });
          for (const link of chain) invalidInverseSeeds.add(link.start.id);
          complete = false;
          break;
        }
        endRange = intersection.range;
        seeds.push({
          id: edge.start.id,
          range: endRange,
          provenance: inverse?.kind === "derived" ? inverse.provenance : inverseRange.provenance,
        });
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        unresolved.push({ reason: "unsupported-evaluation", constraintId: edge.id, message: error.message });
        complete = false;
        break;
      }
    }
    if (complete) {
      for (const seed of seeds) {
        inverseSeeds.set(seed.id, [seed]);
        inverseChainSources.add(seed.id);
      }
    }
  }
  for (const edge of edges) {
    const source = states.get(edge.start.id);
    const target = states.get(edge.end.id);
    const duration = durations.get(edge.duration.id);
    if (
      source === undefined || source.asserted !== undefined ||
      source.incompatible || source.relative ||
      (incoming.get(edge.start.id)?.length ?? 0) > 0 ||
      blocked.has(edge.start.id) || blocked.has(edge.end.id) ||
      target?.range?.lower === undefined || target.range.upper === undefined ||
      target.incompatible || target.relative ||
      invalidAssertions.has(edge.end.id) ||
      duration === undefined || "bounds" in duration || "unresolved" in duration
    ) {
      continue;
    }
    try {
      let candidate: { range: LiteralRange<DateValue>; provenance: DerivedProvenance } | undefined;
      const rangeEvaluation = evaluateInverseCalendarDurationRangeConstraint(edge, duration, target.range);
      const impossible = rangeEvaluation.kind === "contradiction";
      if (target.asserted === undefined) {
        if (rangeEvaluation.kind === "derived") {
          candidate = { range: rangeEvaluation.expectedStart, provenance: rangeEvaluation.provenance };
        }
      } else if (rangeEvaluation.kind === "derived") {
        const evaluation = evaluateInverseCalendarDurationConstraint(edge, duration, target.asserted);
        if (evaluation.kind === "derived") {
          candidate = {
            range: {
              lower: { value: evaluation.expectedStart, inclusive: true },
              upper: { value: evaluation.expectedStart, inclusive: true },
            },
            provenance: evaluation.provenance,
          };
        }
      }
      if (impossible) {
        invalidInverseSeeds.add(edge.start.id);
        contradictions.push({
          reason: "no-inverse-date", momentId: edge.start.id, constraintId: edge.id,
        });
      } else if (candidate !== undefined) {
        const seeds = inverseSeeds.get(edge.start.id) ?? [];
        seeds.push(candidate);
        inverseSeeds.set(edge.start.id, seeds);
      }
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      unresolved.push({
        reason: "unsupported-evaluation",
        constraintId: edge.id,
        message: error.message,
      });
    }
  }
  const indegree = new Map<EntityId, number>();
  for (const moment of orderedMoments) {
    if (!blocked.has(moment.id)) {
      indegree.set(moment.id, (incoming.get(moment.id) ?? []).filter((edge) => moments.has(edge.start.id)).length);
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
    for (const seed of inverseSeeds.get(id) ?? []) {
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
      const duration = durations.get(edge.duration.id);
      if (duration !== undefined && "unresolved" in duration) {
        incomplete = true;
        continue;
      }
      if ((anchor === undefined && (anchorRange?.lower === undefined || anchorRange.upper === undefined)) ||
          duration === undefined) {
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
          const lower = anchorRange!.lower!;
          const upper = anchorRange!.upper!;
          const expressions = "bounds" in duration
            ? [duration.bounds.minimum?.expression, duration.bounds.maximum?.expression]
            : [duration.expression];
          if (expressions.some((expression) => expression === undefined)) {
            throw new RangeError("Range propagation requires both duration bounds.");
          }
          if (expressions.some((expression) =>
            expression!.components.some((component) => component.unit !== "days" && component.unit !== "weeks"))) {
            throw new RangeError("Range propagation supports only day and week components.");
          }
          if ("bounds" in duration) {
            const first = evaluateBoundedCalendarDurationConstraint(edge, duration, lower.value);
            const last = evaluateBoundedCalendarDurationConstraint(edge, duration, upper.value);
            if (first.kind === "unresolved" || last.kind === "unresolved") {
              incomplete = true;
              continue;
            }
            if (first.kind === "contradiction" || last.kind === "contradiction") {
              invalid = true;
              contradictions.push({ reason: "conflicting-candidates", momentId: id });
              continue;
            }
            const firstBound = first.evaluation.range.lower!;
            const lastBound = last.evaluation.range.upper!;
            // Two exclusive date endpoints each remove a day from the attainable sum.
            const range: LiteralRange<DateValue> = {
              lower: {
                value: !lower.inclusive && !firstBound.inclusive
                  ? firstBound.value.add({ days: 1 }) : firstBound.value,
                inclusive: lower.inclusive && firstBound.inclusive,
              },
              upper: {
                value: !upper.inclusive && !lastBound.inclusive
                  ? lastBound.value.subtract({ days: 1 }) : lastBound.value,
                inclusive: upper.inclusive && lastBound.inclusive,
              },
            };
            candidateRanges.push(range);
            if (!inverseChainSources.has(id)) provenances.push(first.provenance);
            if (state.asserted !== undefined && !withinRange(state.asserted, range)) {
              invalid = true;
              contradictions.push({ reason: "asserted-date-mismatch", momentId: id, constraintId: edge.id });
            }
          } else {
            const first = evaluateCalendarDurationConstraint(edge, duration, lower.value);
            const last = evaluateCalendarDurationConstraint(edge, duration, upper.value);
            if (first.kind === "unresolved" || last.kind === "unresolved") {
              incomplete = true;
              continue;
            }
            const range: LiteralRange<DateValue> = {
              lower: { value: first.expectedEnd, inclusive: lower.inclusive },
              upper: { value: last.expectedEnd, inclusive: upper.inclusive },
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
    if (!invalid && !incomplete && (!state.relative || orderAnchor !== undefined)) {
      for (const provenance of inheritedOrderProvenance) {
        if (!provenances.includes(provenance)) provenances.push(provenance);
      }
      if (inheritedOrderProvenance.size > 0) {
        orderProvenance.set(id, [...new Set(provenances)]);
      }
      const availableRange = feasibleRange ?? (candidateRanges.length === 0 ? state.range : undefined);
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
  return {
    status: contradictions.length > 0 ? "contradiction" : unresolved.length > 0 ? "unresolved" : "consistent",
    moments: orderedMoments.map((moment) => ({
      moment,
      ...(derived.has(moment.id) ? { derived: derived.get(moment.id)! } : {}),
      ...(bounded.has(moment.id) ? { bounded: bounded.get(moment.id)! } : {}),
    })),
    contradictions,
    unresolved,
    cycles,
  };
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
