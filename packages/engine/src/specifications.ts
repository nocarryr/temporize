import type {
  BoundEndpoint,
  EntityId,
  EntityReference,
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
    }
  | {
      readonly kind: "unresolved";
      readonly reason: "no-literal-specification" | "relative-reference";
      readonly knownRange?: LiteralRange<Value>;
      readonly references: readonly EntityReference<"moment">[];
      readonly relativeBounds: readonly RelativeMomentBound[];
    }
  | {
      readonly kind: "contradiction";
    };

export interface RelativeMomentBound {
  readonly direction: "minimum" | "maximum";
  readonly reference: EntityReference<"moment">;
  readonly inclusive: boolean;
}

export function analyzeMomentSpecifications<Value>(
  specifications: readonly TemporalSpecification<Value, "moment">[],
  compare: RangeComparator<Value>,
): MomentSpecificationAnalysis<Value> {
  const ranges: LiteralRange<Value>[] = [];
  const relativeBounds: RelativeMomentBound[] = [];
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
          relativeBounds,
        );
        const literalUpper = collectEndpoint(
          upper,
          "maximum",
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
    return intersection;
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
    };
  }

  return intersection;
}

function collectEndpoint<Value>(
  endpoint: BoundEndpoint<Value, "moment"> | undefined,
  direction: RelativeMomentBound["direction"],
  relativeBounds: RelativeMomentBound[],
): RangeEndpoint<Value> | undefined {
  if (endpoint === undefined) {
    return undefined;
  }

  if (endpoint.kind === "value") {
    return { value: endpoint.value, inclusive: endpoint.inclusive };
  }

  relativeBounds.push({
    direction,
    reference: endpoint.reference,
    inclusive: endpoint.inclusive,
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
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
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
  return reference || Number(left.inclusive) - Number(right.inclusive);
}
