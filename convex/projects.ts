import { getAuthUserId } from "@convex-dev/auth/server";
import {
  type CalendarDurationBound,
  type CalendarDurationBounds,
  type MomentEntity,
} from "@temporize/core";
import {
  toCalendarDuration,
  toDurationConstraint,
  toMomentConstraint,
  toMomentEntity,
} from "@temporize/persistence";
import {
  PROJECT_ARCHIVE_LIMITS,
  parseProjectArchive,
  stringifyProjectArchive,
  type PortableTimelineV2,
  type PortableTimelineV4,
  type PortableTimelineV5,
  type PortableTimelineV7,
} from "@temporize/serialization";
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./functions";
import { momentSpecificationsForStorage } from "./momentSpecifications";

const MAX_PROJECT_NAME_LENGTH = 100;

function isResolvedTimeline(timeline: PortableTimelineV5): timeline is PortableTimelineV4 {
  return timeline.durations.every((duration) => !("unresolved" in duration));
}

function isDefinedTimeline(timeline: PortableTimelineV4): timeline is PortableTimelineV2 {
  return timeline.durations.every((duration) => "expression" in duration);
}

function copyDurationBound(bound: CalendarDurationBound) {
  return { inclusive: bound.inclusive, expression: { components: [...bound.expression.components] } };
}

function copyDurationBounds(bounds: CalendarDurationBounds) {
  if (bounds.minimum === undefined) {
    if (bounds.maximum === undefined) throw new Error("Duration bounds are empty.");
    return { maximum: copyDurationBound(bounds.maximum) };
  }
  return {
    minimum: copyDurationBound(bounds.minimum),
    ...(bounds.maximum === undefined ? {} : { maximum: copyDurationBound(bounds.maximum) }),
  };
}

function copyMomentDuration(duration: NonNullable<MomentEntity<string>["duration"]>) {
  if (duration.kind === "unresolved") return { ...duration };
  if (duration.kind === "exact") {
    return { ...duration, expression: { components: [...duration.expression.components] } };
  }
  return { ...duration, bounds: copyDurationBounds(duration.bounds) };
}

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

function requireGroupName(
  groups: ReadonlyMap<Id<"groups">, { readonly name: string }>,
  groupId: Id<"groups">,
) {
  const group = groups.get(groupId);
  if (group === undefined) {
    throw new Error("Project archive contains a group assignment outside its project.");
  }
  return group.name;
}

