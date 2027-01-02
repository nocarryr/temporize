/// <reference types="vite/client" />
import { registerCore, sessionIdentity } from "@convex-dev/auth/test";
import * as persistence from "@temporize/persistence";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, components, internal } from "../_generated/api";
import schema from "../schema";

const modules = import.meta.glob("../!(*.*.*)*.*s");
const paginationOpts = { numItems: 10, cursor: null };

beforeEach(() => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://test.convex.cloud");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("groups", () => {
  it("authenticates, validates names, and enforces project uniqueness", async () => {
    const t = createTest();
    const alice = await createAuthenticatedClient(t);
    const bob = await createAuthenticatedClient(t);
    const projectId = await alice.mutation(api.projects.create, { name: "Project" });

    await expect(
      t.query(api.groups.list, { projectId, paginationOpts }),
    ).rejects.toThrow("Unauthenticated.");
    await expect(
      t.mutation(api.groups.create, { projectId, name: "Group" }),
    ).rejects.toThrow("Unauthenticated.");

    await expect(
      alice.mutation(api.groups.create, { projectId, name: "   " }),
    ).rejects.toThrow("Group name cannot be empty.");
    await expect(
      alice.mutation(api.groups.create, { projectId, name: "x".repeat(101) }),
    ).rejects.toThrow("at most 100 characters");

    const groupId = await alice.mutation(api.groups.create, {
      projectId,
      name: "  Research  ",
    });
    const lowerCaseId = await alice.mutation(api.groups.create, {
      projectId,
      name: "research",
    });
    expect(lowerCaseId).not.toBe(groupId);
    await expect(
      alice.mutation(api.groups.create, { projectId, name: "Research" }),
    ).rejects.toThrow("already exists");
    expect(
      (await alice.query(api.groups.list, { projectId, paginationOpts })).page,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ _id: groupId, name: "Research" }),
        expect.objectContaining({ _id: lowerCaseId, name: "research" }),
      ]),
    );

    await expect(
      alice.mutation(api.groups.rename, {
        projectId,
        groupId,
        name: "research",
      }),
    ).rejects.toThrow("already exists");
    await alice.mutation(api.groups.rename, {
      projectId,
      groupId,
      name: "  Sources  ",
    });
    await expect(
      alice.mutation(api.groups.rename, {
        projectId,
        groupId,
        name: "Sources",
      }),
    ).resolves.toBeNull();
    expect(
      (await alice.query(api.groups.list, { projectId, paginationOpts })).page,
    ).toEqual(
      expect.arrayContaining([expect.objectContaining({ _id: groupId, name: "Sources" })]),
    );

    await expect(
      bob.query(api.groups.list, { projectId, paginationOpts }),
    ).rejects.toThrow("Project not found.");
    await expect(
      bob.mutation(api.groups.create, { projectId, name: "Stolen" }),
    ).rejects.toThrow("Project not found.");
    await expect(
      bob.mutation(api.groups.rename, {
        projectId,
        groupId,
        name: "Stolen",
      }),
    ).rejects.toThrow("Project not found.");
    await expect(
      bob.mutation(api.groups.remove, { projectId, groupId }),
    ).rejects.toThrow("Project not found.");

    await alice.mutation(api.groups.remove, { projectId, groupId });
    expect(
      (await alice.query(api.groups.list, { projectId, paginationOpts })).page,
    ).toEqual([expect.objectContaining({ _id: lowerCaseId })]);
  });

  it("assigns Moments and Durations only within an owned project", async () => {
    const t = createTest();
    const alice = await createAuthenticatedClient(t);
    const bob = await createAuthenticatedClient(t);
    const projectId = await alice.mutation(api.projects.create, { name: "One" });
    const otherProjectId = await alice.mutation(api.projects.create, { name: "Two" });
    const bobProjectId = await bob.mutation(api.projects.create, { name: "Bob" });
    const timelineId = await alice.mutation(api.timelines.create, {
      projectId,
      name: "First",
    });
    const otherTimelineId = await alice.mutation(api.timelines.create, {
      projectId,
      name: "Second",
    });
    const otherProjectTimelineId = await alice.mutation(api.timelines.create, {
      projectId: otherProjectId,
      name: "Other",
    });
    const groupId = await alice.mutation(api.groups.create, {
      projectId,
      name: "Group",
    });
    const otherGroupId = await alice.mutation(api.groups.create, {
      projectId: otherProjectId,
      name: "Other group",
    });
    const bobGroupId = await bob.mutation(api.groups.create, {
      projectId: bobProjectId,
      name: "Bob group",
    });
    const momentId = await alice.mutation(api.moments.create, {
      projectId,
      timelineId,
      name: "Moment",
      date: "2024-01-01",
    });
    const crossTimelineMomentId = await alice.mutation(api.moments.create, {
      projectId,
      timelineId: otherTimelineId,
      name: "Other moment",
      date: "2024-01-02",
    });
    const otherProjectMomentId = await alice.mutation(api.moments.create, {
      projectId: otherProjectId,
      timelineId: otherProjectTimelineId,
      name: "Outside",
      date: "2024-01-03",
    });
    const durationId = await alice.mutation(api.durations.create, {
      projectId,
      timelineId,
      name: "Duration",
      components: [{ unit: "days", value: 1 }],
    });
    const crossTimelineDurationId = await alice.mutation(api.durations.createUnresolved, {
      projectId,
      timelineId: otherTimelineId,
      name: "Other duration",
    });
    const otherProjectDurationId = await alice.mutation(api.durations.createUnresolved, {
      projectId: otherProjectId,
      timelineId: otherProjectTimelineId,
      name: "Outside duration",
    });

    await expect(
      alice.mutation(api.groups.assignMoment, {
        projectId,
        momentId,
        groupId: otherGroupId,
      }),
    ).rejects.toThrow("Group not found.");
    await expect(
      alice.mutation(api.groups.assignDuration, {
        projectId,
        durationId,
        groupId: bobGroupId,
      }),
    ).rejects.toThrow("Group not found.");
    await expect(
      alice.mutation(api.groups.assignMoment, {
        projectId,
        momentId: otherProjectMomentId,
        groupId,
      }),
    ).rejects.toThrow("Moment not found.");
    await expect(
      alice.mutation(api.groups.assignDuration, {
        projectId,
        durationId: otherProjectDurationId,
        groupId,
      }),
    ).rejects.toThrow("Duration not found.");
    await expect(
      bob.mutation(api.groups.assignMoment, {
        projectId,
        momentId,
        groupId,
      }),
    ).rejects.toThrow("Project not found.");

    for (const id of [momentId, crossTimelineMomentId]) {
      await alice.mutation(api.groups.assignMoment, { projectId, momentId: id, groupId });
    }
    for (const id of [durationId, crossTimelineDurationId]) {
      await alice.mutation(api.groups.assignDuration, {
        projectId,
        durationId: id,
        groupId,
      });
    }
    expect(
      (await alice.query(api.moments.list, {
        projectId,
        timelineId,
        paginationOpts,
      })).page[0],
    ).toMatchObject({ _id: momentId, groupId });
    expect(
      (await alice.query(api.durations.list, {
        projectId,
        timelineId: otherTimelineId,
        paginationOpts,
      })).page[0],
    ).toMatchObject({ _id: crossTimelineDurationId, groupId });

    await alice.mutation(api.groups.assignMoment, {
      projectId,
      momentId,
      groupId: null,
    });
    await alice.mutation(api.groups.assignDuration, {
      projectId,
      durationId,
      groupId: null,
    });
    expect((await t.run(async (ctx) => ctx.db.get(momentId)))?.groupId).toBeUndefined();
    expect((await t.run(async (ctx) => ctx.db.get(durationId)))?.groupId).toBeUndefined();
  });

  it("deletes groups atomically while retaining assigned entities", async () => {
    const t = createTest();
    const alice = await createAuthenticatedClient(t);
    const projectId = await alice.mutation(api.projects.create, { name: "Project" });
    const timelineA = await alice.mutation(api.timelines.create, {
      projectId,
      name: "A",
    });
    const timelineB = await alice.mutation(api.timelines.create, {
      projectId,
      name: "B",
    });
    const groupId = await alice.mutation(api.groups.create, {
      projectId,
      name: "Large group",
    });
    const { momentIds, durationIds } = await t.run(async (ctx) => {
      const project = await ctx.db.get(projectId);
      if (project === null) throw new Error("Project not found.");
      const moments = [];
      const durations = [];
      for (let index = 0; index < 101; index += 1) {
        const timelineId = index % 2 === 0 ? timelineA : timelineB;
        moments.push(
          await ctx.db.insert("moments", {
            ownerId: project.ownerId,
            projectId,
            timelineId,
            groupId,
            entityId: `moment-${index}`,
            name: `Moment ${index}`,
            specifications: [{
              id: `assertion-${index}`,
              kind: "unresolved",
              provenance: { kind: "authored" },
            }],
            createdAt: 0,
            updatedAt: 0,
          }),
        );
        durations.push(
          await ctx.db.insert("durations", {
            ownerId: project.ownerId,
            projectId,
            timelineId,
            groupId,
            entityId: `duration-${index}`,
            name: `Duration ${index}`,
            unresolved: true,
            provenance: { kind: "authored" },
            createdAt: 0,
            updatedAt: 0,
          }),
        );
      }
      return { momentIds: moments, durationIds: durations };
    });

    const deletionTime = Date.now() + 1_000;
    vi.spyOn(Date, "now").mockReturnValue(deletionTime);
    await alice.mutation(api.groups.remove, { projectId, groupId });

    expect(await t.run(async (ctx) => ctx.db.get(groupId))).toBeNull();
    const remaining = await t.run(async (ctx) =>
      Promise.all([...momentIds, ...durationIds].map((id) => ctx.db.get(id))),
    );
    expect(remaining).toHaveLength(202);
    expect(remaining.every((document) => document !== null && document.groupId === undefined)).toBe(true);
    expect(remaining.every((document) => document?.updatedAt === deletionTime)).toBe(true);
    expect(
      await t.run(async (ctx) =>
        ctx.db.query("moments").withIndex("by_group", (q) => q.eq("groupId", groupId)).take(1),
      ),
    ).toEqual([]);
    expect(
      await t.run(async (ctx) =>
        ctx.db.query("durations").withIndex("by_group", (q) => q.eq("groupId", groupId)).take(1),
      ),
    ).toEqual([]);
  });

  it("removes all groups during project cascade", async () => {
    const t = createTest();
    const alice = await createAuthenticatedClient(t);
    const projectId = await alice.mutation(api.projects.create, { name: "Project" });
    const timelineId = await alice.mutation(api.timelines.create, { projectId, name: "Timeline" });
    const { groupIds, momentId, durationId } = await t.run(async (ctx) => {
      const project = await ctx.db.get(projectId);
      if (project === null) throw new Error("Project not found.");
      const ids = [];
      for (let index = 0; index < 101; index += 1) {
        ids.push(
          await ctx.db.insert("groups", {
            ownerId: project.ownerId,
            projectId,
            name: `Group ${index}`,
            createdAt: 0,
            updatedAt: 0,
          }),
        );
      }
      const groupId = ids[0];
      if (groupId === undefined) throw new Error("Missing seed group.");
      const momentId = await ctx.db.insert("moments", {
        ownerId: project.ownerId,
        projectId,
        timelineId,
        groupId,
        entityId: "moment",
        name: "Moment",
        createdAt: 0,
        updatedAt: 0,
      });
      const durationId = await ctx.db.insert("durations", {
        ownerId: project.ownerId,
        projectId,
        timelineId,
        groupId,
        entityId: "duration",
        name: "Duration",
        unresolved: true,
        provenance: { kind: "authored" },
        createdAt: 0,
        updatedAt: 0,
      });
      return { groupIds: ids, momentId, durationId };
    });

    const validateDuration = vi.spyOn(persistence, "validateStoredDuration");
    await alice.mutation(api.projects.remove, { projectId });

    expect(validateDuration).not.toHaveBeenCalled();
    expect(await t.run(async (ctx) => ctx.db.get(timelineId))).toBeNull();
    expect(await t.run(async (ctx) => ctx.db.get(momentId))).toBeNull();
    expect(await t.run(async (ctx) => ctx.db.get(durationId))).toBeNull();
    expect(
      await t.run(async (ctx) => Promise.all(groupIds.map((id) => ctx.db.get(id)))),
    ).toEqual(groupIds.map(() => null));
  });
});

function createTest() {
  const t = convexTest(schema, modules);
  registerCore(t);
  return t;
}

async function createAuthenticatedClient(t: ReturnType<typeof createTest>) {
  const userId = await t.mutation(internal.users.createUser, {
    method: { name: "usernamePassword", profile: {} },
  });
  const tokens = await t.mutation(
    components.auth.public._internal_dangerous_signIn,
    {
      claims: { method: "usernamePassword", profile: {} },
      componentPath: "authPassword",
      userId,
      accessTokenTtlSeconds: 60,
      refreshInactivityTimeoutSeconds: 30 * 24 * 60 * 60,
      sessionMaxLifetimeSeconds: 365 * 24 * 60 * 60,
    },
  );
  return t.withIdentity(sessionIdentity(tokens));
}
