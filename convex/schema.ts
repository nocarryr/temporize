import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  users: defineTable({}),
  projects: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_owner_updated_at", ["ownerId", "updatedAt"]),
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
    entityId: v.string(),
    assertionId: v.string(),
    name: v.string(),
    date: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_owner_project_timeline_date", [
      "ownerId",
      "projectId",
      "timelineId",
      "date",
    ])
    .index("by_timeline", ["timelineId"]),
});
