import type {
  EntityId,
  EntityReference,
  MomentEntity,
  MomentConstraint,
} from "@temporize/core";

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

interface RelationEdge {
  readonly from: EntityId;
  readonly to: EntityId;
  readonly strict: boolean;
  readonly constraintId: EntityId;
}

export function checkMomentConstraints(
  constraints: Iterable<MomentConstraint>,
): MomentConstraintConsistency {
  const references = new Map<EntityId, EntityReference<"moment">>();
  const edges: RelationEdge[] = [];

  for (const constraint of constraints) {
    references.set(constraint.subject.id, constraint.subject);
    references.set(constraint.reference.id, constraint.reference);
    edges.push(...normalizeConstraint(constraint));
  }

  edges.sort(compareEdges);
  const nodes = [...references.keys()].sort(compareIds);
  const adjacency = buildAdjacency(nodes, edges);
  const componentByNode = findStronglyConnectedComponents(nodes, adjacency);
  const strictEdgesByComponent = new Map<number, RelationEdge[]>();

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
  const subject: EntityReference<"moment"> = {
    id: moment.id,
    kind: "moment",
  };
  const constraints: MomentConstraint[] = [];

  for (const specification of moment.specifications) {
    if (specification.kind !== "bounded") {
      continue;
    }

    const minimum = specification.range.minimum;
    if (minimum?.kind === "reference") {
      constraints.push({
        id: specification.id,
        subject,
        relation: minimum.inclusive ? "atOrAfter" : "after",
        reference: minimum.reference,
        provenance: specification.provenance,
      });
    }

    const maximum = specification.range.maximum;
    if (maximum?.kind === "reference") {
      constraints.push({
        id: specification.id,
        subject,
        relation: maximum.inclusive ? "atOrBefore" : "before",
        reference: maximum.reference,
        provenance: specification.provenance,
      });
    }
  }

  return constraints;
}

function normalizeConstraint(constraint: MomentConstraint): RelationEdge[] {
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
  edges: readonly RelationEdge[],
): Map<EntityId, readonly RelationEdge[]> {
  const adjacency = new Map<EntityId, RelationEdge[]>(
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

function findStronglyConnectedComponents(
  nodes: readonly EntityId[],
  adjacency: ReadonlyMap<EntityId, readonly RelationEdge[]>,
): Map<EntityId, number> {
  let nextIndex = 0;
  let nextComponent = 0;
  const indexByNode = new Map<EntityId, number>();
  const lowLinkByNode = new Map<EntityId, number>();
  const stack: EntityId[] = [];
  const onStack = new Set<EntityId>();
  const componentByNode = new Map<EntityId, number>();

  const visit = (node: EntityId): void => {
    const index = nextIndex++;
    indexByNode.set(node, index);
    lowLinkByNode.set(node, index);
    stack.push(node);
    onStack.add(node);

    for (const edge of adjacency.get(node) ?? []) {
      const neighborIndex = indexByNode.get(edge.to);
      if (neighborIndex === undefined) {
        visit(edge.to);
        const neighborLowLink = lowLinkByNode.get(edge.to);
        if (neighborLowLink === undefined) {
          throw new Error(`Missing low link for moment ${edge.to}.`);
        }
        lowLinkByNode.set(
          node,
          Math.min(lowLinkByNode.get(node)!, neighborLowLink),
        );
      } else if (onStack.has(edge.to)) {
        lowLinkByNode.set(
          node,
          Math.min(lowLinkByNode.get(node)!, neighborIndex),
        );
      }
    }

    if (lowLinkByNode.get(node) === index) {
      while (true) {
        const member = stack.pop();
        if (member === undefined) {
          throw new Error("A strongly connected component must not be empty.");
        }
        onStack.delete(member);
        componentByNode.set(member, nextComponent);
        if (member === node) {
          break;
        }
      }
      nextComponent += 1;
    }
  };

  for (const node of nodes) {
    if (!indexByNode.has(node)) {
      visit(node);
    }
  }

  return componentByNode;
}

function findPath(
  from: EntityId,
  to: EntityId,
  adjacency: ReadonlyMap<EntityId, readonly RelationEdge[]>,
): readonly RelationEdge[] | undefined {
  if (from === to) {
    return [];
  }

  const queue = [from];
  const visited = new Set([from]);
  const predecessor = new Map<EntityId, RelationEdge>();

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
        const path: RelationEdge[] = [];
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

function compareEdges(left: RelationEdge, right: RelationEdge): number {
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
