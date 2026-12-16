import { getAuthUserId } from "@convex-dev/auth/server";
import { createEntityId } from "@temporize/core";
import { parseIsoPlainDate } from "@temporize/engine";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";

const MAX_MOMENT_NAME_LENGTH = 100;
const momentValidator = v.object({
  _id: v.id("moments"),
  _creationTime: v.number(),
  ownerId: v.id("users"),
  projectId: v.id("projects"),
  timelineId: v.id("timelines"),
  entityId: v.string(),
  assertionId: v.string(),
  name: v.string(),
  date: v.string(),
  provenanceSource: v.optional(v.string()),
  createdAt: v.number(),
  updatedAt: v.number(),
});

async function getOwnerId(ctx: MutationCtx | QueryCtx) {
  const ownerId = await getAuthUserId(ctx);
  if (ownerId === null) {
    throw new Error("Unauthenticated.");
  }
  return ownerId;
}

async function getOwnedTimeline(
  ctx: MutationCtx | QueryCtx,
  projectId: Id<"projects">,
  timelineId: Id<"timelines">,
  ownerId: Id<"users">,
) {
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
  return timeline;
}

async function getOwnedMoment(
  ctx: MutationCtx,
  projectId: Id<"projects">,
  timelineId: Id<"timelines">,
  momentId: Id<"moments">,
  ownerId: Id<"users">,
) {
  await getOwnedTimeline(ctx, projectId, timelineId, ownerId);
  const moment = await ctx.db.get(momentId);
  if (
    moment === null ||
    moment.ownerId !== ownerId ||
    moment.projectId !== projectId ||
    moment.timelineId !== timelineId
  ) {
    throw new Error("Moment not found.");
  }
  return moment;
}

function normalizeName(name: string) {
  const normalized = name.trim();
  if (normalized.length === 0) {
    throw new Error("Moment name cannot be empty.");
  }
  if (normalized.length > MAX_MOMENT_NAME_LENGTH) {
    throw new Error(
      `Moment name must be at most ${MAX_MOMENT_NAME_LENGTH} characters.`,
    );
  }
  return normalized;
}

function normalizeDate(date: string) {
  try {
    return parseIsoPlainDate(date).toString();
  } catch (cause) {
    if (cause instanceof RangeError) {
      throw new Error(`Invalid moment date: ${cause.message}`);
    }
    throw cause;
  }
}

export const list = query({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    paginationOpts: paginationOptsValidator,
  },
  returns: paginationResultValidator(momentValidator),
  handler: async (ctx, { projectId, timelineId, paginationOpts }) => {
    const ownerId = await getOwnerId(ctx);
    await getOwnedTimeline(ctx, projectId, timelineId, ownerId);

    return await ctx.db
      .query("moments")
      .withIndex("by_owner_project_timeline_date", (q) =>
        q
          .eq("ownerId", ownerId)
          .eq("projectId", projectId)
          .eq("timelineId", timelineId),
      )
      .order("asc")
      .paginate(paginationOpts);
  },
});

export const create = mutation({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    name: v.string(),
    date: v.string(),
  },
  returns: v.id("moments"),
  handler: async (ctx, { projectId, timelineId, name, date }) => {
    const ownerId = await getOwnerId(ctx);
    await getOwnedTimeline(ctx, projectId, timelineId, ownerId);

    const now = Date.now();
    return await ctx.db.insert("moments", {
      ownerId,
      projectId,
      timelineId,
      entityId: createEntityId(),
      assertionId: createEntityId(),
      name: normalizeName(name),
      date: normalizeDate(date),
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const update = mutation({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    momentId: v.id("moments"),
    name: v.string(),
    date: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, { projectId, timelineId, momentId, name, date }) => {
    const ownerId = await getOwnerId(ctx);
    await getOwnedMoment(ctx, projectId, timelineId, momentId, ownerId);
    await ctx.db.patch(momentId, {
      name: normalizeName(name),
      date: normalizeDate(date),
      updatedAt: Date.now(),
    });
    return null;
  },
});

export const remove = mutation({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    momentId: v.id("moments"),
  },
  returns: v.null(),
  handler: async (ctx, { projectId, timelineId, momentId }) => {
    const ownerId = await getOwnerId(ctx);
    const moment = await getOwnedMoment(
      ctx,
      projectId,
      timelineId,
      momentId,
      ownerId,
    );
    const [subjectConstraint, referenceConstraint, startConstraint, endConstraint] = await Promise.all([
      ctx.db
        .query("momentConstraints")
        .withIndex("by_timeline_subject_entity", (q) =>
          q
            .eq("timelineId", timelineId)
            .eq("subjectEntityId", moment.entityId),
        )
        .first(),
      ctx.db
        .query("momentConstraints")
        .withIndex("by_timeline_reference_entity", (q) =>
          q
            .eq("timelineId", timelineId)
            .eq("referenceEntityId", moment.entityId),
        )
        .first(),
      ctx.db
        .query("durationConstraints")
        .withIndex("by_timeline_start_entity", (q) =>
          q.eq("timelineId", timelineId).eq("startEntityId", moment.entityId),
        )
        .first(),
      ctx.db
        .query("durationConstraints")
        .withIndex("by_timeline_end_entity", (q) =>
          q.eq("timelineId", timelineId).eq("endEntityId", moment.entityId),
        )
        .first(),
    ]);
    if (subjectConstraint !== null || referenceConstraint !== null) {
      throw new Error(
        "Cannot remove Moment because it is referenced by a Moment constraint. Remove the constraint first.",
      );
    }
    if (startConstraint !== null || endConstraint !== null) {
      throw new Error(
        "Cannot remove Moment because it is referenced by a Duration constraint. Remove the constraint first.",
      );
    }
    await ctx.db.delete(momentId);
    return null;
  },
});
