import { getAuthUserId } from "@convex-dev/auth/server";
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";

const MAX_PROJECT_NAME_LENGTH = 100;

function normalizeProjectName(name: string) {
  const normalized = name.trim();
  if (normalized.length === 0) {
    throw new Error("Project name cannot be empty.");
  }
  if (normalized.length > MAX_PROJECT_NAME_LENGTH) {
    throw new Error(
      `Project name must be at most ${MAX_PROJECT_NAME_LENGTH} characters.`,
    );
  }
  return normalized;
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

export const list = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    const ownerId = await getAuthUserId(ctx);
    if (ownerId === null) {
      throw new Error("Unauthenticated.");
    }

    return await ctx.db
      .query("projects")
      .withIndex("by_owner_updated_at", (q) => q.eq("ownerId", ownerId))
      .order("desc")
      .paginate(paginationOpts);
  },
});

export const create = mutation({
  args: { name: v.string() },
  returns: v.id("projects"),
  handler: async (ctx, { name }) => {
    const ownerId = await getAuthUserId(ctx);
    if (ownerId === null) {
      throw new Error("Unauthenticated.");
    }

    const now = Date.now();
    return await ctx.db.insert("projects", {
      ownerId,
      name: normalizeProjectName(name),
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const rename = mutation({
  args: { projectId: v.id("projects"), name: v.string() },
  returns: v.null(),
  handler: async (ctx, { projectId, name }) => {
    const ownerId = await getAuthUserId(ctx);
    if (ownerId === null) {
      throw new Error("Unauthenticated.");
    }

    await getOwnedProject(ctx, projectId, ownerId);
    await ctx.db.patch(projectId, {
      name: normalizeProjectName(name),
      updatedAt: Date.now(),
    });
    return null;
  },
});

export const remove = mutation({
  args: { projectId: v.id("projects") },
  returns: v.null(),
  handler: async (ctx, { projectId }) => {
    const ownerId = await getAuthUserId(ctx);
    if (ownerId === null) {
      throw new Error("Unauthenticated.");
    }

    await getOwnedProject(ctx, projectId, ownerId);
    while (true) {
      const constraints = await ctx.db
        .query("momentConstraints")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .take(100);
      if (constraints.length === 0) {
        break;
      }
      for (const constraint of constraints) {
        await ctx.db.delete(constraint._id);
      }
    }
    while (true) {
      const timelines = await ctx.db
        .query("timelines")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .take(100);
      if (timelines.length === 0) {
        break;
      }
      for (const timeline of timelines) {
        while (true) {
          const moments = await ctx.db
            .query("moments")
            .withIndex("by_timeline", (q) => q.eq("timelineId", timeline._id))
            .take(100);
          if (moments.length === 0) {
            break;
          }
          for (const moment of moments) {
            await ctx.db.delete(moment._id);
          }
        }
        await ctx.db.delete(timeline._id);
      }
    }
    await ctx.db.delete(projectId);
    return null;
  },
});
