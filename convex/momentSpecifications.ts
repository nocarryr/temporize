import { v } from "convex/values";
import { momentDuration as momentDurationValidator } from "./durationSpecifications";
import {
  parseEntityId,
  type BoundEndpoint,
  type TemporalSpecification,
  type MomentDurationOffset,
} from "@temporize/core";
import type { Doc } from "./_generated/dataModel";

const authoredProvenance = v.object({
  kind: v.literal("authored"),
  source: v.optional(v.string()),
});

export const momentBoundEndpoint = v.union(
  v.object({
    kind: v.literal("value"),
    value: v.string(),
    inclusive: v.boolean(),
  }),
  v.object({
    kind: v.literal("reference"),
    reference: v.object({ kind: v.literal("moment"), id: v.string() }),
    inclusive: v.boolean(),
    offset: v.optional(momentDurationValidator),
  }),
);

export const momentSpecification = v.union(
  v.object({
    kind: v.literal("exact"),
    id: v.string(),
    value: v.string(),
    provenance: authoredProvenance,
  }),
  v.object({
    kind: v.literal("unresolved"),
    id: v.string(),
    provenance: authoredProvenance,
  }),
  v.object({
    kind: v.literal("bounded"),
    id: v.string(),
    range: v.union(
      v.object({ minimum: momentBoundEndpoint, maximum: v.optional(momentBoundEndpoint) }),
      v.object({ minimum: v.optional(momentBoundEndpoint), maximum: momentBoundEndpoint }),
    ),
    provenance: authoredProvenance,
  }),
);

export function authoredMomentSpecifications(
  moment: Doc<"moments">,
): TemporalSpecification<string, "moment">[] {
  if (moment.specifications === undefined) {
    if (moment.assertionId === undefined || moment.date === undefined) {
      throw new Error("Moment is missing its authored specification.");
    }
    return [{
      kind: "exact",
      id: parseEntityId(moment.assertionId),
      value: moment.date,
      provenance: {
        kind: "authored",
        ...(moment.provenanceSource === undefined ? {} : { source: moment.provenanceSource }),
      },
    }];
  }
  return moment.specifications.map((specification) => {
    const id = parseEntityId(specification.id);
    if (specification.kind !== "bounded") return { ...specification, id };
    const endpoint = (bound: typeof specification.range.minimum): BoundEndpoint<string, "moment"> | undefined => {
      if (bound === undefined) return undefined;
      if (bound.kind === "value") return { ...bound };
      const offset = bound.offset;
      const copiedOffset: MomentDurationOffset | undefined = offset === undefined
        ? undefined
        : JSON.parse(JSON.stringify(offset)) as MomentDurationOffset;
      return {
        ...bound,
        reference: { kind: "moment", id: parseEntityId(bound.reference.id) },
        ...(copiedOffset === undefined ? {} : { offset: copiedOffset }),
      };
    };
    const minimum = endpoint(specification.range.minimum);
    const maximum = endpoint(specification.range.maximum);
    if (minimum === undefined && maximum === undefined) {
      throw new Error("Bounded Moment specification has no endpoints.");
    }
    const range = minimum === undefined
      ? { maximum: maximum! }
      : { minimum, ...(maximum === undefined ? {} : { maximum }) };
    return { ...specification, id, range };
  });
}

/** Clone readonly core data into Convex's mutable validator-inferred shape. */
export function momentSpecificationsForStorage(
  specifications: readonly TemporalSpecification<string, "moment">[],
): NonNullable<Doc<"moments">["specifications"]> {
  return JSON.parse(JSON.stringify(specifications)) as NonNullable<Doc<"moments">["specifications"]>;
}
