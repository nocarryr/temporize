import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { momentSpecification } from "./momentSpecifications";
import { durationBounds, durationComponent, momentDuration } from "./durationSpecifications";

export default defineSchema({
  users: defineTable({}),
  projects: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_owner_updated_at", ["ownerId", "updatedAt"]),
  groups: defineTable({
    ownerId: v.id("users"),
    projectId: v.id("projects"),
    name: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project_name", ["projectId", "name"])
    .index("by_owner_project_updated_at", [
      "ownerId",
      "projectId",
      "updatedAt",
    ]),
  timelines: defineTable({
    ownerId: v.id("users"),
    projectId: v.id("projects"),
    name: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_owner_project_updated_at", [
    "ownerId",
    "projectId",
    "updatedAt",
  ]).index("by_project", ["projectId"]),
  moments: defineTable({
    ownerId: v.id("users"),
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    groupId: v.optional(v.id("groups")),
    entityId: v.string(),
    assertionId: v.optional(v.string()),
    name: v.string(),
    date: v.optional(v.string()),
    specifications: v.optional(v.array(momentSpecification)),
    duration: v.optional(momentDuration),
    provenanceSource: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_timeline_entity_id", ["timelineId", "entityId"])
    .index("by_project", ["projectId"])
    .index("by_owner_project_timeline_date", [
      "ownerId",
      "projectId",
      "timelineId",
      "date",
    ])
    .index("by_timeline", ["timelineId"])
    .index("by_group", ["groupId"]),
  momentReferences: defineTable({
    ownerId: v.id("users"),
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    sourceEntityId: v.string(),
    targetEntityId: v.string(),
  })
    .index("by_project", ["projectId"])
    .index("by_timeline", ["timelineId"])
    .index("by_timeline_source", ["timelineId", "sourceEntityId"])
    .index("by_timeline_target", ["timelineId", "targetEntityId"]),
  durations: defineTable({
    ownerId: v.id("users"),
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    groupId: v.optional(v.id("groups")),
    entityId: v.string(),
    name: v.string(),
    components: v.optional(v.array(durationComponent)),
    bounds: v.optional(durationBounds),
    unresolved: v.optional(v.literal(true)),
    provenance: v.object({
      kind: v.literal("authored"),
      source: v.optional(v.string()),
    }),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_timeline", ["timelineId"])
    .index("by_timeline_entity_id", ["timelineId", "entityId"])
    .index("by_group", ["groupId"]),
  durationConstraints: defineTable({
    ownerId: v.id("users"),
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    constraintId: v.string(),
    startEntityId: v.string(),
    endEntityId: v.string(),
    durationEntityId: v.string(),
    provenance: v.object({
      kind: v.literal("authored"),
      source: v.optional(v.string()),
    }),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_timeline", ["timelineId"])
    .index("by_timeline_constraint_id", ["timelineId", "constraintId"])
    .index("by_timeline_start_entity", ["timelineId", "startEntityId"])
    .index("by_timeline_end_entity", ["timelineId", "endEntityId"])
    .index("by_timeline_duration_entity", ["timelineId", "durationEntityId"]),
  momentConstraints: defineTable({
    ownerId: v.id("users"),
    projectId: v.id("projects"),
    timelineId: v.id("timelines"),
    constraintId: v.string(),
    subjectEntityId: v.string(),
    relation: v.union(
      v.literal("before"),
      v.literal("after"),
      v.literal("at"),
      v.literal("atOrBefore"),
      v.literal("atOrAfter"),
    ),
    referenceEntityId: v.string(),
    offset: v.optional(momentDuration),
    provenance: v.object({
      kind: v.literal("authored"),
      source: v.optional(v.string()),
    }),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_owner_project_timeline_created_at", [
      "ownerId",
      "projectId",
      "timelineId",
      "createdAt",
    ])
    .index("by_owner_project_timeline_constraint_id", [
      "ownerId",
      "projectId",
      "timelineId",
      "constraintId",
    ])
    .index("by_project", ["projectId"])
    .index("by_timeline", ["timelineId"])
    .index("by_timeline_subject_entity", ["timelineId", "subjectEntityId"])
    .index("by_timeline_reference_entity", [
      "timelineId",
      "referenceEntityId",
    ]),
});
