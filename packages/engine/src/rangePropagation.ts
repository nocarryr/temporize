import type {
  BoundEndpoint,
  EntityId,
  EntityReference,
  MomentConstraint,
  MomentEntity,
} from "@temporize/core";
import {
  normalizeMomentOrderConstraint,
  type MomentOrderEdge,
} from "./relations.js";
import { intersectRanges } from "./ranges.js";
import type {
  LiteralRange,
  RangeComparator,
  RangeEndpoint,
} from "./ranges.js";

interface EndpointState<Value> {
  readonly endpoint: RangeEndpoint<Value>;
  readonly assertionIds: ReadonlySet<EntityId>;
  readonly constraintIds: ReadonlySet<EntityId>;
  readonly derivedMomentIds: ReadonlySet<EntityId>;
}

interface RangeState<Value> {
  lower?: EndpointState<Value>;
  upper?: EndpointState<Value>;
}

export interface DerivedMomentRangeSeed<Value> {
  readonly range: LiteralRange<Value>;
  readonly constraintIds: readonly EntityId[];
}

export type PropagatedMomentRange<Value> = (
  | {
      readonly kind: "feasible";
      readonly moment: EntityReference<"moment">;
      readonly range: LiteralRange<Value>;
      readonly assertionIds: readonly EntityId[];
      readonly constraintIds: readonly EntityId[];
    }
  | {
      readonly kind: "unresolved";
      readonly moment: EntityReference<"moment">;
      readonly range: LiteralRange<Value>;
      readonly assertionIds: readonly EntityId[];
      readonly constraintIds: readonly EntityId[];
    }
  | {
      readonly kind: "contradiction";
      readonly moment: EntityReference<"moment">;
      readonly assertionIds: readonly EntityId[];
      readonly constraintIds: readonly EntityId[];
    }) & {
      readonly derivedFrom?: readonly EntityReference<"moment">[];
    };

export interface MomentRangeConflict<Value> {
  readonly reason: "empty-propagated-range";
  readonly moment: EntityReference<"moment">;
  readonly lower: RangeEndpoint<Value>;
  readonly upper: RangeEndpoint<Value>;
  readonly assertionIds: readonly EntityId[];
  readonly constraintIds: readonly EntityId[];
  readonly derivedFrom?: readonly EntityReference<"moment">[];
}

export type MomentRangePropagation<Value> =
  | {
      readonly kind: "consistent";
      readonly momentRanges: readonly PropagatedMomentRange<Value>[];
      readonly missingReferences: readonly EntityReference<"moment">[];
    }
  | {
      readonly kind: "unresolved";
      readonly momentRanges: readonly PropagatedMomentRange<Value>[];
      readonly missingReferences: readonly EntityReference<"moment">[];
    }
  | {
      readonly kind: "contradiction";
      readonly momentRanges: readonly PropagatedMomentRange<Value>[];
      readonly conflicts: readonly MomentRangeConflict<Value>[];
      readonly missingReferences: readonly EntityReference<"moment">[];
    };

