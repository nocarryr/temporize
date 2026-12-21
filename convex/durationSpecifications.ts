import { v } from "convex/values";

export const durationComponent = v.object({
  unit: v.union(
    v.literal("years"),
    v.literal("months"),
    v.literal("weeks"),
    v.literal("days"),
  ),
  value: v.number(),
});

export const durationExpression = v.object({ components: v.array(durationComponent) });

const durationBound = v.object({
  expression: v.object({ components: v.array(durationComponent) }),
  inclusive: v.boolean(),
});

export const durationBounds = v.union(
  v.object({ minimum: durationBound, maximum: v.optional(durationBound) }),
  v.object({ minimum: v.optional(durationBound), maximum: durationBound }),
);

export const momentDuration = v.union(
  v.object({ kind: v.literal("exact"), expression: durationExpression, provenance: v.object({ kind: v.literal("authored"), source: v.optional(v.string()) }) }),
  v.object({ kind: v.literal("bounded"), bounds: durationBounds, provenance: v.object({ kind: v.literal("authored"), source: v.optional(v.string()) }) }),
  v.object({ kind: v.literal("unresolved"), provenance: v.object({ kind: v.literal("authored"), source: v.optional(v.string()) }) }),
);
