import { getAuthUserId } from "@convex-dev/auth/server";
import {
  createEntityId,
  parseEntityId,
  type CalendarDurationComponent,
} from "@temporize/core";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { v, type Infer } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { durationBounds, durationComponent } from "./durationSpecifications";

const componentValidator = durationComponent;
const provenanceValidator = v.object({
  kind: v.literal("authored"),
  source: v.optional(v.string()),
});
const durationValidator = v.object({
  _id: v.id("durations"),
  _creationTime: v.number(),
  ownerId: v.id("users"),
  projectId: v.id("projects"),
  timelineId: v.id("timelines"),
  entityId: v.string(),
  name: v.string(),
  components: v.optional(v.array(componentValidator)),
  bounds: v.optional(durationBounds),
  unresolved: v.optional(v.literal(true)),
  provenance: provenanceValidator,
  createdAt: v.number(),
  updatedAt: v.number(),
});
const constraintValidator = v.object({
  _id: v.id("durationConstraints"),
  _creationTime: v.number(),
  ownerId: v.id("users"),
  projectId: v.id("projects"),
  timelineId: v.id("timelines"),
  constraintId: v.string(),
  startEntityId: v.string(),
  endEntityId: v.string(),
  durationEntityId: v.string(),
  provenance: provenanceValidator,
  createdAt: v.number(),
  updatedAt: v.number(),
});

async function getOwnerAndTimeline(
  ctx: QueryCtx | MutationCtx,
  projectId: Id<"projects">,
  timelineId: Id<"timelines">,
) {
  const ownerId = await getAuthUserId(ctx);
  if (ownerId === null) {
    throw new Error("Unauthenticated.");
  }
  const project = await ctx.db.get(projectId);
  if (project === null || project.ownerId !== ownerId) {
    throw new Error("Project not found.");
  }
  const timeline = await ctx.db.get(timelineId);
  if (
    timeline === null ||
    timeline.ownerId !== ownerId ||
    timeline.projectId !== projectId
  ) {
    throw new Error("Timeline not found.");
  }
  return ownerId;
}

function validateDurationName(name: string) {
  const normalized = name.trim();
  if (normalized.length === 0 || normalized.length > 100) {
    throw new Error("Duration name must be between 1 and 100 characters.");
  }
  return normalized;
}

function validateComponents(components: readonly CalendarDurationComponent[]) {
  if (components.length === 0) {
    throw new Error("Duration must contain at least one component.");
  }
  if (components.some(({ value }) => !Number.isSafeInteger(value))) {
    throw new Error("Duration components must be safe integers.");
  }
}

function validateBounds(bounds: Infer<typeof durationBounds>) {
  for (const bound of [bounds.minimum, bounds.maximum]) {
    if (bound !== undefined) validateComponents(bound.expression.components);
  }
}

function validateStoredDuration(duration: Doc<"durations">) {
  if (Number(duration.components !== undefined) + Number(duration.bounds !== undefined) +
      Number(duration.unresolved === true) !== 1) {
    throw new Error("Duration must have exactly one specification.");
  }
}

async function getOwnedDuration(
  ctx: QueryCtx | MutationCtx,
  projectId: Id<"projects">,
  timelineId: Id<"timelines">,
  durationId: Id<"durations">,
  ownerId: Id<"users">,
) {
  const duration = await ctx.db.get(durationId);
  if (
    duration === null ||
    duration.ownerId !== ownerId ||
    duration.projectId !== projectId ||
    duration.timelineId !== timelineId
  ) {
    throw new Error("Duration not found.");
  }
  return duration;
}

export const list = query({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    paginationOpts: paginationOptsValidator,
  },
  returns: paginationResultValidator(durationValidator),
  handler: async (ctx, { projectId, timelineId, paginationOpts }) => {
    const ownerId = await getOwnerAndTimeline(ctx, projectId, timelineId);
    const page = await ctx.db
      .query("durations")
      .withIndex("by_timeline", (q) => q.eq("timelineId", timelineId))
      .paginate(paginationOpts);
    if (page.page.some((item) => item.ownerId !== ownerId || item.projectId !== projectId)) {
      throw new Error("Duration has invalid ownership.");
    }
    return page;
  },
});

export const listConstraints = query({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    paginationOpts: paginationOptsValidator,
  },
  returns: paginationResultValidator(constraintValidator),
  handler: async (ctx, { projectId, timelineId, paginationOpts }) => {
    const ownerId = await getOwnerAndTimeline(ctx, projectId, timelineId);
    const page = await ctx.db
      .query("durationConstraints")
      .withIndex("by_timeline", (q) => q.eq("timelineId", timelineId))
      .paginate(paginationOpts);
    if (page.page.some((item) => item.ownerId !== ownerId || item.projectId !== projectId)) {
      throw new Error("Duration constraint has invalid ownership.");
    }
    return page;
  },
});

