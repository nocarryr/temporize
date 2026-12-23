import { v } from "convex/values";
import { momentDuration as momentDurationValidator } from "./durationSpecifications";
import type { TemporalSpecification } from "@temporize/core";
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

/** Clone readonly core data into Convex's mutable validator-inferred shape. */
export function momentSpecificationsForStorage(
  specifications: readonly TemporalSpecification<string, "moment">[],
): NonNullable<Doc<"moments">["specifications"]> {
  return JSON.parse(JSON.stringify(specifications)) as NonNullable<Doc<"moments">["specifications"]>;
}
