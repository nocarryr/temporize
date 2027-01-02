/* eslint-disable no-restricted-imports */
import {
  query as rawQuery,
  internalQuery as rawInternalQuery,
  mutation as rawMutation,
  internalMutation as rawInternalMutation,
  action as rawAction,
  internalAction as rawInternalAction,
} from "./_generated/server";
/* eslint-enable no-restricted-imports */

import type { DataModel } from "./_generated/dataModel";
import { Triggers } from "convex-helpers/server/triggers";
import {
  customCtx,
  customQuery,
  customMutation,
  customAction,
  type CustomCtx,
} from "convex-helpers/server/customFunctions";
import { validateStoredDuration } from "@temporize/persistence";
import { PROJECT_ARCHIVE_LIMITS } from "@temporize/serialization";

const triggers = new Triggers<DataModel>();

/**
 * Trigger for Project mutations
 *
 * On delete, project-owned timelines and their data are removed before groups.
**/
triggers.register("projects", async (ctx, change) => {
  if (change.operation === "delete") {
    const projectId = change.oldDoc._id;
    while (true) {
      const timelines = await ctx.db
        .query("timelines")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .take(100);
      if (timelines.length === 0) {
        break;
      }
      await Promise.all(timelines.map(t => ctx.db.delete(t._id)));
    }
    while (true) {
      const groups = await ctx.db
        .query("groups")
        .withIndex("by_project_name", (q) => q.eq("projectId", projectId))
        .take(100);
      if (groups.length === 0) {
        break;
      }
      await Promise.all(groups.map((group) => ctx.db.delete(group._id)));
    }
  }
});

/**
 * Trigger for Group mutations.
 *
 * On delete, assignments are cleared without deleting Moments or Durations.
 */
triggers.register("groups", async (ctx, change) => {
  if (change.operation !== "delete") return;

  const groupId = change.oldDoc._id;
  const updatedAt = Date.now();
  while (true) {
    const moments = await ctx.db
      .query("moments")
      .withIndex("by_group", (q) => q.eq("groupId", groupId))
      .take(100);
    if (moments.length === 0) break;
    await Promise.all(
      moments.map((moment) =>
        ctx.db.patch(moment._id, { groupId: undefined, updatedAt }),
      ),
    );
  }
  while (true) {
    const durations = await ctx.db
      .query("durations")
      .withIndex("by_group", (q) => q.eq("groupId", groupId))
      .take(100);
    if (durations.length === 0) break;
    await Promise.all(
      durations.map((duration) =>
        ctx.db.patch(duration._id, { groupId: undefined, updatedAt }),
      ),
    );
  }
});



/**
 * Trigger for Timeline mutations
 *
 * On delete, all timeline-owned data is removed including:
 *
 * - durationConstraints
 * - durations
 * - momentConstraints
 * - momentReferences
 * - moments
 */
triggers.register("timelines", async (ctx, change) => {
  if (change.operation === "delete") {
    const timelineId = change.oldDoc._id;
    while (true) {
      const constraints = await ctx.db
        .query("durationConstraints")
        .withIndex("by_timeline", (q) => q.eq("timelineId", timelineId))
        .take(100);
      if (constraints.length === 0) {
        break;
      }
      await Promise.all(constraints.map(c => ctx.db.delete(c._id)));
    }
    while (true) {
      const durations = await ctx.db
        .query("durations")
        .withIndex("by_timeline", (q) => q.eq("timelineId", timelineId))
        .take(100);
      if (durations.length === 0) {
        break;
      }
      // Note: innerDb is used intentionally to bypass triggers since the related
      // documents are deleted separately
      await Promise.all(durations.map(d => ctx.innerDb.delete(d._id)));
    }
    while (true) {
      const constraints = await ctx.db
        .query("momentConstraints")
        .withIndex("by_timeline", (q) => q.eq("timelineId", timelineId))
        .take(100);
      if (constraints.length === 0) {
        break;
      }
      await Promise.all(constraints.map(c => ctx.db.delete(c._id)));
    }
    while (true) {
      const references = await ctx.db
        .query("momentReferences")
        .withIndex("by_timeline", (q) => q.eq("timelineId", timelineId))
        .take(100);
      if (references.length === 0) break;
      await Promise.all(references.map(r => ctx.db.delete(r._id)));
    }
    while (true) {
      const moments = await ctx.db
        .query("moments")
        .withIndex("by_timeline", (q) => q.eq("timelineId", timelineId))
        .take(100);
      if (moments.length === 0) {
        break;
      }
      // Note: innerDb is used intentionally to bypass triggers since the related
      // documents are deleted separately
      await Promise.all(moments.map(m => ctx.innerDb.delete(m._id)));
    }
  }
});