function requireGroupId(
  groups: ReadonlyMap<string, Id<"groups">>,
  name: string,
) {
  const groupId = groups.get(name);
  if (groupId === undefined) {
    throw new Error(`Imported archive group "${name}" was not created.`);
  }
  return groupId;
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
    const groups = await ctx.db
      .query("groups")
      .withIndex("by_project_name", (q) => q.eq("projectId", projectId))
      .take(PROJECT_ARCHIVE_LIMITS.maxRecords + 1);
    let recordCount = groups.length;
    if (recordCount > PROJECT_ARCHIVE_LIMITS.maxRecords) {
      throw new Error(
        `Project archive exceeds the ${PROJECT_ARCHIVE_LIMITS.maxRecords}-record limit.`,
      );
    }
    const timelines = await ctx.db
      .query("timelines")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .take(PROJECT_ARCHIVE_LIMITS.maxRecords - recordCount + 1);
    recordCount += timelines.length;
    if (recordCount > PROJECT_ARCHIVE_LIMITS.maxRecords) {
      throw new Error(
        `Project archive exceeds the ${PROJECT_ARCHIVE_LIMITS.maxRecords}-record limit.`,
      );
    }

    const moments = await ctx.db
      .query("moments")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .take(PROJECT_ARCHIVE_LIMITS.maxRecords - recordCount + 1);
    recordCount += moments.length;
    if (recordCount > PROJECT_ARCHIVE_LIMITS.maxRecords) {
      throw new Error(
        `Project archive exceeds the ${PROJECT_ARCHIVE_LIMITS.maxRecords}-record limit.`,
      );
    }

    const momentConstraints = await ctx.db
      .query("momentConstraints")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .take(PROJECT_ARCHIVE_LIMITS.maxRecords - recordCount + 1);
    recordCount += momentConstraints.length;
    if (recordCount > PROJECT_ARCHIVE_LIMITS.maxRecords) {
      throw new Error(
        `Project archive exceeds the ${PROJECT_ARCHIVE_LIMITS.maxRecords}-record limit.`,
      );
    }

    const durations = await ctx.db
      .query("durations")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .take(PROJECT_ARCHIVE_LIMITS.maxRecords - recordCount + 1);
    recordCount += durations.length;
    if (recordCount > PROJECT_ARCHIVE_LIMITS.maxRecords) {
      throw new Error(
        `Project archive exceeds the ${PROJECT_ARCHIVE_LIMITS.maxRecords}-record limit.`,
      );
    }

    const durationConstraints = await ctx.db
      .query("durationConstraints")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .take(PROJECT_ARCHIVE_LIMITS.maxRecords - recordCount + 1);
    recordCount += durationConstraints.length;
    if (recordCount > PROJECT_ARCHIVE_LIMITS.maxRecords) {
      throw new Error(
        `Project archive exceeds the ${PROJECT_ARCHIVE_LIMITS.maxRecords}-record limit.`,
      );
    }

    const timelineIds = new Set(timelines.map(({ _id }) => _id));
    if (
      groups.some(
        ({ ownerId: recordOwnerId, projectId: recordProjectId }) =>
          recordOwnerId !== ownerId || recordProjectId !== projectId,
      ) ||
      timelines.some(({ ownerId: recordOwnerId }) => recordOwnerId !== ownerId) ||
      moments.some(
        ({ ownerId: recordOwnerId, projectId: recordProjectId }) =>
          recordOwnerId !== ownerId || recordProjectId !== projectId,
      ) ||
      momentConstraints.some(
        ({ ownerId: recordOwnerId, projectId: recordProjectId }) =>
          recordOwnerId !== ownerId || recordProjectId !== projectId,
      ) ||
      durations.some(
        ({ ownerId: recordOwnerId, projectId: recordProjectId }) =>
          recordOwnerId !== ownerId || recordProjectId !== projectId,
      ) ||
      durationConstraints.some(
        ({ ownerId: recordOwnerId, projectId: recordProjectId }) =>
          recordOwnerId !== ownerId || recordProjectId !== projectId,
      )
    ) {
      throw new Error("Project archive contains records owned by another user.");
    }
    const groupById = new Map(groups.map((group) => [group._id, group]));
    if (
      [...moments, ...durations].some(
        ({ groupId }) => groupId !== undefined && !groupById.has(groupId),
      )
    ) {
      throw new Error("Project archive contains a group assignment outside its project.");
    }
    if (
      moments.some(({ timelineId }) => !timelineIds.has(timelineId)) ||
      momentConstraints.some(({ timelineId }) => !timelineIds.has(timelineId)) ||
      durations.some(({ timelineId }) => !timelineIds.has(timelineId)) ||
      durationConstraints.some(({ timelineId }) => !timelineIds.has(timelineId))
    ) {
      throw new Error("Project archive contains records outside its timelines.");
    }

    const momentsByTimeline = groupByTimeline(moments);
    const momentConstraintsByTimeline = groupByTimeline(momentConstraints);
    const durationsByTimeline = groupByTimeline(durations);
    const durationConstraintsByTimeline = groupByTimeline(durationConstraints);
    const portableTimelines: PortableTimelineV7[] = timelines.map((timeline) => {
      const timelineMoments = momentsByTimeline.get(timeline._id) ?? [];
      const timelineMomentConstraints =
        momentConstraintsByTimeline.get(timeline._id) ?? [];
      const timelineDurations = durationsByTimeline.get(timeline._id) ?? [];
      const timelineDurationConstraints =
        durationConstraintsByTimeline.get(timeline._id) ?? [];

      return {
        name: timeline.name,
        moments: timelineMoments.map((moment) => ({
          ...toMomentEntity(moment),
          ...(moment.groupId === undefined
            ? {}
            : { group: requireGroupName(groupById, moment.groupId) }),
        })),
        constraints: timelineMomentConstraints.map(toMomentConstraint),
        durations: timelineDurations.map((duration) => ({
          ...toCalendarDuration(duration),
          ...(duration.groupId === undefined
            ? {}
            : { group: requireGroupName(groupById, duration.groupId) }),
        })),
        durationConstraints: timelineDurationConstraints.map(
          toDurationConstraint,
        ),
      };
    });

    if (groups.length > 0) {
      return stringifyProjectArchive({
        format: "temporize-project",
        version: 7,
        name: project.name,
        groups: groups.map(({ name }) => ({ name })),
        timelines: portableTimelines,
      });
    }
    if (moments.some((moment) => moment.duration !== undefined ||
        (moment.specifications ?? []).some((specification) => specification.kind === "bounded" &&
          [specification.range.minimum, specification.range.maximum].some((endpoint) =>
            endpoint?.kind === "reference" && endpoint.offset !== undefined))) ||
        momentConstraints.some((constraint) => constraint.offset !== undefined)) {
      return stringifyProjectArchive({
        format: "temporize-project", version: 6, name: project.name, timelines: portableTimelines,
      });
    }
    if (!portableTimelines.every(isResolvedTimeline)) {
      return stringifyProjectArchive({
        format: "temporize-project", version: 5, name: project.name, timelines: portableTimelines,
      });
    }
    if (!portableTimelines.every(isDefinedTimeline)) {
      return stringifyProjectArchive({
        format: "temporize-project", version: 4, name: project.name, timelines: portableTimelines,
      });
    }
    const version = moments.some((moment) => moment.specifications !== undefined) ? 3 : 2;
    return stringifyProjectArchive({
      format: "temporize-project",
      version,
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

    const groupIds = new Map<string, Id<"groups">>();
    if (archive.version === 7) {
      for (const group of archive.groups) {
        const groupId = await ctx.db.insert("groups", {
          ownerId,
          projectId,
          name: group.name,
          createdAt: now,
          updatedAt: now,
        });
        groupIds.set(group.name, groupId);
      }
    }

    for (const timeline of archive.timelines) {
      const timelineId = await ctx.db.insert("timelines", {
        ownerId,
        projectId,
        name: timeline.name,
        createdAt: now,
        updatedAt: now,
      });

      for (const moment of timeline.moments) {
        const specification = moment.specifications[0];
        if (archive.version < 3 && specification?.kind !== "exact") {
          throw new Error("Legacy project archive contains a non-exact Moment.");
        }
        await ctx.db.insert("moments", {
          ownerId,
          projectId,
          timelineId,
          entityId: moment.id,
          name: moment.name,
          ...(archive.version >= 3
            ? {
                specifications: momentSpecificationsForStorage(moment.specifications),
                ...(moment.specifications.length === 1 && specification?.kind === "exact"
                  ? { date: specification.value }
                  : {}),
              }
            : specification?.kind === "exact"
              ? {
                  assertionId: specification.id,
                  date: specification.value,
                  ...(specification.provenance.source === undefined
                    ? {}
                    : { provenanceSource: specification.provenance.source }),
                }
              : {}),
          ...(archive.version >= 6 && moment.duration !== undefined
            ? { duration: copyMomentDuration(moment.duration) }
            : {}),
          ...(archive.version >= 7 &&
          "group" in moment &&
          moment.group !== undefined
            ? { groupId: requireGroupId(groupIds, moment.group) }
            : {}),
          createdAt: now,
          updatedAt: now,
        });
      }

      if (archive.version >= 3) {
        for (const moment of timeline.moments) {
          const targets = new Set<string>();
          for (const specification of moment.specifications) {
            if (specification.kind !== "bounded") continue;
            for (const endpoint of [specification.range.minimum, specification.range.maximum]) {
              if (endpoint?.kind === "reference") targets.add(endpoint.reference.id);
            }
          }
          for (const targetEntityId of targets) {
            await ctx.db.insert("momentReferences", {
              ownerId, projectId, timelineId,
              sourceEntityId: moment.id,
              targetEntityId,
            });
          }
        }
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
          ...(constraint.offset === undefined ? {} : { offset: copyMomentDuration(constraint.offset) }),
          provenance: constraint.provenance,
          createdAt: now,
          updatedAt: now,
        });
      }

      if (
        archive.version !== 1 &&
        "durations" in timeline &&
        "durationConstraints" in timeline
      ) {
        for (const duration of timeline.durations) {
          await ctx.db.insert("durations", {
            ownerId,
            projectId,
            timelineId,
            entityId: duration.id,
            name: duration.name,
            ...("unresolved" in duration
              ? { unresolved: true as const }
              : "bounds" in duration
                ? { bounds: copyDurationBounds(duration.bounds) }
                : { components: [...duration.expression.components] }),
            provenance: duration.provenance,
            ...(archive.version >= 7 &&
            "group" in duration &&
            duration.group !== undefined
              ? { groupId: requireGroupId(groupIds, duration.group) }
              : {}),
            createdAt: now,
            updatedAt: now,
          });
        }

        for (const constraint of timeline.durationConstraints) {
          await ctx.db.insert("durationConstraints", {
            ownerId,
            projectId,
            timelineId,
            constraintId: constraint.id,
            startEntityId: constraint.start.id,
            endEntityId: constraint.end.id,
            durationEntityId: constraint.duration.id,
            provenance: constraint.provenance,
            createdAt: now,
            updatedAt: now,
          });
        }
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
    await ctx.db.delete(projectId);
    return null;
  },
});
