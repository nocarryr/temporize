import type {
  EntityId,
  EntityReference,
  MomentConstraint,
  MomentEntity,
  MomentRelation,
} from "@temporize/core";
import { analyzeMomentSpecifications } from "./specifications.js";
import type { RangeComparator } from "./ranges.js";

export interface ExactMomentConstraintConflict<Value> {
  readonly reason: "exact-values-violate-relation";
  readonly constraintId: EntityId;
  readonly subject: EntityReference<"moment">;
  readonly relation: MomentRelation;
  readonly reference: EntityReference<"moment">;
  readonly subjectValue: Value;
  readonly referenceValue: Value;
}

export type ExactMomentConstraintAnalysis<Value> =
  | {
      readonly kind: "consistent";
      readonly checkedConstraintIds: readonly EntityId[];
    }
  | {
      readonly kind: "unresolved";
      readonly checkedConstraintIds: readonly EntityId[];
      readonly unresolvedConstraintIds: readonly EntityId[];
    }
  | {
      readonly kind: "contradiction";
      readonly conflicts: readonly ExactMomentConstraintConflict<Value>[];
      readonly checkedConstraintIds: readonly EntityId[];
      readonly unresolvedConstraintIds: readonly EntityId[];
    };

export function checkExactMomentConstraintValues<Value>(
  moments: ReadonlyMap<EntityId, MomentEntity<Value>>,
  constraints: Iterable<MomentConstraint>,
  compare: RangeComparator<Value>,
): ExactMomentConstraintAnalysis<Value> {
  const exactValues = new Map<EntityId, Value>();
  for (const [id, moment] of moments) {
    if (id !== moment.id) {
      throw new Error(`Moment map key does not match entity ID ${moment.id}.`);
    }

    const analysis = analyzeMomentSpecifications(moment.specifications, compare);
    const range = analysis.kind === "feasible"
      ? analysis.range
      : analysis.kind === "unresolved"
        ? analysis.knownRange
        : undefined;
    if (range === undefined) {
      continue;
    }

    const { lower, upper } = range;
    if (
      lower !== undefined &&
      upper !== undefined &&
      lower.inclusive &&
      upper.inclusive &&
      compare(lower.value, upper.value) === 0
    ) {
      exactValues.set(id, lower.value);
    }
  }

  return checkMomentConstraintValueMap(exactValues, constraints, compare);
}

export function checkMomentConstraintValueMap<Value>(
  values: ReadonlyMap<EntityId, Value>,
  constraints: Iterable<MomentConstraint>,
  compare: RangeComparator<Value>,
): ExactMomentConstraintAnalysis<Value> {
  const checkedConstraintIds = new Set<EntityId>();
  const unresolvedConstraintIds = new Set<EntityId>();
  const conflicts: ExactMomentConstraintConflict<Value>[] = [];

  for (const constraint of constraints) {
    if (!values.has(constraint.subject.id) || !values.has(constraint.reference.id)) {
      unresolvedConstraintIds.add(constraint.id);
      continue;
    }
    const subjectValue = values.get(constraint.subject.id)!;
    const referenceValue = values.get(constraint.reference.id)!;

    checkedConstraintIds.add(constraint.id);
    if (
      relationIsSatisfied(
        constraint.relation,
        compare(subjectValue, referenceValue),
      )
    ) {
      continue;
    }

    conflicts.push({
      reason: "exact-values-violate-relation",
      constraintId: constraint.id,
      subject: constraint.subject,
      relation: constraint.relation,
      reference: constraint.reference,
      subjectValue,
      referenceValue,
    });
  }

  const checked = [...checkedConstraintIds].sort(compareIds);
  const unresolved = [...unresolvedConstraintIds].sort(compareIds);
  conflicts.sort((left, right) => compareIds(left.constraintId, right.constraintId));

  if (conflicts.length > 0) {
    return {
      kind: "contradiction",
      conflicts,
      checkedConstraintIds: checked,
      unresolvedConstraintIds: unresolved,
    };
  }
  if (unresolved.length > 0) {
    return {
      kind: "unresolved",
      checkedConstraintIds: checked,
      unresolvedConstraintIds: unresolved,
    };
  }

  return { kind: "consistent", checkedConstraintIds: checked };
}

function relationIsSatisfied(relation: MomentRelation, order: number): boolean {
  switch (relation) {
    case "before":
      return order < 0;
    case "after":
      return order > 0;
    case "at":
      return order === 0;
    case "atOrBefore":
      return order <= 0;
    case "atOrAfter":
      return order >= 0;
  }
}

function compareIds(left: EntityId, right: EntityId): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