export const create = mutation({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    name: v.string(),
    components: v.array(componentValidator),
  },
  returns: v.id("durations"),
  handler: async (ctx, { projectId, timelineId, name, components }) => {
    const ownerId = await getOwnerAndTimeline(ctx, projectId, timelineId);
    validateComponents(components);
    const now = Date.now();
    return await ctx.db.insert("durations", {
      ownerId,
      projectId,
      timelineId,
      entityId: createEntityId(),
      name: validateDurationName(name),
      components,
      provenance: { kind: "authored" },
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const rename = mutation({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    durationId: v.id("durations"),
    name: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, { projectId, timelineId, durationId, name }) => {
    const ownerId = await getOwnerAndTimeline(ctx, projectId, timelineId);
    const duration = await getOwnedDuration(ctx, projectId, timelineId, durationId, ownerId);
    validateStoredDuration(duration);
    await ctx.db.patch(durationId, {
      name: validateDurationName(name),
      updatedAt: Date.now(),
    });
    return null;
  },
});

export const update = mutation({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    durationId: v.id("durations"),
    name: v.string(),
    components: v.array(componentValidator),
  },
  returns: v.null(),
  handler: async (ctx, { projectId, timelineId, durationId, name, components }) => {
    const ownerId = await getOwnerAndTimeline(ctx, projectId, timelineId);
    const duration = await getOwnedDuration(ctx, projectId, timelineId, durationId, ownerId);
    validateStoredDuration(duration);
    if (duration.bounds !== undefined) throw new Error("Use the bounded Duration editor.");
    if (duration.components === undefined) throw new Error("Duration is not exact.");
    validateComponents(components);
    await ctx.db.patch(durationId, {
      name: validateDurationName(name),
      components,
      updatedAt: Date.now(),
    });
    return null;
  },
});

export const createBounded = mutation({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    name: v.string(),
    bounds: durationBounds,
  },
  returns: v.id("durations"),
  handler: async (ctx, { projectId, timelineId, name, bounds }) => {
    const ownerId = await getOwnerAndTimeline(ctx, projectId, timelineId);
    validateBounds(bounds);
    const now = Date.now();
    return await ctx.db.insert("durations", {
      ownerId, projectId, timelineId, entityId: createEntityId(),
      name: validateDurationName(name), bounds,
      provenance: { kind: "authored" }, createdAt: now, updatedAt: now,
    });
  },
});

export const createUnresolved = mutation({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    name: v.string(),
  },
  returns: v.id("durations"),
  handler: async (ctx, { projectId, timelineId, name }) => {
    const ownerId = await getOwnerAndTimeline(ctx, projectId, timelineId);
    const now = Date.now();
    return await ctx.db.insert("durations", {
      ownerId, projectId, timelineId, entityId: createEntityId(),
      name: validateDurationName(name), unresolved: true,
      provenance: { kind: "authored" }, createdAt: now, updatedAt: now,
    });
  },
});

export const updateUnresolved = mutation({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    durationId: v.id("durations"),
    name: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, { projectId, timelineId, durationId, name }) => {
    const ownerId = await getOwnerAndTimeline(ctx, projectId, timelineId);
    const duration = await getOwnedDuration(ctx, projectId, timelineId, durationId, ownerId);
    validateStoredDuration(duration);
    if (duration.unresolved !== true) throw new Error("Duration is not unresolved.");
    await ctx.db.patch(durationId, { name: validateDurationName(name), updatedAt: Date.now() });
    return null;
  },
});

export const updateBounded = mutation({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    durationId: v.id("durations"),
    name: v.string(),
    bounds: v.optional(durationBounds),
  },
  returns: v.null(),
  handler: async (ctx, { projectId, timelineId, durationId, name, bounds }) => {
    const ownerId = await getOwnerAndTimeline(ctx, projectId, timelineId);
    const duration = await getOwnedDuration(ctx, projectId, timelineId, durationId, ownerId);
    validateStoredDuration(duration);
    if (duration.bounds === undefined) throw new Error("Duration is not bounded.");
    if (bounds !== undefined) validateBounds(bounds);
    await ctx.db.patch(durationId, {
      name: validateDurationName(name),
      ...(bounds === undefined ? {} : { bounds }),
      updatedAt: Date.now(),
    });
    return null;
  },
});