export function propagateMomentRanges<Value>(
  moments: ReadonlyMap<EntityId, MomentEntity<Value>>,
  constraints: Iterable<MomentConstraint>,
  compare: RangeComparator<Value>,
  derivedRanges?: ReadonlyMap<EntityId, DerivedMomentRangeSeed<Value>>,
  rangeHasValues?: (range: LiteralRange<Value>) => boolean,
): MomentRangePropagation<Value> {
  const allConstraints = [...constraints];
  const references = collectReferences(moments, allConstraints);
  const states = new Map<EntityId, RangeState<Value>>(
    [...references.keys()].map((id) => [id, {}]),
  );

  for (const [id, moment] of moments) {
    if (id !== moment.id) {
      throw new Error(`Moment map key does not match entity ID ${moment.id}.`);
    }
    seedRange(states, moment, compare);
  }
  for (const [id, seed] of derivedRanges ?? []) {
    if (!moments.has(id)) {
      throw new Error(`Derived range references missing Moment ${id}.`);
    }
    const state = requiredState(states, id);
    const endpoint = (value: RangeEndpoint<Value>): EndpointState<Value> => ({
      endpoint: value,
      assertionIds: new Set(),
      constraintIds: new Set(seed.constraintIds),
      derivedMomentIds: new Set([id]),
    });
    if (seed.range.lower !== undefined) {
      state.lower = stricterLower(state.lower, endpoint(seed.range.lower), compare);
    }
    if (seed.range.upper !== undefined) {
      state.upper = stricterUpper(state.upper, endpoint(seed.range.upper), compare);
    }
  }

  const edges = allConstraints
    .flatMap((constraint) => normalizeMomentOrderConstraint(constraint))
    .sort(compareEdges);
  let changed = true;
  while (changed) {
    changed = false;
    for (const edge of edges) {
      const source = requiredState(states, edge.from);
      const target = requiredState(states, edge.to);
      const lowerChanged = propagateLower(
        source.lower,
        target,
        edge,
        compare,
      );
      const upperChanged = propagateUpper(
        source,
        target.upper,
        edge,
        compare,
      );
      changed ||= lowerChanged || upperChanged;
    }
  }

  const conflicts: MomentRangeConflict<Value>[] = [];
  const momentRanges: PropagatedMomentRange<Value>[] = [];
  for (const moment of references.values()) {
    const state = requiredState(states, moment.id);
    const intersection =
      state.lower === undefined && state.upper === undefined
        ? intersectRanges<Value>([], compare)
        : intersectRanges(
            [
              {
                ...(state.lower === undefined
                  ? {}
                  : { lower: state.lower.endpoint }),
                ...(state.upper === undefined
                  ? {}
                  : { upper: state.upper.endpoint }),
              },
            ],
            compare,
          );
    const assertionIds = sortedUnion(
      state.lower?.assertionIds,
      state.upper?.assertionIds,
    );
    const constraintIds = sortedUnion(
      state.lower?.constraintIds,
      state.upper?.constraintIds,
    );
    const derivedFrom = sortedUnion(
      state.lower?.derivedMomentIds,
      state.upper?.derivedMomentIds,
    ).map((id) => ({ kind: "moment" as const, id }));
    const derivedSources = derivedFrom.length === 0 ? {} : { derivedFrom };

    if (intersection.kind === "contradiction" ||
      (state.lower !== undefined && state.upper !== undefined &&
        rangeHasValues !== undefined && !rangeHasValues(intersection.range))) {
      if (state.lower === undefined || state.upper === undefined) {
        throw new Error("A contradictory range must have both endpoints.");
      }
      conflicts.push({
        reason: "empty-propagated-range",
        moment,
        lower: state.lower.endpoint,
        upper: state.upper.endpoint,
        assertionIds,
        constraintIds,
        ...derivedSources,
      });
      momentRanges.push({
        kind: "contradiction",
        moment,
        assertionIds,
        constraintIds,
        ...derivedSources,
      });
      continue;
    }

    momentRanges.push({
      kind: moments.has(moment.id) ? "feasible" : "unresolved",
      moment,
      range: intersection.range,
      assertionIds,
      constraintIds,
      ...derivedSources,
    });
  }

  const missingReferences = [...references.values()]
    .filter((reference) => !moments.has(reference.id))
    .sort(compareReferences);
  if (conflicts.length > 0) {
    return {
      kind: "contradiction",
      momentRanges,
      conflicts,
      missingReferences,
    };
  }
  if (missingReferences.length > 0) {
    return { kind: "unresolved", momentRanges, missingReferences };
  }
  return { kind: "consistent", momentRanges, missingReferences };
}

function seedRange<Value>(
  states: Map<EntityId, RangeState<Value>>,
  moment: MomentEntity<Value>,
  compare: RangeComparator<Value>,
): void {
  const state = requiredState(states, moment.id);
  for (const specification of moment.specifications) {
    if (specification.kind === "exact") {
      const endpoint = sourceEndpoint(
        { value: specification.value, inclusive: true },
        specification.id,
      );
      state.lower = stricterLower(state.lower, endpoint, compare);
      state.upper = stricterUpper(state.upper, endpoint, compare);
      continue;
    }
    if (specification.kind !== "bounded") {
      continue;
    }

    const lower = literalEndpoint(specification.range.minimum);
    if (lower !== undefined) {
      state.lower = stricterLower(
        state.lower,
        sourceEndpoint(lower, specification.id),
        compare,
      );
    }
    const upper = literalEndpoint(specification.range.maximum);
    if (upper !== undefined) {
      state.upper = stricterUpper(
        state.upper,
        sourceEndpoint(upper, specification.id),
        compare,
      );
    }
  }
}

function literalEndpoint<Value>(
  endpoint: BoundEndpoint<Value, "moment"> | undefined,
): RangeEndpoint<Value> | undefined {
  return endpoint?.kind === "value"
    ? { value: endpoint.value, inclusive: endpoint.inclusive }
    : undefined;
}

function sourceEndpoint<Value>(
  endpoint: RangeEndpoint<Value>,
  assertionId: EntityId,
): EndpointState<Value> {
  return {
    endpoint,
    assertionIds: new Set([assertionId]),
    constraintIds: new Set(),
    derivedMomentIds: new Set(),
  };
}

function propagateLower<Value>(
  lower: EndpointState<Value> | undefined,
  target: RangeState<Value>,
  edge: MomentOrderEdge,
  compare: RangeComparator<Value>,
): boolean {
  if (lower === undefined) {
    return false;
  }
  const candidate = propagatedEndpoint(lower, edge);
  const next = stricterLower(target.lower, candidate, compare);
  if (endpointStateEquals(target.lower, next, compare)) {
    return false;
  }
  target.lower = next;
  return true;
}

function propagateUpper<Value>(
  source: RangeState<Value>,
  upper: EndpointState<Value> | undefined,
  edge: MomentOrderEdge,
  compare: RangeComparator<Value>,
): boolean {
  if (upper === undefined) {
    return false;
  }
  const candidate = propagatedEndpoint(upper, edge);
  const next = stricterUpper(source.upper, candidate, compare);
  if (endpointStateEquals(source.upper, next, compare)) {
    return false;
  }
  source.upper = next;
  return true;
}

