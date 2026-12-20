import { getAuthUserId } from "@convex-dev/auth/server";
import {
  createEntityId,
  parseEntityId,
  type MomentRelation,
} from "@temporize/core";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { momentDuration as momentDurationValidator } from "./durationSpecifications";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";

const relationValidator = v.union(
  v.literal("before"),
  v.literal("after"),
  v.literal("at"),
  v.literal("atOrBefore"),
  v.literal("atOrAfter"),
);
const momentConstraintValidator = v.object({
  _id: v.id("momentConstraints"),
  _creationTime: v.number(),
  ownerId: v.id("users"),
  projectId: v.id("projects"),
  timelineId: v.id("timelines"),
  constraintId: v.string(),
  subjectEntityId: v.string(),
  relation: relationValidator,
  referenceEntityId: v.string(),
  offset: v.optional(momentDurationValidator),
  provenance: v.object({
    kind: v.literal("authored"),
    source: v.optional(v.string()),
  }),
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
}

async function getReferencedMoment(
  ctx: MutationCtx,
  projectId: Id<"projects">,
  timelineId: Id<"timelines">,
  ownerId: Id<"users">,
  entityId: string,
  role: "Subject" | "Reference",
) {
  const moment = await ctx.db
    .query("moments")
    .withIndex("by_timeline_entity_id", (q) =>
      q.eq("timelineId", timelineId).eq("entityId", entityId),
    )
    .unique();
  if (
    moment === null ||
    moment.ownerId !== ownerId ||
    moment.projectId !== projectId ||
    moment.timelineId !== timelineId
  ) {
    throw new Error(`${role} Moment not found.`);
  }
}

async function getOwnedConstraint(
  ctx: MutationCtx,
  projectId: Id<"projects">,
  timelineId: Id<"timelines">,
  constraintId: string,
  ownerId: Id<"users">,
) {
  await getOwnedTimeline(ctx, projectId, timelineId, ownerId);
  const constraint = await ctx.db
    .query("momentConstraints")
    .withIndex("by_owner_project_timeline_constraint_id", (q) =>
      q
        .eq("ownerId", ownerId)
        .eq("projectId", projectId)
        .eq("timelineId", timelineId)
        .eq("constraintId", constraintId),
    )
    .unique();
  if (constraint === null) {
    throw new Error("Moment constraint not found.");
  }
  return constraint;
}

async function validateReferences(
  ctx: MutationCtx,
  projectId: Id<"projects">,
  timelineId: Id<"timelines">,
  ownerId: Id<"users">,
  subjectEntityId: string,
  referenceEntityId: string,
) {
  await getReferencedMoment(
    ctx,
    projectId,
    timelineId,
    ownerId,
    subjectEntityId,
    "Subject",
  );
  await getReferencedMoment(
    ctx,
    projectId,
    timelineId,
    ownerId,
    referenceEntityId,
    "Reference",
  );
}

function validateOffset(relation: MomentRelation, offset: unknown) {
  if (offset === undefined || offset === null) return;
  if (relation !== "before" && relation !== "after") {
    throw new Error("A duration offset requires a before or after relationship.");
  }
  const specification = offset as {
    kind: "exact" | "bounded" | "unresolved";
    expression?: { components: { value: number }[] };
    bounds?: {
      minimum?: { expression: { components: { value: number }[] } };
      maximum?: { expression: { components: { value: number }[] } };
    };
  };
  const expressions = specification.kind === "exact"
    ? [specification.expression]
    : specification.kind === "bounded"
      ? [specification.bounds?.minimum?.expression, specification.bounds?.maximum?.expression].filter((value) => value !== undefined)
      : [];
  if (expressions.some((expression) => expression === undefined || expression.components.length === 0 || expression.components.some((component) => !Number.isSafeInteger(component.value)))) {
    throw new Error("Duration offsets must contain non-empty safe integer components.");
  }
}

export const list = query({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    paginationOpts: paginationOptsValidator,
  },
  returns: paginationResultValidator(momentConstraintValidator),
  handler: async (ctx, { projectId, timelineId, paginationOpts }) => {
    const ownerId = await getOwnerId(ctx);
    await getOwnedTimeline(ctx, projectId, timelineId, ownerId);

    return await ctx.db
      .query("momentConstraints")
      .withIndex("by_owner_project_timeline_created_at", (q) =>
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
    subjectEntityId: v.string(),
    relation: relationValidator,
    referenceEntityId: v.string(),
    offset: v.optional(v.union(momentDurationValidator, v.null())),
  },
  returns: v.id("momentConstraints"),
  handler: async (
    ctx,
    { projectId, timelineId, subjectEntityId, relation, referenceEntityId, offset },
  ) => {
    const ownerId = await getOwnerId(ctx);
    await getOwnedTimeline(ctx, projectId, timelineId, ownerId);
    const parsedSubjectId = parseEntityId(subjectEntityId);
    const parsedReferenceId = parseEntityId(referenceEntityId);
    validateOffset(relation, offset);
    await validateReferences(
      ctx,
      projectId,
      timelineId,
      ownerId,
      parsedSubjectId,
      parsedReferenceId,
    );

    const now = Date.now();
    return await ctx.db.insert("momentConstraints", {
      ownerId,
      projectId,
      timelineId,
      constraintId: createEntityId(),
      subjectEntityId: parsedSubjectId,
      relation: relation satisfies MomentRelation,
      referenceEntityId: parsedReferenceId,
      ...(offset == null ? {} : { offset }),
      provenance: { kind: "authored" },
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const update = mutation({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    constraintId: v.string(),
    subjectEntityId: v.string(),
    relation: relationValidator,
    referenceEntityId: v.string(),
    offset: v.optional(v.union(momentDurationValidator, v.null())),
  },
  returns: v.null(),
  handler: async (
    ctx,
    {
      projectId,
      timelineId,
      constraintId: rawConstraintId,
      subjectEntityId,
      relation,
      referenceEntityId,
      offset,
    },
  ) => {
    const ownerId = await getOwnerId(ctx);
    const constraintId = parseEntityId(rawConstraintId);
    const parsedSubjectId = parseEntityId(subjectEntityId);
    const parsedReferenceId = parseEntityId(referenceEntityId);
    validateOffset(relation, offset);
    const constraint = await getOwnedConstraint(
      ctx,
      projectId,
      timelineId,
      constraintId,
      ownerId,
    );
    await validateReferences(
      ctx,
      projectId,
      timelineId,
      ownerId,
      parsedSubjectId,
      parsedReferenceId,
    );

    await ctx.db.patch(constraint._id, {
      subjectEntityId: parsedSubjectId,
      relation: relation satisfies MomentRelation,
      referenceEntityId: parsedReferenceId,
      ...(offset === undefined ? {} : { offset: offset ?? undefined }),
      updatedAt: Date.now(),
    });
    return null;
  },
});

export const remove = mutation({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    constraintId: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, { projectId, timelineId, constraintId: rawId }) => {
    const ownerId = await getOwnerId(ctx);
    const constraintId = parseEntityId(rawId);
    const constraint = await getOwnedConstraint(
      ctx,
      projectId,
      timelineId,
      constraintId,
      ownerId,
    );
    await ctx.db.delete(constraint._id);
    return null;
  },
});
