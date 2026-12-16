import type {
  CalculationDependency,
  EntityId,
  EntityReference,
} from "@temporize/core";
import { findStronglyConnectedComponents } from "./graph.js";

export interface CalculationDependencyCycle {
  readonly entities: readonly EntityReference[];
  readonly dependencies: readonly CalculationDependency[];
}

export type CalculationDependencyAnalysis =
  | {
      readonly kind: "acyclic";
    }
  | {
      readonly kind: "cyclic";
      readonly cycles: readonly CalculationDependencyCycle[];
    };

export function analyzeCalculationDependencies(
  dependencies: readonly CalculationDependency[],
): CalculationDependencyAnalysis {
  const references = collectReferences(dependencies);
  const nodes = [...references.keys()].sort(compareIds);
  const normalizedDependencies = dependencies
    .map((dependency) => ({
      result: requiredReference(references, dependency.result.id),
      input: requiredReference(references, dependency.input.id),
    }))
    .sort(compareDependencies);
  const adjacency = new Map<EntityId, EntityId[]>(
    nodes.map((node) => [node, []]),
  );

  for (const dependency of normalizedDependencies) {
    adjacency.get(dependency.result.id)?.push(dependency.input.id);
  }
  for (const outgoing of adjacency.values()) {
    outgoing.sort(compareIds);
  }

  const componentByNode = findStronglyConnectedComponents(
    nodes,
    (node) => adjacency.get(node) ?? [],
  );
  const entitiesByComponent = new Map<number, EntityReference[]>();
  const selfDependencyIds = new Set(
    normalizedDependencies
      .filter((dependency) => dependency.result.id === dependency.input.id)
      .map((dependency) => dependency.result.id),
  );

  for (const node of nodes) {
    const component = componentByNode.get(node);
    if (component === undefined) {
      throw new Error(`Missing component for entity ${node}.`);
    }
    const entities = entitiesByComponent.get(component);
    if (entities === undefined) {
      entitiesByComponent.set(component, [requiredReference(references, node)]);
    } else {
      entities.push(requiredReference(references, node));
    }
  }

  const cycles = [...entitiesByComponent.values()]
    .filter(
      (entities) =>
        entities.length > 1 ||
        selfDependencyIds.has(entities[0]!.id),
    )
    .map((entities) => {
      const entityIds = new Set(entities.map((entity) => entity.id));
      return {
        entities,
        dependencies: normalizedDependencies.filter(
          (dependency) =>
            entityIds.has(dependency.result.id) &&
            entityIds.has(dependency.input.id),
        ),
      };
    })
    .sort(compareCycles);

  return cycles.length === 0
    ? { kind: "acyclic" }
    : { kind: "cyclic", cycles };
}

function collectReferences(
  dependencies: readonly CalculationDependency[],
): Map<EntityId, EntityReference> {
  const references = dependencies
    .flatMap((dependency) => [dependency.result, dependency.input])
    .sort(compareReferences);
  const byId = new Map<EntityId, EntityReference>();

  for (const reference of references) {
    const existing = byId.get(reference.id);
    if (existing !== undefined && existing.kind !== reference.kind) {
      throw new Error(`Conflicting entity kinds for ${reference.id}.`);
    }
    if (existing === undefined) {
      byId.set(reference.id, reference);
    }
  }

  return byId;
}

function requiredReference(
  references: ReadonlyMap<EntityId, EntityReference>,
  id: EntityId,
): EntityReference {
  const reference = references.get(id);
  if (reference === undefined) {
    throw new Error(`Missing reference for entity ${id}.`);
  }
  return reference;
}

function compareDependencies(
  left: CalculationDependency,
  right: CalculationDependency,
): number {
  return (
    compareReferences(left.result, right.result) ||
    compareReferences(left.input, right.input)
  );
}

function compareCycles(
  left: CalculationDependencyCycle,
  right: CalculationDependencyCycle,
): number {
  const length = Math.min(left.entities.length, right.entities.length);
  for (let index = 0; index < length; index += 1) {
    const comparison = compareReferences(
      left.entities[index]!,
      right.entities[index]!,
    );
    if (comparison !== 0) {
      return comparison;
    }
  }
  return left.entities.length - right.entities.length;
}

function compareReferences(
  left: EntityReference,
  right: EntityReference,
): number {
  return compareIds(left.id, right.id) || compareText(left.kind, right.kind);
}

function compareIds(left: EntityId, right: EntityId): number {
  return compareText(left, right);
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