export const convert = mutation({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    durationId: v.id("durations"),
    specification: v.union(
      v.object({ kind: v.literal("exact"), components: v.array(componentValidator) }),
      v.object({ kind: v.literal("bounded"), bounds: durationBounds }),
      v.object({ kind: v.literal("unresolved") }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, { projectId, timelineId, durationId, specification }) => {
    const ownerId = await getOwnerAndTimeline(ctx, projectId, timelineId);
    const duration = await getOwnedDuration(ctx, projectId, timelineId, durationId, ownerId);
    validateStoredDuration(duration);
    if (specification.kind === "exact") {
      if (duration.components !== undefined) throw new Error("Duration is already exact.");
      validateComponents(specification.components);
      await ctx.db.patch(durationId, {
        components: specification.components, bounds: undefined, unresolved: undefined, updatedAt: Date.now(),
      });
    } else if (specification.kind === "bounded") {
      if (duration.bounds !== undefined) throw new Error("Duration is already bounded.");
      validateBounds(specification.bounds);
      await ctx.db.patch(durationId, {
        components: undefined, bounds: specification.bounds, unresolved: undefined, updatedAt: Date.now(),
      });
    } else {
      if (duration.unresolved === true) throw new Error("Duration is already unresolved.");
      await ctx.db.patch(durationId, {
        components: undefined, bounds: undefined, unresolved: true, updatedAt: Date.now(),
      });
    }
    return null;
  },
});

export const remove = mutation({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    durationId: v.id("durations"),
  },
  returns: v.null(),
  handler: async (ctx, { projectId, timelineId, durationId }) => {
    const ownerId = await getOwnerAndTimeline(ctx, projectId, timelineId);
    const duration = await getOwnedDuration(ctx, projectId, timelineId, durationId, ownerId);
    const reference = await ctx.db
      .query("durationConstraints")
      .withIndex("by_timeline_duration_entity", (q) =>
        q.eq("timelineId", timelineId).eq("durationEntityId", duration.entityId),
      )
      .first();
    if (reference !== null) {
      throw new Error("Cannot remove a Duration referenced by a constraint.");
    }
    await ctx.db.delete(durationId);
    return null;
  },
});

async function validateConstraintReferences(
  ctx: MutationCtx,
  projectId: Id<"projects">,
  timelineId: Id<"timelines">,
  ownerId: Id<"users">,
  startEntityId: string,
  endEntityId: string,
  durationEntityId: string,
) {
  for (const [role, entityId] of [
    ["Start", startEntityId],
    ["End", endEntityId],
  ] as const) {
    const moment = await ctx.db
      .query("moments")
      .withIndex("by_timeline_entity_id", (q) =>
        q.eq("timelineId", timelineId).eq("entityId", parseEntityId(entityId)),
      )
      .unique();
    if (
      moment === null ||
      moment.ownerId !== ownerId ||
      moment.projectId !== projectId
    ) {
      throw new Error(`${role} Moment not found.`);
    }
  }
  const duration = await ctx.db
    .query("durations")
    .withIndex("by_timeline_entity_id", (q) =>
      q.eq("timelineId", timelineId).eq("entityId", parseEntityId(durationEntityId)),
    )
    .unique();
  if (
    duration === null ||
    duration.ownerId !== ownerId ||
    duration.projectId !== projectId
  ) {
    throw new Error("Duration not found.");
  }
}

export const createConstraint = mutation({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    startEntityId: v.string(),
    endEntityId: v.string(),
    durationEntityId: v.string(),
  },
  returns: v.id("durationConstraints"),
  handler: async (ctx, args) => {
    const { projectId, timelineId, startEntityId, endEntityId, durationEntityId } = args;
    const ownerId = await getOwnerAndTimeline(ctx, projectId, timelineId);
    await validateConstraintReferences(
      ctx, projectId, timelineId, ownerId,
      startEntityId, endEntityId, durationEntityId,
    );
    const now = Date.now();
    return await ctx.db.insert("durationConstraints", {
      ...args,
      ownerId,
      constraintId: createEntityId(),
      provenance: { kind: "authored" },
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const updateConstraint = mutation({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    constraintId: v.string(),
    startEntityId: v.string(),
    endEntityId: v.string(),
    durationEntityId: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, {
    projectId,
    timelineId,
    constraintId,
    startEntityId,
    endEntityId,
    durationEntityId,
  }) => {
    const ownerId = await getOwnerAndTimeline(ctx, projectId, timelineId);
    const constraint = await ctx.db
      .query("durationConstraints")
      .withIndex("by_timeline_constraint_id", (q) =>
        q.eq("timelineId", timelineId).eq("constraintId", parseEntityId(constraintId)),
      )
      .unique();
    if (
      constraint === null ||
      constraint.ownerId !== ownerId ||
      constraint.projectId !== projectId
    ) {
      throw new Error("Duration constraint not found.");
    }
    await validateConstraintReferences(
      ctx, projectId, timelineId, ownerId,
      startEntityId, endEntityId, durationEntityId,
    );
    await ctx.db.patch(constraint._id, {
      startEntityId,
      endEntityId,
      durationEntityId,
      updatedAt: Date.now(),
    });
    return null;
  },
});

export const removeConstraint = mutation({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    constraintId: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, { projectId, timelineId, constraintId }) => {
    const ownerId = await getOwnerAndTimeline(ctx, projectId, timelineId);
    const constraint = await ctx.db
      .query("durationConstraints")
      .withIndex("by_timeline_constraint_id", (q) =>
        q.eq("timelineId", timelineId).eq("constraintId", parseEntityId(constraintId)),
      )
      .unique();
    if (
      constraint === null ||
      constraint.ownerId !== ownerId ||
      constraint.projectId !== projectId
    ) {
      throw new Error("Duration constraint not found.");
    }
    await ctx.db.delete(constraint._id);
    return null;
  },
});
