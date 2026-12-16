import type {
  EntityId,
  EntityReference,
  MomentConstraint,
  MomentEntity,
} from "@temporize/core";
import { checkExactMomentConstraintValues } from "./exactRelations.js";
import type { ExactMomentConstraintAnalysis } from "./exactRelations.js";
import {
  checkMomentConstraints,
  extractMomentReferenceConstraints,
} from "./relations.js";
import type { MomentConstraintConsistency } from "./relations.js";
import { analyzeMomentSpecifications } from "./specifications.js";
import type { MomentSpecificationAnalysis } from "./specifications.js";
import type { RangeComparator } from "./ranges.js";
import { propagateMomentRanges } from "./rangePropagation.js";
import type { MomentRangePropagation } from "./rangePropagation.js";

export type MomentModelStatus =
  | "consistent"
  | "unresolved"
  | "contradiction";

export interface MomentModelAnalysis<Value> {
  readonly status: MomentModelStatus;
  readonly specificationAnalyses: readonly {
    readonly moment: EntityReference<"moment">;
    readonly analysis: MomentSpecificationAnalysis<Value>;
  }[];
  readonly relationConsistency: MomentConstraintConsistency;
  readonly exactRelationAnalysis: ExactMomentConstraintAnalysis<Value>;
  readonly rangePropagation: MomentRangePropagation<Value>;
  readonly missingReferences: readonly EntityReference<"moment">[];
}

export function analyzeMomentModel<Value>(
  moments: ReadonlyMap<EntityId, MomentEntity<Value>>,
  constraints: Iterable<MomentConstraint>,
  compare: RangeComparator<Value>,
): MomentModelAnalysis<Value> {
  const allConstraints = [...constraints];
  for (const [id, moment] of moments) {
    if (id !== moment.id) {
      throw new Error(`Moment map key does not match entity ID ${moment.id}.`);
    }

    allConstraints.push(...extractMomentReferenceConstraints(moment));
  }

  const specificationAnalyses = [...moments.values()]
    .sort((left, right) => compareIds(left.id, right.id))
    .map((moment) => ({
      moment: { id: moment.id, kind: "moment" as const },
      analysis: analyzeMomentSpecifications(moment.specifications, compare),
    }));
  const relationConsistency = checkMomentConstraints(allConstraints);
  const exactRelationAnalysis = checkExactMomentConstraintValues(
    moments,
    allConstraints,
    compare,
  );
  const rangePropagation = propagateMomentRanges(
    moments,
    allConstraints,
    compare,
  );
  const missingReferences = findMissingReferences(moments, allConstraints);
  const hasSpecificationContradiction = specificationAnalyses.some(
    ({ analysis }) => analysis.kind === "contradiction",
  );
  const hasContradiction =
    hasSpecificationContradiction ||
    relationConsistency.kind === "contradiction" ||
    exactRelationAnalysis.kind === "contradiction" ||
    rangePropagation.kind === "contradiction";
  const hasUnresolved =
    missingReferences.length > 0 ||
    rangePropagation.kind === "unresolved" ||
    specificationAnalyses.some(
      ({ analysis }) => analysis.kind === "unresolved",
    ) ||
    exactRelationAnalysis.kind === "unresolved";

  return {
    status: hasContradiction
      ? "contradiction"
      : hasUnresolved
        ? "unresolved"
        : "consistent",
    specificationAnalyses,
    relationConsistency,
    exactRelationAnalysis,
    rangePropagation,
    missingReferences,
  };
}

function findMissingReferences<Value>(
  moments: ReadonlyMap<EntityId, MomentEntity<Value>>,
  constraints: readonly MomentConstraint[],
): EntityReference<"moment">[] {
  const missing = new Map<EntityId, EntityReference<"moment">>();
  for (const constraint of constraints) {
    if (!moments.has(constraint.subject.id)) {
      missing.set(constraint.subject.id, constraint.subject);
    }
    if (!moments.has(constraint.reference.id)) {
      missing.set(constraint.reference.id, constraint.reference);
    }
  }

  return [...missing.values()].sort((left, right) =>
    compareIds(left.id, right.id),
  );
}

function compareIds(left: EntityId, right: EntityId): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
