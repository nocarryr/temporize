import { getAuthUserId } from "@convex-dev/auth/server";
import {
  type CalendarDurationConstraint,
  type BoundedCalendarDuration,
  type CalendarDurationBound,
  type CalendarDurationBounds,
  type DefinedCalendarDuration,
  type UnresolvedCalendarDuration,
  parseEntityId,
  type MomentConstraint,
  type MomentEntity,
} from "@temporize/core";
import {
  PROJECT_ARCHIVE_LIMITS,
  parseProjectArchive,
  stringifyProjectArchive,
  type PortableTimelineV2,
  type PortableTimelineV4,
  type PortableTimelineV5,
  type PortableTimelineV6,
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
import {
  authoredMomentSpecifications,
  momentSpecificationsForStorage,
} from "./momentSpecifications";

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
    const portableTimelines: PortableTimelineV6[] = timelines.map((timeline) => {
      const timelineMoments = momentsByTimeline.get(timeline._id) ?? [];
      const timelineMomentConstraints =
        momentConstraintsByTimeline.get(timeline._id) ?? [];
      const timelineDurations = durationsByTimeline.get(timeline._id) ?? [];
      const timelineDurationConstraints =
        durationConstraintsByTimeline.get(timeline._id) ?? [];

      return {
        name: timeline.name,
        moments: timelineMoments.map(
          (moment): MomentEntity<string> => ({
            id: parseEntityId(moment.entityId),
            kind: "moment",
            name: moment.name,
            specifications: authoredMomentSpecifications(moment),
            ...(moment.duration === undefined ? {} : { duration: moment.duration }),
          }),
        ),
        constraints: timelineMomentConstraints.map(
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
            ...(constraint.offset === undefined ? {} : { offset: constraint.offset }),
            provenance: constraint.provenance,
          }),
        ),
        durations: timelineDurations.map((duration): DefinedCalendarDuration | BoundedCalendarDuration | UnresolvedCalendarDuration => {
          if (Number(duration.components !== undefined) + Number(duration.bounds !== undefined) +
              Number(duration.unresolved === true) !== 1) {
            throw new Error("Duration must have exactly one specification.");
          }
          const base = {
            id: parseEntityId(duration.entityId),
            kind: "duration" as const,
            name: duration.name,
            provenance: duration.provenance,
          };
          if (duration.unresolved === true) return { ...base, unresolved: true };
          if (duration.bounds !== undefined) return { ...base, bounds: duration.bounds };
          if (duration.components === undefined) throw new Error("Duration expression is missing.");
          return { ...base, expression: { components: duration.components } };
        }),
        durationConstraints: timelineDurationConstraints.map(
          (constraint): CalendarDurationConstraint => ({
            id: parseEntityId(constraint.constraintId),
            start: {
              id: parseEntityId(constraint.startEntityId),
              kind: "moment",
            },
            end: {
              id: parseEntityId(constraint.endEntityId),
              kind: "moment",
            },
            duration: {
              id: parseEntityId(constraint.durationEntityId),
              kind: "duration",
            },
            provenance: constraint.provenance,
          }),
        ),
      };
    });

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
    while (true) {
      const constraints = await ctx.db
        .query("durationConstraints")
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
      const durations = await ctx.db
        .query("durations")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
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
      const references = await ctx.db
        .query("momentReferences")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .take(100);
      if (references.length === 0) break;
      for (const reference of references) await ctx.db.delete(reference._id);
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
