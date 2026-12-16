import { v } from "convex/values";
import {
  parseEntityId,
  type BoundEndpoint,
  type TemporalSpecification,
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
    const endpoint = (bound: typeof specification.range.minimum): BoundEndpoint<string, "moment"> | undefined =>
      bound === undefined ? undefined : bound.kind === "value" ? bound : {
        ...bound,
        reference: { kind: "moment", id: parseEntityId(bound.reference.id) },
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
