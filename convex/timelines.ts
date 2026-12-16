import { getAuthUserId } from "@convex-dev/auth/server";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";

const MAX_TIMELINE_NAME_LENGTH = 100;

function normalizeTimelineName(name: string) {
  const normalized = name.trim();
  if (normalized.length === 0) {
    throw new Error("Timeline name cannot be empty.");
  }
  if (normalized.length > MAX_TIMELINE_NAME_LENGTH) {
    throw new Error(
      `Timeline name must be at most ${MAX_TIMELINE_NAME_LENGTH} characters.`,
    );
  }
  return normalized;
}

async function getOwnerId(ctx: MutationCtx | QueryCtx) {
  const ownerId = await getAuthUserId(ctx);
  if (ownerId === null) {
    throw new Error("Unauthenticated.");
  }
  return ownerId;
}

async function getOwnedProject(
  ctx: MutationCtx | QueryCtx,
  projectId: Id<"projects">,
  ownerId: Id<"users">,
) {
  const project = await ctx.db.get(projectId);
  if (project === null || project.ownerId !== ownerId) {
    throw new Error("Project not found.");
  }
  return project;
}

async function getOwnedTimeline(
  ctx: MutationCtx,
  timelineId: Id<"timelines">,
  ownerId: Id<"users">,
) {
  const timeline = await ctx.db.get(timelineId);
  if (timeline === null || timeline.ownerId !== ownerId) {
    throw new Error("Timeline not found.");
  }
  await getOwnedProject(ctx, timeline.projectId, ownerId);
  return timeline;
}

export const list = query({
  args: {
    projectId: v.id("projects"),
    paginationOpts: paginationOptsValidator,
  },
  returns: paginationResultValidator(
    v.object({
      _id: v.id("timelines"),
      _creationTime: v.number(),
      ownerId: v.id("users"),
      projectId: v.id("projects"),
      name: v.string(),
      createdAt: v.number(),
      updatedAt: v.number(),
    }),
  ),
  handler: async (ctx, { projectId, paginationOpts }) => {
    const ownerId = await getOwnerId(ctx);
    await getOwnedProject(ctx, projectId, ownerId);

    return await ctx.db
      .query("timelines")
      .withIndex("by_owner_project_updated_at", (q) =>
        q.eq("ownerId", ownerId).eq("projectId", projectId),
      )
      .order("desc")
      .paginate(paginationOpts);
  },
});

export const create = mutation({
  args: { projectId: v.id("projects"), name: v.string() },
  returns: v.id("timelines"),
  handler: async (ctx, { projectId, name }) => {
    const ownerId = await getOwnerId(ctx);
    await getOwnedProject(ctx, projectId, ownerId);

    const now = Date.now();
    return await ctx.db.insert("timelines", {
      ownerId,
      projectId,
      name: normalizeTimelineName(name),
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const rename = mutation({
  args: { timelineId: v.id("timelines"), name: v.string() },
  returns: v.null(),
  handler: async (ctx, { timelineId, name }) => {
    const ownerId = await getOwnerId(ctx);
    await getOwnedTimeline(ctx, timelineId, ownerId);
    await ctx.db.patch(timelineId, {
      name: normalizeTimelineName(name),
      updatedAt: Date.now(),
    });
    return null;
  },
});

export const remove = mutation({
  args: { timelineId: v.id("timelines") },
  returns: v.null(),
  handler: async (ctx, { timelineId }) => {
    const ownerId = await getOwnerId(ctx);
    await getOwnedTimeline(ctx, timelineId, ownerId);
    while (true) {
      const constraints = await ctx.db
        .query("durationConstraints")
        .withIndex("by_timeline", (q) => q.eq("timelineId", timelineId))
        .take(100);
      if (constraints.length === 0) {
        break;
      }
      for (const constraint of constraints) {
        await ctx.db.delete(constraint._id);
      }
    }
    while (true) {
      const durations = await ctx.db
        .query("durations")
        .withIndex("by_timeline", (q) => q.eq("timelineId", timelineId))
        .take(100);
      if (durations.length === 0) {
        break;
      }
      for (const duration of durations) {
        await ctx.db.delete(duration._id);
      }
    }
    while (true) {
      const constraints = await ctx.db
        .query("momentConstraints")
        .withIndex("by_timeline", (q) => q.eq("timelineId", timelineId))
        .take(100);
      if (constraints.length === 0) {
        break;
      }
      for (const constraint of constraints) {
        await ctx.db.delete(constraint._id);
      }
    }
    while (true) {
      const references = await ctx.db
        .query("momentReferences")
        .withIndex("by_timeline", (q) => q.eq("timelineId", timelineId))
        .take(100);
      if (references.length === 0) break;
      for (const reference of references) await ctx.db.delete(reference._id);
    }
    while (true) {
      const moments = await ctx.db
        .query("moments")
        .withIndex("by_timeline", (q) => q.eq("timelineId", timelineId))
        .take(100);
      if (moments.length === 0) {
        break;
      }
      for (const moment of moments) {
        await ctx.db.delete(moment._id);
      }
    }
    await ctx.db.delete(timelineId);
    return null;
  },
});
