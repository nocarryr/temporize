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

const durationBound = v.object({
  expression: v.object({ components: v.array(durationComponent) }),
  inclusive: v.boolean(),
});

export const durationBounds = v.union(
  v.object({ minimum: durationBound, maximum: v.optional(durationBound) }),
  v.object({ minimum: v.optional(durationBound), maximum: durationBound }),
);
