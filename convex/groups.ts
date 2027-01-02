import { getAuthUserId } from "@convex-dev/auth/server";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./functions";

const MAX_GROUP_NAME_LENGTH = 100;

const groupValidator = v.object({
  _id: v.id("groups"),
  _creationTime: v.number(),
  ownerId: v.id("users"),
  projectId: v.id("projects"),
  name: v.string(),
  createdAt: v.number(),
  updatedAt: v.number(),
});

async function getOwnerId(ctx: QueryCtx | MutationCtx) {
  const ownerId = await getAuthUserId(ctx);
  if (ownerId === null) {
    throw new Error("Unauthenticated.");
  }
  return ownerId;
}

async function getOwnedProject(
  ctx: QueryCtx | MutationCtx,
  projectId: Id<"projects">,
  ownerId: Id<"users">,
) {
  const project = await ctx.db.get(projectId);
  if (project === null || project.ownerId !== ownerId) {
    throw new Error("Project not found.");
  }
  return project;
}

async function getOwnedGroup(
  ctx: MutationCtx,
  projectId: Id<"projects">,
  groupId: Id<"groups">,
  ownerId: Id<"users">,
) {
  await getOwnedProject(ctx, projectId, ownerId);
  const group = await ctx.db.get(groupId);
  if (
    group === null ||
    group.ownerId !== ownerId ||
    group.projectId !== projectId
  ) {
    throw new Error("Group not found.");
  }
  return group;
}

function normalizeName(name: string) {
  const normalized = name.trim();
  if (normalized.length === 0) {
    throw new Error("Group name cannot be empty.");
  }
  if (normalized.length > MAX_GROUP_NAME_LENGTH) {
    throw new Error(
      `Group name must be at most ${MAX_GROUP_NAME_LENGTH} characters.`,
    );
  }
  return normalized;
}

async function requireUniqueName(
  ctx: MutationCtx,
  projectId: Id<"projects">,
  name: string,
  excludedId?: Id<"groups">,
) {
  const existing = await ctx.db
    .query("groups")
    .withIndex("by_project_name", (q) =>
      q.eq("projectId", projectId).eq("name", name),
    )
    .first();
  if (existing !== null && existing._id !== excludedId) {
    throw new Error("A group with this name already exists in the project.");
  }
}

async function validateAssignment(
  ctx: MutationCtx,
  projectId: Id<"projects">,
  ownerId: Id<"users">,
  groupId: Id<"groups"> | null,
) {
  if (groupId !== null) {
    await getOwnedGroup(ctx, projectId, groupId, ownerId);
  }
}

export const list = query({
  args: {
    projectId: v.id("projects"),
    paginationOpts: paginationOptsValidator,
  },
  returns: paginationResultValidator(groupValidator),
  handler: async (ctx, { projectId, paginationOpts }) => {
    const ownerId = await getOwnerId(ctx);
    await getOwnedProject(ctx, projectId, ownerId);
    return await ctx.db
      .query("groups")
      .withIndex("by_owner_project_updated_at", (q) =>
        q.eq("ownerId", ownerId).eq("projectId", projectId),
      )
      .order("desc")
      .paginate(paginationOpts);
  },
});

export const create = mutation({
  args: {
    projectId: v.id("projects"),
    name: v.string(),
  },
  returns: v.id("groups"),
  handler: async (ctx, { projectId, name }) => {
    const ownerId = await getOwnerId(ctx);
    await getOwnedProject(ctx, projectId, ownerId);
    const normalizedName = normalizeName(name);
    await requireUniqueName(ctx, projectId, normalizedName);
    const now = Date.now();
    return await ctx.db.insert("groups", {
      ownerId,
      projectId,
      name: normalizedName,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const rename = mutation({
  args: {
    projectId: v.id("projects"),
    groupId: v.id("groups"),
    name: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, { projectId, groupId, name }) => {
    const ownerId = await getOwnerId(ctx);
    await getOwnedGroup(ctx, projectId, groupId, ownerId);
    const normalizedName = normalizeName(name);
    await requireUniqueName(ctx, projectId, normalizedName, groupId);
    await ctx.db.patch(groupId, {
      name: normalizedName,
      updatedAt: Date.now(),
    });
    return null;
  },
});

export const remove = mutation({
  args: {
    projectId: v.id("projects"),
    groupId: v.id("groups"),
  },
  returns: v.null(),
  handler: async (ctx, { projectId, groupId }) => {
    const ownerId = await getOwnerId(ctx);
    await getOwnedGroup(ctx, projectId, groupId, ownerId);
    await ctx.db.delete(groupId);
    return null;
  },
});

export const assignMoment = mutation({
  args: {
    projectId: v.id("projects"),
    momentId: v.id("moments"),
    groupId: v.union(v.id("groups"), v.null()),
  },
  returns: v.null(),
  handler: async (ctx, { projectId, momentId, groupId }) => {
    const ownerId = await getOwnerId(ctx);
    await getOwnedProject(ctx, projectId, ownerId);
    await validateAssignment(ctx, projectId, ownerId, groupId);
    const moment = await ctx.db.get(momentId);
    if (
      moment === null ||
      moment.ownerId !== ownerId ||
      moment.projectId !== projectId
    ) {
      throw new Error("Moment not found.");
    }
    await ctx.db.patch(momentId, {
      groupId: groupId ?? undefined,
      updatedAt: Date.now(),
    });
    return null;
  },
});

export const assignDuration = mutation({
  args: {
    projectId: v.id("projects"),
    durationId: v.id("durations"),
    groupId: v.union(v.id("groups"), v.null()),
  },
  returns: v.null(),
  handler: async (ctx, { projectId, durationId, groupId }) => {
    const ownerId = await getOwnerId(ctx);
    await getOwnedProject(ctx, projectId, ownerId);
    await validateAssignment(ctx, projectId, ownerId, groupId);
    const duration = await ctx.db.get(durationId);
    if (
      duration === null ||
      duration.ownerId !== ownerId ||
      duration.projectId !== projectId
    ) {
      throw new Error("Duration not found.");
    }
    await ctx.db.patch(durationId, {
      groupId: groupId ?? undefined,
      updatedAt: Date.now(),
    });
    return null;
  },
});