function propagatedEndpoint<Value>(
  source: EndpointState<Value>,
  edge: MomentOrderEdge,
): EndpointState<Value> {
  return {
    endpoint: {
      value: source.endpoint.value,
      inclusive: edge.strict ? false : source.endpoint.inclusive,
    },
    assertionIds: source.assertionIds,
    constraintIds: new Set([...source.constraintIds, edge.constraintId]),
    derivedMomentIds: source.derivedMomentIds,
  };
}

function stricterLower<Value>(
  current: EndpointState<Value> | undefined,
  candidate: EndpointState<Value>,
  compare: RangeComparator<Value>,
): EndpointState<Value> {
  if (current === undefined) {
    return candidate;
  }
  const order = compare(candidate.endpoint.value, current.endpoint.value);
  if (order > 0) {
    return candidate;
  }
  if (order < 0) {
    return current;
  }
  if (current.endpoint.inclusive && !candidate.endpoint.inclusive) {
    return candidate;
  }
  if (!current.endpoint.inclusive && candidate.endpoint.inclusive) {
    return current;
  }
  return mergeEndpointCauses(current, candidate);
}

function stricterUpper<Value>(
  current: EndpointState<Value> | undefined,
  candidate: EndpointState<Value>,
  compare: RangeComparator<Value>,
): EndpointState<Value> {
  if (current === undefined) {
    return candidate;
  }
  const order = compare(candidate.endpoint.value, current.endpoint.value);
  if (order < 0) {
    return candidate;
  }
  if (order > 0) {
    return current;
  }
  if (current.endpoint.inclusive && !candidate.endpoint.inclusive) {
    return candidate;
  }
  if (!current.endpoint.inclusive && candidate.endpoint.inclusive) {
    return current;
  }
  return mergeEndpointCauses(current, candidate);
}

function mergeEndpointCauses<Value>(
  current: EndpointState<Value>,
  candidate: EndpointState<Value>,
): EndpointState<Value> {
  return {
    endpoint: current.endpoint,
    assertionIds: new Set([...current.assertionIds, ...candidate.assertionIds]),
    constraintIds: new Set([
      ...current.constraintIds,
      ...candidate.constraintIds,
    ]),
    derivedMomentIds: new Set([
      ...current.derivedMomentIds,
      ...candidate.derivedMomentIds,
    ]),
  };
}

function endpointStateEquals<Value>(
  left: EndpointState<Value> | undefined,
  right: EndpointState<Value>,
  compare: RangeComparator<Value>,
): boolean {
  return (
    left !== undefined &&
    compare(left.endpoint.value, right.endpoint.value) === 0 &&
    left.endpoint.inclusive === right.endpoint.inclusive &&
    setsEqual(left.assertionIds, right.assertionIds) &&
    setsEqual(left.constraintIds, right.constraintIds) &&
    setsEqual(left.derivedMomentIds, right.derivedMomentIds)
  );
}

function setsEqual<T>(left: ReadonlySet<T>, right: ReadonlySet<T>): boolean {
  return left.size === right.size && [...left].every((value) => right.has(value));
}

function collectReferences<Value>(
  moments: ReadonlyMap<EntityId, MomentEntity<Value>>,
  constraints: readonly MomentConstraint[],
): Map<EntityId, EntityReference<"moment">> {
  const references = new Map<EntityId, EntityReference<"moment">>();
  for (const moment of moments.values()) {
    references.set(moment.id, { id: moment.id, kind: "moment" });
  }
  for (const constraint of constraints) {
    references.set(constraint.subject.id, constraint.subject);
    references.set(constraint.reference.id, constraint.reference);
  }
  return new Map(
    [...references.values()]
      .sort(compareReferences)
      .map((reference) => [reference.id, reference]),
  );
}

function requiredState<Value>(
  states: ReadonlyMap<EntityId, RangeState<Value>>,
  id: EntityId,
): RangeState<Value> {
  const state = states.get(id);
  if (state === undefined) {
    throw new Error(`Missing range state for ${id}.`);
  }
  return state;
}

function sortedUnion(
  left: ReadonlySet<EntityId> | undefined,
  right: ReadonlySet<EntityId> | undefined,
): EntityId[] {
  return [...new Set([...(left ?? []), ...(right ?? [])])].sort(compareIds);
}

function compareEdges(left: MomentOrderEdge, right: MomentOrderEdge): number {
  return (
    compareIds(left.from, right.from) ||
    compareIds(left.to, right.to) ||
    Number(left.strict) - Number(right.strict) ||
    compareIds(left.constraintId, right.constraintId)
  );
}

function compareReferences(
  left: EntityReference<"moment">,
  right: EntityReference<"moment">,
): number {
  return compareIds(left.id, right.id);
}

function compareIds(left: EntityId, right: EntityId): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
