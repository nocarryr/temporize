import type {
  BoundEndpoint,
  EntityId,
  EntityReference,
  MomentEntity,
  MomentConstraint,
} from "@temporize/core";
import { findStronglyConnectedComponents } from "./graph.js";

export interface MomentConstraintConflict {
  readonly reason: "strict-cycle";
  readonly moments: readonly EntityReference<"moment">[];
  readonly constraintIds: readonly EntityId[];
}

export type MomentConstraintConsistency =
  | {
      readonly kind: "consistent";
    }
  | {
      readonly kind: "contradiction";
      readonly conflicts: readonly MomentConstraintConflict[];
    };

export interface MomentOrderEdge {
  readonly from: EntityId;
  readonly to: EntityId;
  readonly strict: boolean;
  readonly constraintId: EntityId;
}

/**
 * An order-only consequence of an authored reference bound.
 *
 * @remarks
 * This is not a separately authored relationship. Both sides of an assertion
 * share its ID, so the source side is needed to distinguish them.
 */
export interface DerivedMomentReferenceConstraint {
  /** The order relationship, retaining the source assertion's provenance. */
  readonly constraint: MomentConstraint;
  /** The authored bound from which the order relationship was derived. */
  readonly source: {
    readonly moment: EntityReference<"moment">;
    /** The source assertion's ID, shared by both endpoints if both are references. */
    readonly assertionId: EntityId;
    /** The endpoint's role in the source assertion. */
    readonly side: "minimum" | "maximum";
    /** Retains the authored reference, inclusivity, and any threshold offset. */
    readonly endpoint: Extract<BoundEndpoint<unknown, "moment">, { kind: "reference" }>;
  };
}

export function checkMomentConstraints(
  constraints: Iterable<MomentConstraint>,
): MomentConstraintConsistency {
  const references = new Map<EntityId, EntityReference<"moment">>();
  const edges: MomentOrderEdge[] = [];

  for (const constraint of constraints) {
    references.set(constraint.subject.id, constraint.subject);
    references.set(constraint.reference.id, constraint.reference);
    edges.push(...normalizeMomentOrderConstraint(constraint));
  }

  edges.sort(compareEdges);
  const nodes = [...references.keys()].sort(compareIds);
  const adjacency = buildAdjacency(nodes, edges);
  const componentByNode = findStronglyConnectedComponents(
    nodes,
    (node) => adjacency.get(node)?.map((edge) => edge.to) ?? [],
  );
  const strictEdgesByComponent = new Map<number, MomentOrderEdge[]>();

  for (const edge of edges) {
    const component = componentByNode.get(edge.from);
    if (
      edge.strict &&
      component !== undefined &&
      component === componentByNode.get(edge.to)
    ) {
      const strictEdges = strictEdgesByComponent.get(component);
      if (strictEdges === undefined) {
        strictEdgesByComponent.set(component, [edge]);
      } else {
        strictEdges.push(edge);
      }
    }
  }

  const conflicts = [...strictEdgesByComponent.values()]
    .map((strictEdges) => {
      const strictEdge = [...strictEdges].sort(compareEdges)[0];
      if (strictEdge === undefined) {
        throw new Error("A strict-cycle component must contain an edge.");
      }

      const path = findPath(strictEdge.to, strictEdge.from, adjacency);
      if (path === undefined) {
        throw new Error("A strict edge in a cyclic component must have a path.");
      }

      const cycle = [strictEdge, ...path];
      const momentIds = [cycle[0]!.from, ...cycle.map((edge) => edge.to)];

      return {
        reason: "strict-cycle" as const,
        moments: momentIds.map((id) => {
          const reference = references.get(id);
          if (reference === undefined) {
            throw new Error(`Missing moment reference for ${id}.`);
          }
          return reference;
        }),
        constraintIds: [...new Set(cycle.map((edge) => edge.constraintId))],
      };
    })
    .sort(compareConflicts);

  return conflicts.length === 0
    ? { kind: "consistent" }
    : { kind: "contradiction", conflicts };
}

export function extractMomentReferenceConstraints<Value>(
  moment: MomentEntity<Value>,
): MomentConstraint[] {
  return deriveMomentReferenceConstraints(moment).map(({ constraint }) => constraint);
}

/**
 * Derives order-only relationships from a Moment's reference bounds.
 *
 * @remarks
 * Each result retains the source assertion and endpoint. Its order constraint
 * does not include the endpoint's offset; the offset remains in the source.
 *
 * @typeParam Value - The value type used by literal Moment specifications.
 * @param moment - The Moment whose authored reference bounds are inspected.
 * @returns One relationship for each reference-bound endpoint; literal
 * endpoints produce none.
 */
