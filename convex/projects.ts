import { getAuthUserId } from "@convex-dev/auth/server";
import {
  parseEntityId,
  type MomentConstraint,
  type MomentEntity,
} from "@temporize/core";
import {
  PROJECT_ARCHIVE_LIMITS,
  parseProjectArchive,
  stringifyProjectArchive,
  type PortableTimeline,
} from "@temporize/serialization";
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

export const exportArchive = query({
  args: { projectId: v.id("projects") },
  returns: v.string(),
  handler: async (ctx, { projectId }) => {
    const ownerId = await getAuthUserId(ctx);
    if (ownerId === null) {
      throw new Error("Unauthenticated.");
    }

    const project = await getOwnedProject(ctx, projectId, ownerId);
    const timelines = await ctx.db
      .query("timelines")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .take(PROJECT_ARCHIVE_LIMITS.maxRecords + 1);
    let recordCount = timelines.length;
    if (recordCount > PROJECT_ARCHIVE_LIMITS.maxRecords) {
      throw new Error(
        `Project archive exceeds the ${PROJECT_ARCHIVE_LIMITS.maxRecords}-record limit.`,
      );
    }

    const moments = await ctx.db
      .query("moments")
      .withIndex("by_owner_project_timeline_date", (q) =>
        q.eq("ownerId", ownerId).eq("projectId", projectId),
      )
      .take(PROJECT_ARCHIVE_LIMITS.maxRecords - recordCount + 1);
    recordCount += moments.length;
    if (recordCount > PROJECT_ARCHIVE_LIMITS.maxRecords) {
      throw new Error(
        `Project archive exceeds the ${PROJECT_ARCHIVE_LIMITS.maxRecords}-record limit.`,
      );
    }

    const constraints = await ctx.db
      .query("momentConstraints")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .take(PROJECT_ARCHIVE_LIMITS.maxRecords - recordCount + 1);
    recordCount += constraints.length;
    if (recordCount > PROJECT_ARCHIVE_LIMITS.maxRecords) {
      throw new Error(
        `Project archive exceeds the ${PROJECT_ARCHIVE_LIMITS.maxRecords}-record limit.`,
      );
    }

    const timelineIds = new Set(timelines.map(({ _id }) => _id));
    if (
      moments.some(({ timelineId }) => !timelineIds.has(timelineId)) ||
      constraints.some(({ timelineId }) => !timelineIds.has(timelineId))
    ) {
      throw new Error("Project archive contains records outside its timelines.");
    }

    const momentsByTimeline = groupByTimeline(moments);
    const constraintsByTimeline = groupByTimeline(constraints);
    const portableTimelines: PortableTimeline[] = timelines.map((timeline) => {
      const timelineMoments = momentsByTimeline.get(timeline._id) ?? [];
      const timelineConstraints =
        constraintsByTimeline.get(timeline._id) ?? [];

      return {
        name: timeline.name,
        moments: timelineMoments.map(
          (moment): MomentEntity<string> => ({
            id: parseEntityId(moment.entityId),
            kind: "moment",
            name: moment.name,
            specifications: [
              {
                kind: "exact",
                id: parseEntityId(moment.assertionId),
                value: moment.date,
                provenance: {
                  kind: "authored",
                  ...(moment.provenanceSource === undefined
                    ? {}
                    : { source: moment.provenanceSource }),
                },
              },
            ],
          }),
        ),
        constraints: timelineConstraints.map(
          (constraint): MomentConstraint => ({
            id: parseEntityId(constraint.constraintId),
            subject: {
              id: parseEntityId(constraint.subjectEntityId),
              kind: "moment",
            },
            relation: constraint.relation,
            reference: {
              id: parseEntityId(constraint.referenceEntityId),
              kind: "moment",
            },
            provenance: constraint.provenance,
          }),
        ),
      };
    });

    return stringifyProjectArchive({
      format: "temporize-project",
      version: 1,
      name: project.name,
      timelines: portableTimelines,
    });
  },
});

export const importArchive = mutation({
  args: { json: v.string() },
  returns: v.id("projects"),
  handler: async (ctx, { json }) => {
    const ownerId = await getAuthUserId(ctx);
    if (ownerId === null) {
      throw new Error("Unauthenticated.");
    }

    const archive = parseProjectArchive(json);
    const now = Date.now();
    const projectId = await ctx.db.insert("projects", {
      ownerId,
      name: archive.name,
      createdAt: now,
      updatedAt: now,
    });

    for (const timeline of archive.timelines) {
      const timelineId = await ctx.db.insert("timelines", {
        ownerId,
        projectId,
        name: timeline.name,
        createdAt: now,
        updatedAt: now,
      });

      for (const moment of timeline.moments) {
        const specification = moment.specifications[0]!;
        if (specification.kind !== "exact") {
          throw new Error("Project archive contains a non-exact Moment.");
        }
        await ctx.db.insert("moments", {
          ownerId,
          projectId,
          timelineId,
          entityId: moment.id,
          assertionId: specification.id,
          name: moment.name,
          date: specification.value,
          ...(specification.provenance.source === undefined
            ? {}
            : { provenanceSource: specification.provenance.source }),
          createdAt: now,
          updatedAt: now,
        });
      }

      for (const constraint of timeline.constraints) {
        await ctx.db.insert("momentConstraints", {
          ownerId,
          projectId,
          timelineId,
          constraintId: constraint.id,
          subjectEntityId: constraint.subject.id,
          relation: constraint.relation,
          referenceEntityId: constraint.reference.id,
          provenance: constraint.provenance,
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    return projectId;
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

function groupByTimeline<T extends { timelineId: Id<"timelines"> }>(
  records: readonly T[],
): Map<Id<"timelines">, T[]> {
  const grouped = new Map<Id<"timelines">, T[]>();
  for (const record of records) {
    const group = grouped.get(record.timelineId);
    if (group === undefined) {
      grouped.set(record.timelineId, [record]);
    } else {
      group.push(record);
    }
  }
  return grouped;
}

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
