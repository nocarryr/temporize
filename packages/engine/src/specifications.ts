import type {
  BoundEndpoint,
  EntityId,
  EntityReference,
  MomentDurationOffset,
  TemporalSpecification,
} from "@temporize/core";
import { intersectRanges } from "./ranges.js";
import type {
  LiteralRange,
  RangeComparator,
  RangeEndpoint,
} from "./ranges.js";

export type MomentSpecificationAnalysis<Value> =
  | {
      readonly kind: "feasible";
      readonly range: LiteralRange<Value>;
      readonly assertionIds: readonly EntityId[];
    }
  | {
      readonly kind: "unresolved";
      readonly reason: "no-literal-specification" | "relative-reference";
      readonly knownRange?: LiteralRange<Value>;
      readonly references: readonly EntityReference<"moment">[];
      readonly relativeBounds: readonly RelativeMomentBound[];
      readonly assertionIds: readonly EntityId[];
    }
  | {
      readonly kind: "contradiction";
      readonly assertionIds: readonly EntityId[];
    };

export interface RelativeMomentBound {
  readonly assertionId: EntityId;
  readonly direction: "minimum" | "maximum";
  readonly reference: EntityReference<"moment">;
  readonly inclusive: boolean;
  readonly offset?: MomentDurationOffset;
}

export function analyzeMomentSpecifications<Value>(
  specifications: readonly TemporalSpecification<Value, "moment">[],
  compare: RangeComparator<Value>,
): MomentSpecificationAnalysis<Value> {
  const ranges: LiteralRange<Value>[] = [];
  const relativeBounds: RelativeMomentBound[] = [];
  const assertionIds = [
    ...new Set(specifications.map((specification) => specification.id)),
  ].sort(compareIds);
  let hasLiteralConstraint = false;

  for (const specification of specifications) {
    switch (specification.kind) {
      case "exact":
        ranges.push({
          lower: literalEndpoint(specification.value, true),
          upper: literalEndpoint(specification.value, true),
        });
        hasLiteralConstraint = true;
        break;
      case "unresolved":
        break;
      case "bounded": {
        const lower = specification.range.minimum;
        const upper = specification.range.maximum;
        const literalLower = collectEndpoint(
          lower,
          "minimum",
          specification.id,
          relativeBounds,
        );
        const literalUpper = collectEndpoint(
          upper,
          "maximum",
          specification.id,
          relativeBounds,
        );

        ranges.push({
          ...(literalLower === undefined ? {} : { lower: literalLower }),
          ...(literalUpper === undefined ? {} : { upper: literalUpper }),
        });
        hasLiteralConstraint ||=
          literalLower !== undefined || literalUpper !== undefined;
        break;
      }
    }
  }

  const intersection = intersectRanges(ranges, compare);
  if (intersection.kind === "contradiction") {
    return { kind: "contradiction", assertionIds };
  }

  const references = new Map<EntityId, EntityReference<"moment">>();
  for (const bound of relativeBounds) {
    references.set(bound.reference.id, bound.reference);
  }
  relativeBounds.sort(compareRelativeBounds);

  if (!hasLiteralConstraint || relativeBounds.length > 0) {
    return {
      kind: "unresolved",
      reason:
        relativeBounds.length > 0
          ? "relative-reference"
          : "no-literal-specification",
      ...(hasLiteralConstraint ? { knownRange: intersection.range } : {}),
      references: [...references.values()].sort(compareReferences),
      relativeBounds,
      assertionIds,
    };
  }

  return { ...intersection, assertionIds };
}

function collectEndpoint<Value>(
  endpoint: BoundEndpoint<Value, "moment"> | undefined,
  direction: RelativeMomentBound["direction"],
  assertionId: EntityId,
  relativeBounds: RelativeMomentBound[],
): RangeEndpoint<Value> | undefined {
  if (endpoint === undefined) {
    return undefined;
  }

  if (endpoint.kind === "value") {
    return { value: endpoint.value, inclusive: endpoint.inclusive };
  }

  relativeBounds.push({
    assertionId,
    direction,
    reference: endpoint.reference,
    inclusive: endpoint.inclusive,
    ...(endpoint.offset === undefined ? {} : { offset: endpoint.offset }),
  });
  return undefined;
}

function literalEndpoint<Value>(
  value: Value,
  inclusive: boolean,
): RangeEndpoint<Value> {
  return { value, inclusive };
}

function compareReferences(
  left: EntityReference<"moment">,
  right: EntityReference<"moment">,
): number {
  return compareIds(left.id, right.id);
}

function compareRelativeBounds(
  left: RelativeMomentBound,
  right: RelativeMomentBound,
): number {
  const direction =
    left.direction === right.direction
      ? 0
      : left.direction === "minimum"
        ? -1
        : 1;
  if (direction !== 0) {
    return direction;
  }

  const reference = compareReferences(left.reference, right.reference);
  return (
    reference ||
    Number(left.inclusive) - Number(right.inclusive) ||
    compareIds(left.assertionId, right.assertionId)
  );
}

function compareIds(left: EntityId, right: EntityId): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