export function deriveMomentReferenceConstraints<Value>(
  moment: MomentEntity<Value>,
): DerivedMomentReferenceConstraint[] {
  const subject: EntityReference<"moment"> = {
    id: moment.id,
    kind: "moment",
  };
  const constraints: DerivedMomentReferenceConstraint[] = [];

  for (const specification of moment.specifications) {
    if (specification.kind !== "bounded") {
      continue;
    }

    const minimum = specification.range.minimum;
    if (minimum?.kind === "reference") {
      constraints.push({
        constraint: {
          id: specification.id,
          subject,
          relation: minimum.inclusive ? "atOrAfter" : "after",
          reference: minimum.reference,
          provenance: specification.provenance,
        },
        source: { moment: subject, assertionId: specification.id, side: "minimum", endpoint: minimum },
      });
    }

    const maximum = specification.range.maximum;
    if (maximum?.kind === "reference") {
      constraints.push({
        constraint: {
          id: specification.id,
          subject,
          relation: maximum.inclusive ? "atOrBefore" : "before",
          reference: maximum.reference,
          provenance: specification.provenance,
        },
        source: { moment: subject, assertionId: specification.id, side: "maximum", endpoint: maximum },
      });
    }
  }

  return constraints;
}

export function normalizeMomentOrderConstraint(
  constraint: MomentConstraint,
): MomentOrderEdge[] {
  switch (constraint.relation) {
    case "before":
      return [
        {
          from: constraint.subject.id,
          to: constraint.reference.id,
          strict: true,
          constraintId: constraint.id,
        },
      ];
    case "after":
      return [
        {
          from: constraint.reference.id,
          to: constraint.subject.id,
          strict: true,
          constraintId: constraint.id,
        },
      ];
    case "atOrBefore":
      return [
        {
          from: constraint.subject.id,
          to: constraint.reference.id,
          strict: false,
          constraintId: constraint.id,
        },
      ];
    case "atOrAfter":
      return [
        {
          from: constraint.reference.id,
          to: constraint.subject.id,
          strict: false,
          constraintId: constraint.id,
        },
      ];
    case "at":
      return [
        {
          from: constraint.subject.id,
          to: constraint.reference.id,
          strict: false,
          constraintId: constraint.id,
        },
        {
          from: constraint.reference.id,
          to: constraint.subject.id,
          strict: false,
          constraintId: constraint.id,
        },
      ];
  }
}

function buildAdjacency(
  nodes: readonly EntityId[],
  edges: readonly MomentOrderEdge[],
): Map<EntityId, readonly MomentOrderEdge[]> {
  const adjacency = new Map<EntityId, MomentOrderEdge[]>(
    nodes.map((node) => [node, []]),
  );

  for (const edge of edges) {
    adjacency.get(edge.from)?.push(edge);
  }

  for (const outgoing of adjacency.values()) {
    outgoing.sort(compareEdges);
  }

  return adjacency;
}

function findPath(
  from: EntityId,
  to: EntityId,
  adjacency: ReadonlyMap<EntityId, readonly MomentOrderEdge[]>,
): readonly MomentOrderEdge[] | undefined {
  if (from === to) {
    return [];
  }

  const queue = [from];
  const visited = new Set([from]);
  const predecessor = new Map<EntityId, MomentOrderEdge>();

  for (let position = 0; position < queue.length; position += 1) {
    const node = queue[position];
    if (node === undefined) {
      throw new Error("A breadth-first search queue entry must be present.");
    }

    for (const edge of adjacency.get(node) ?? []) {
      if (visited.has(edge.to)) {
        continue;
      }

      visited.add(edge.to);
      predecessor.set(edge.to, edge);
      if (edge.to === to) {
        const path: MomentOrderEdge[] = [];
        let cursor = to;
        while (cursor !== from) {
          const previous = predecessor.get(cursor);
          if (previous === undefined) {
            throw new Error("A completed path must have predecessor edges.");
          }
          path.unshift(previous);
          cursor = previous.from;
        }
        return path;
      }
      queue.push(edge.to);
    }
  }

  return undefined;
}

function compareEdges(left: MomentOrderEdge, right: MomentOrderEdge): number {
  return (
    compareIds(left.from, right.from) ||
    compareIds(left.to, right.to) ||
    Number(left.strict) - Number(right.strict) ||
    compareIds(left.constraintId, right.constraintId)
  );
}

function compareConflicts(
  left: MomentConstraintConflict,
  right: MomentConstraintConflict,
): number {
  const length = Math.min(left.moments.length, right.moments.length);
  for (let index = 0; index < length; index += 1) {
    const comparison = compareIds(
      left.moments[index]!.id,
      right.moments[index]!.id,
    );
    if (comparison !== 0) {
      return comparison;
    }
  }
  return left.moments.length - right.moments.length;
}

function compareIds(left: EntityId, right: EntityId): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