/**
 * Trigger for Moment mutations.
 *
 * On delete, rejects removal if a constraint or another Moment's bound
 * references the Moment. Otherwise, deletes its outgoing bound-reference
 * records; the referenced Moments are not deleted. Self-references are
 * allowed and cleaned up with the outgoing references.
 */
triggers.register("moments", async (ctx, change) => {
  if (change.newDoc?.groupId !== undefined) {
    const group = await ctx.db.get(change.newDoc.groupId);
    if (
      group === null ||
      group.ownerId !== change.newDoc.ownerId ||
      group.projectId !== change.newDoc.projectId
    ) {
      throw new Error("Moment group is outside its project.");
    }
  }
  if (change.operation === "delete") {
    const moment = change.oldDoc;
    const timelineId = moment.timelineId;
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
    const references = await ctx.db
      .query("momentReferences")
      .withIndex("by_timeline_source", (q) =>
        q.eq("timelineId", timelineId).eq("sourceEntityId", moment.entityId),
      )
      .take(PROJECT_ARCHIVE_LIMITS.maxRecords * 2 + 1);
    if (references.length > PROJECT_ARCHIVE_LIMITS.maxRecords * 2) {
      throw new Error("Moment contains too many bound references to remove.");
    }
    await Promise.all(references.map(r => ctx.db.delete(r._id)));
  }
});

/**
 * Trigger for Duration mutations
 *
 * On insert or update, validates the stored specification shape.
 * On delete, rejects removal if referenced by a durationConstraint.
 */
triggers.register("durations", async (ctx, change) => {
  if (change.operation !== "delete") {
    validateStoredDuration(change.newDoc);
    if (change.newDoc.groupId !== undefined) {
      const group = await ctx.db.get(change.newDoc.groupId);
      if (
        group === null ||
        group.ownerId !== change.newDoc.ownerId ||
        group.projectId !== change.newDoc.projectId
      ) {
        throw new Error("Duration group is outside its project.");
      }
    }
  } else {
    const duration = change.oldDoc;
    const timelineId = duration.timelineId;
    const reference = await ctx.db
      .query("durationConstraints")
      .withIndex("by_timeline_duration_entity", (q) =>
        q.eq("timelineId", timelineId).eq("durationEntityId", duration.entityId),
      )
      .first();
    if (reference !== null) {
      throw new Error("Cannot remove a Duration referenced by a constraint.");
    }
  }
});



/**
 * Custom query, mutation, and action functions and types
 * using `convex-helpers/server/customFunctions`.
 *
 * Mutations are wrapped with `convex-helpers/server/triggers`
 * to enable the trigger checks defined above.
 *
 * > **Important:** all query and mutation functions and types **must** be imported from this file.
 * > There is a lint rule to enforce this.
 */
export const query = customQuery(
  rawQuery,
  customCtx(() => ({})),
);

export const internalQuery = customQuery(
  rawInternalQuery,
  customCtx(() => ({})),
);

export const mutation = customMutation(
  rawMutation,
  customCtx(triggers.wrapDB)
);

export const internalMutation = customMutation(
  rawInternalMutation,
  customCtx(triggers.wrapDB)
);

export const action = customAction(
  rawAction,
  customCtx(() => ({})),
);

export const internalAction = customAction(
  rawInternalAction,
  customCtx(() => ({})),
);

export type QueryCtx = CustomCtx<typeof query>;
export type InternalQueryCtx = CustomCtx<typeof internalQuery>;
export type MutationCtx = CustomCtx<typeof mutation>;
export type InternalMutationCtx = CustomCtx<typeof internalMutation>;
export type ActionCtx = CustomCtx<typeof action>;
export type InternalActionCtx = CustomCtx<typeof internalAction>;
