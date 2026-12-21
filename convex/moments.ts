import { getAuthUserId } from "@convex-dev/auth/server";
import {
  createEntityId,
  parseEntityId,
  type BoundEndpoint,
  type MomentDurationOffset,
} from "@temporize/core";
import { parseIsoPlainDate } from "@temporize/engine";
import { PROJECT_ARCHIVE_LIMITS } from "@temporize/serialization";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { v, type Infer } from "convex/values";
import type { Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import {
  authoredMomentSpecifications,
  momentSpecificationsForStorage,
  momentBoundEndpoint,
  momentSpecification,
} from "./momentSpecifications";
import { momentDuration as momentDurationValidator } from "./durationSpecifications";

const MAX_MOMENT_NAME_LENGTH = 100;
const momentValidator = v.object({
  _id: v.id("moments"),
  _creationTime: v.number(),
  ownerId: v.id("users"),
  projectId: v.id("projects"),
  timelineId: v.id("timelines"),
  entityId: v.string(),
  assertionId: v.optional(v.string()),
  name: v.string(),
  date: v.optional(v.string()),
  specifications: v.optional(v.array(momentSpecification)),
  duration: v.optional(momentDurationValidator),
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

async function removeSourceReferences(
  ctx: MutationCtx,
  timelineId: Id<"timelines">,
  entityId: string,
) {
  const references = await ctx.db
    .query("momentReferences")
    .withIndex("by_timeline_source", (q) =>
      q.eq("timelineId", timelineId).eq("sourceEntityId", entityId),
    )
    .take(PROJECT_ARCHIVE_LIMITS.maxRecords * 2 + 1);
  if (references.length > PROJECT_ARCHIVE_LIMITS.maxRecords * 2) {
    throw new Error("Moment contains too many bound references to remove.");
  }
  for (const reference of references) await ctx.db.delete(reference._id);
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

function validateBoundOffset(offset: MomentDurationOffset) {
  if (offset.kind === "unresolved") return;
  const expressions = offset.kind === "exact"
    ? [offset.expression]
    : [offset.bounds.minimum?.expression, offset.bounds.maximum?.expression].filter(
        (expression) => expression !== undefined,
      );
  if (expressions.some((expression) => expression.components.length === 0 ||
      expression.components.some((component) => !Number.isSafeInteger(component.value) || component.value < 0))) {
    throw new Error("Duration offsets must contain non-negative safe integer components.");
  }
}

async function updateSingleSpecification(
  ctx: MutationCtx,
  {
    projectId,
    timelineId,
    momentId,
    ownerId,
    name,
    date,
    assertionId,
  }: {
    projectId: Id<"projects">;
    timelineId: Id<"timelines">;
    momentId: Id<"moments">;
    ownerId: Id<"users">;
    name: string;
    date: string | undefined;
    assertionId: string | undefined;
  },
) {
  const moment = await getOwnedMoment(
    ctx,
    projectId,
    timelineId,
    momentId,
    ownerId,
  );
  const normalizedName = normalizeName(name);
  const normalizedDate = date === undefined ? undefined : normalizeDate(date);
  if (moment.specifications !== undefined) {
    if (moment.specifications.length !== 1) {
      throw new Error("Cannot replace multiple Moment specifications with a date.");
    }
    const specification = moment.specifications[0]!;
    if (assertionId !== undefined && specification.id !== assertionId) {
      throw new Error("Moment assertion not found.");
    }
    if (specification.kind === "bounded") {
      await removeSourceReferences(ctx, timelineId, moment.entityId);
    }
    await ctx.db.patch(momentId, {
      name: normalizedName,
      date: normalizedDate,
      specifications: [
        normalizedDate === undefined
          ? {
              id: specification.id,
              kind: "unresolved" as const,
              provenance: specification.provenance,
            }
          : {
              id: specification.id,
              kind: "exact" as const,
              value: normalizedDate,
              provenance: specification.provenance,
            },
      ],
      updatedAt: Date.now(),
    });
    return;
  }
  if (moment.assertionId === undefined || moment.date === undefined) {
    throw new Error("Moment is missing its authored specification.");
  }
  if (assertionId !== undefined && moment.assertionId !== assertionId) {
    throw new Error("Moment assertion not found.");
  }
  await ctx.db.patch(momentId, {
    name: normalizedName,
    ...(normalizedDate === undefined
      ? {
          assertionId: undefined,
          date: undefined,
          provenanceSource: undefined,
          specifications: [
            {
              id: moment.assertionId,
              kind: "unresolved" as const,
              provenance: {
                kind: "authored" as const,
                ...(moment.provenanceSource === undefined
                  ? {}
                  : { source: moment.provenanceSource }),
              },
            },
          ],
        }
      : { date: normalizedDate }),
    updatedAt: Date.now(),
  });
}

async function updateBoundSpecification(
  ctx: MutationCtx,
  {
    projectId,
    timelineId,
    momentId,
    assertionId,
    minimum,
    maximum,
    ownerId,
  }: {
    projectId: Id<"projects">;
    timelineId: Id<"timelines">;
    momentId: Id<"moments">;
    assertionId: string;
    minimum: Infer<typeof momentBoundEndpoint> | undefined;
    maximum: Infer<typeof momentBoundEndpoint> | undefined;
    ownerId: Id<"users">;
  },
) {
  const moment = await getOwnedMoment(
    ctx,
    projectId,
    timelineId,
    momentId,
    ownerId,
  );
  if (minimum === undefined && maximum === undefined) {
    throw new Error("A bounded Moment must have at least one endpoint.");
  }
  const normalizeEndpoint = async (
    endpoint: Infer<typeof momentBoundEndpoint> | undefined,
  ): Promise<BoundEndpoint<string, "moment"> | undefined> => {
    if (endpoint === undefined) return undefined;
    if (endpoint.kind === "value") {
      return { ...endpoint, value: normalizeDate(endpoint.value) };
    }
    if (endpoint.offset !== undefined) validateBoundOffset(endpoint.offset);
    const id = parseEntityId(endpoint.reference.id);
    const referenced = await ctx.db
      .query("moments")
      .withIndex("by_timeline_entity_id", (q) =>
        q.eq("timelineId", timelineId).eq("entityId", id),
      )
      .first();
    if (
      referenced === null ||
      referenced.ownerId !== ownerId ||
      referenced.projectId !== projectId
    ) {
      throw new Error("Referenced Moment not found in this timeline.");
    }
    return { ...endpoint, reference: { kind: "moment", id } };
  };
  const [lower, upper] = await Promise.all([
    normalizeEndpoint(minimum),
    normalizeEndpoint(maximum),
  ]);
  if (lower === undefined && upper === undefined) {
    throw new Error("A bounded Moment must have at least one endpoint.");
  }
  const specifications = authoredMomentSpecifications(moment);
  const index = specifications.findIndex(
    (specification) => specification.id === assertionId,
  );
  if (index < 0) throw new Error("Moment assertion not found.");
  const previous = specifications[index]!;
  specifications[index] = {
    kind: "bounded",
    id: previous.id,
    provenance: previous.provenance,
    range:
      lower === undefined
        ? { maximum: upper! }
        : {
            minimum: lower,
            ...(upper === undefined ? {} : { maximum: upper }),
          },
  };

  const targets = new Set<string>();
  for (const specification of specifications) {
    if (specification.kind !== "bounded") continue;
    for (const endpoint of [
      specification.range.minimum,
      specification.range.maximum,
    ]) {
      if (endpoint?.kind === "reference") targets.add(endpoint.reference.id);
    }
  }
  const oldReferences = await ctx.db
    .query("momentReferences")
    .withIndex("by_timeline_source", (q) =>
      q.eq("timelineId", timelineId).eq("sourceEntityId", moment.entityId),
    )
    .take(PROJECT_ARCHIVE_LIMITS.maxRecords * 2 + 1);
  if (oldReferences.length > PROJECT_ARCHIVE_LIMITS.maxRecords * 2) {
    throw new Error("Moment contains too many bound references to update.");
  }
  for (const reference of oldReferences) {
    if (targets.delete(reference.targetEntityId)) continue;
    await ctx.db.delete(reference._id);
  }
  for (const targetEntityId of targets) {
    await ctx.db.insert("momentReferences", {
      ownerId,
      projectId,
      timelineId,
      sourceEntityId: moment.entityId,
      targetEntityId,
    });
  }
  await ctx.db.patch(momentId, {
    assertionId: undefined,
    date: undefined,
    provenanceSource: undefined,
    specifications: momentSpecificationsForStorage(specifications),
    updatedAt: Date.now(),
  });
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
    date: v.optional(v.string()),
  },
  returns: v.id("moments"),
  handler: async (ctx, { projectId, timelineId, name, date }) => {
    const ownerId = await getOwnerId(ctx);
    await getOwnedTimeline(ctx, projectId, timelineId, ownerId);

    const now = Date.now();
    const assertionId = createEntityId();
    return await ctx.db.insert("moments", {
      ownerId,
      projectId,
      timelineId,
      entityId: createEntityId(),
      name: normalizeName(name),
      ...(date === undefined
        ? {
            specifications: [{
              id: assertionId,
              kind: "unresolved" as const,
              provenance: { kind: "authored" as const },
            }],
          }
        : { assertionId, date: normalizeDate(date) }),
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
    date: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { projectId, timelineId, momentId, name, date }) => {
    const ownerId = await getOwnerId(ctx);
    await updateSingleSpecification(ctx, {
      projectId,
      timelineId,
      momentId,
      ownerId,
      name,
      date,
      assertionId: undefined,
    });
    return null;
  },
});

export const rename = mutation({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    momentId: v.id("moments"),
    name: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, { projectId, timelineId, momentId, name }) => {
    const ownerId = await getOwnerId(ctx);
    await getOwnedMoment(ctx, projectId, timelineId, momentId, ownerId);
    await ctx.db.patch(momentId, { name: normalizeName(name), updatedAt: Date.now() });
    return null;
  },
});

export const updateBound = mutation({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    momentId: v.id("moments"),
    assertionId: v.string(),
    minimum: v.optional(momentBoundEndpoint),
    maximum: v.optional(momentBoundEndpoint),
  },
  returns: v.null(),
  handler: async (ctx, { projectId, timelineId, momentId, assertionId, minimum, maximum }) => {
    const ownerId = await getOwnerId(ctx);
    await updateBoundSpecification(ctx, {
      projectId,
      timelineId,
      momentId,
      assertionId,
      minimum,
      maximum,
      ownerId,
    });
    return null;
  },
});

const saveEditorChange = v.union(
  v.object({
    kind: v.literal("exact"),
    assertionId: v.string(),
    date: v.string(),
  }),
  v.object({
    kind: v.literal("unresolved"),
    assertionId: v.string(),
  }),
  v.object({
    kind: v.literal("bounded"),
    assertionId: v.string(),
    minimum: v.optional(momentBoundEndpoint),
    maximum: v.optional(momentBoundEndpoint),
  }),
);

export const saveEditor = mutation({
  args: {
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    momentId: v.id("moments"),
    name: v.string(),
    changes: v.array(saveEditorChange),
    duration: v.optional(v.union(momentDurationValidator, v.null())),
  },
  returns: v.null(),
  handler: async (
    ctx,
    { projectId, timelineId, momentId, name, changes, duration },
  ) => {
    const ownerId = await getOwnerId(ctx);
    const normalizedName = normalizeName(name);
    await getOwnedMoment(ctx, projectId, timelineId, momentId, ownerId);
    const assertionIds = new Set<string>();
    for (const change of changes) {
      if (assertionIds.has(change.assertionId)) {
        throw new Error("Duplicate Moment assertion in editor changes.");
      }
      assertionIds.add(change.assertionId);
    }
    if (duration !== undefined && duration !== null) {
      const expressions = duration.kind === "exact"
        ? [duration.expression]
        : duration.kind === "bounded"
          ? [duration.bounds.minimum?.expression, duration.bounds.maximum?.expression].filter((value) => value !== undefined)
          : [];
      if (expressions.some((expression) => expression.components.length === 0 || expression.components.some((component) => !Number.isSafeInteger(component.value)))) {
        throw new Error("Duration components must be non-empty safe integers.");
      }
    }

    for (const change of changes) {
      if (change.kind === "bounded") {
        await updateBoundSpecification(ctx, {
          projectId,
          timelineId,
          momentId,
          assertionId: change.assertionId,
          minimum: change.minimum,
          maximum: change.maximum,
          ownerId,
        });
      } else {
        await updateSingleSpecification(ctx, {
          projectId,
          timelineId,
          momentId,
          ownerId,
          assertionId: change.assertionId,
          name: normalizedName,
          date: change.kind === "exact" ? change.date : undefined,
        });
      }
    }
    await ctx.db.patch(momentId, {
      name: normalizedName,
      ...(duration === undefined ? {} : { duration: duration ?? undefined }),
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
    const [subjectConstraint, referenceConstraint, startConstraint, endConstraint, boundReferences] = await Promise.all([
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
      ctx.db
        .query("momentReferences")
        .withIndex("by_timeline_target", (q) =>
          q.eq("timelineId", timelineId).eq("targetEntityId", moment.entityId),
        )
        .take(2),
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
    if (boundReferences.some((reference) => reference.sourceEntityId !== moment.entityId)) {
      throw new Error(
        "Cannot remove Moment because it is referenced by a Moment bound. Remove the referring Moment or its bound first.",
      );
    }
    await removeSourceReferences(ctx, timelineId, moment.entityId);
    await ctx.db.delete(momentId);
    return null;
  },
});
