/// <reference types="vite/client" />
import { registerCore, sessionIdentity } from "@convex-dev/auth/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, components, internal } from "../_generated/api";
import schema from "../schema";

const modules = import.meta.glob("../!(*.*.*)*.*s");
const page = { numItems: 10, cursor: null };

beforeEach(() => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://test.convex.cloud");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("timelines", () => {
  it("authenticates and performs timeline CRUD", async () => {
    const t = createTest();
    const projectId = await t.run(async (ctx) =>
      ctx.db.insert("projects", {
        ownerId: await ctx.db.insert("users", {}),
        name: "Seed",
        createdAt: 0,
        updatedAt: 0,
      }),
    );
    const seedTimelineId = await t.run(async (ctx) => {
      const project = await ctx.db.get(projectId);
      if (project === null) {
        throw new Error("Missing seed project.");
      }
      return await ctx.db.insert("timelines", {
        ownerId: project.ownerId,
        projectId,
        name: "Seed",
        createdAt: 0,
        updatedAt: 0,
      });
    });

    await expect(
      t.query(api.timelines.list, { projectId, paginationOpts: page }),
    ).rejects.toThrow("Unauthenticated.");
    await expect(
      t.mutation(api.timelines.create, { projectId, name: "Main" }),
    ).rejects.toThrow("Unauthenticated.");
    await expect(
      t.mutation(api.timelines.rename, {
        timelineId: seedTimelineId,
        name: "Renamed",
      }),
    ).rejects.toThrow("Unauthenticated.");
    await expect(
      t.mutation(api.timelines.remove, { timelineId: seedTimelineId }),
    ).rejects.toThrow("Unauthenticated.");

    const alice = await createAuthenticatedClient(t);
    const ownedProjectId = await alice.mutation(api.projects.create, {
      name: "Owned",
    });
    await expect(
      alice.mutation(api.timelines.create, {
        projectId: ownedProjectId,
        name: "  ",
      }),
    ).rejects.toThrow("Timeline name cannot be empty.");

    const timelineId = await alice.mutation(api.timelines.create, {
      projectId: ownedProjectId,
      name: "  Main timeline  ",
    });
    expect(
      (
        await alice.query(api.timelines.list, {
          projectId: ownedProjectId,
          paginationOpts: page,
        })
      ).page,
    ).toMatchObject([{ _id: timelineId, name: "Main timeline" }]);

    await alice.mutation(api.timelines.rename, {
      timelineId,
      name: "Renamed timeline",
    });
    expect(
      (
        await alice.query(api.timelines.list, {
          projectId: ownedProjectId,
          paginationOpts: page,
        })
      ).page,
    ).toMatchObject([{ _id: timelineId, name: "Renamed timeline" }]);

    await alice.mutation(api.timelines.remove, { timelineId });
    expect(
      (
        await alice.query(api.timelines.list, {
          projectId: ownedProjectId,
          paginationOpts: page,
        })
      ).page,
    ).toEqual([]);
  });

  it("isolates timelines across owners and projects", async () => {
    const t = createTest();
    const alice = await createAuthenticatedClient(t);
    const bob = await createAuthenticatedClient(t);
    const aliceProject = await alice.mutation(api.projects.create, {
      name: "Alice one",
    });
    const aliceOtherProject = await alice.mutation(api.projects.create, {
      name: "Alice two",
    });
    const bobProject = await bob.mutation(api.projects.create, {
      name: "Bob",
    });
    const aliceTimeline = await alice.mutation(api.timelines.create, {
      projectId: aliceProject,
      name: "Alice timeline",
    });
    const otherTimeline = await alice.mutation(api.timelines.create, {
      projectId: aliceOtherProject,
      name: "Other project",
    });
    await bob.mutation(api.timelines.create, {
      projectId: bobProject,
      name: "Bob timeline",
    });

    expect(
      (
        await alice.query(api.timelines.list, {
          projectId: aliceProject,
          paginationOpts: page,
        })
      ).page,
    ).toMatchObject([{ _id: aliceTimeline }]);
    expect(
      (
        await alice.query(api.timelines.list, {
          projectId: aliceOtherProject,
          paginationOpts: page,
        })
      ).page,
    ).toMatchObject([{ _id: otherTimeline }]);

    await expect(
      bob.query(api.timelines.list, {
        projectId: aliceProject,
        paginationOpts: page,
      }),
    ).rejects.toThrow("Project not found.");
    await expect(
      bob.mutation(api.timelines.create, {
        projectId: aliceProject,
        name: "Stolen",
      }),
    ).rejects.toThrow("Project not found.");
    await expect(
      bob.mutation(api.timelines.rename, {
        timelineId: aliceTimeline,
        name: "Stolen",
      }),
    ).rejects.toThrow("Timeline not found.");
    await expect(
      bob.mutation(api.timelines.remove, { timelineId: aliceTimeline }),
    ).rejects.toThrow("Timeline not found.");
  });

  it("removes child timelines when a project is removed", async () => {
    const t = createTest();
    const alice = await createAuthenticatedClient(t);
    const projectId = await alice.mutation(api.projects.create, {
      name: "Project",
    });
    const timelineIds = await t.run(async (ctx) => {
      const project = await ctx.db.get(projectId);
      if (project === null) {
        throw new Error("Missing seed project.");
      }
      const ids = [];
      for (let index = 0; index < 101; index += 1) {
        ids.push(
          await ctx.db.insert("timelines", {
            ownerId: project.ownerId,
            projectId,
            name: `Timeline ${index}`,
            createdAt: 0,
            updatedAt: 0,
          }),
        );
      }
      return ids;
    });

    await alice.mutation(api.projects.remove, { projectId });

    for (const timelineId of timelineIds) {
      await expect(
        t.run(async (ctx) => ctx.db.get(timelineId)),
      ).resolves.toBeNull();
    }
    await expect(
      alice.query(api.timelines.list, {
        projectId,
        paginationOpts: page,
      }),
    ).rejects.toThrow("Project not found.");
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
