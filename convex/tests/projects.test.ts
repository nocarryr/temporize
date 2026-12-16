/// <reference types="vite/client" />
import { registerCore, sessionIdentity } from "@convex-dev/auth/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, components, internal } from "../_generated/api";
import schema from "../schema";

const modules = import.meta.glob("../!(*.*.*)*.*s");

beforeEach(() => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://test.convex.cloud");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("projects", () => {
  it("requires authentication for project access", async () => {
    const t = createTest();

    await expect(
      t.query(api.projects.list, {
        paginationOpts: { numItems: 10, cursor: null },
      }),
    ).rejects.toThrow("Unauthenticated.");
    await expect(
      t.mutation(api.projects.create, { name: "Private project" }),
    ).rejects.toThrow("Unauthenticated.");
  });

  it("limits project access to its owner and validates project names", async () => {
    const t = createTest();
    const alice = await createAuthenticatedClient(t);
    const bob = await createAuthenticatedClient(t);

    await expect(alice.mutation(api.projects.create, { name: "  " })).rejects
      .toThrow("Project name cannot be empty.");

    const projectId = await alice.mutation(api.projects.create, {
      name: "  Alice's project  ",
    });
    expect(
      (
        await alice.query(api.projects.list, {
          paginationOpts: { numItems: 10, cursor: null },
        })
      ).page,
    ).toMatchObject([{ _id: projectId, name: "Alice's project" }]);
    expect(
      (
        await bob.query(api.projects.list, {
          paginationOpts: { numItems: 10, cursor: null },
        })
      ).page,
    ).toEqual([]);

    await expect(
      bob.mutation(api.projects.rename, { projectId, name: "Stolen" }),
    ).rejects.toThrow("Project not found.");
    await expect(
      bob.mutation(api.projects.remove, { projectId }),
    ).rejects.toThrow("Project not found.");

    await alice.mutation(api.projects.rename, {
      projectId,
      name: "Renamed project",
    });
    expect(
      (
        await alice.query(api.projects.list, {
          paginationOpts: { numItems: 10, cursor: null },
        })
      ).page,
    ).toMatchObject([{ _id: projectId, name: "Renamed project" }]);

    await alice.mutation(api.projects.remove, { projectId });
    expect(
      (
        await alice.query(api.projects.list, {
          paginationOpts: { numItems: 10, cursor: null },
        })
      ).page,
    ).toEqual([]);
  });

  it("exports a portable project and imports a new owner-scoped copy", async () => {
    const t = createTest();
    const alice = await createAuthenticatedClient(t);
    const bob = await createAuthenticatedClient(t);
    const projectId = await alice.mutation(api.projects.create, {
      name: "Portable project",
    });
    const timelineId = await alice.mutation(api.timelines.create, {
      projectId,
      name: "First timeline",
    });
    const firstMomentId = await alice.mutation(api.moments.create, {
      projectId,
      timelineId,
      name: "Beginning",
      date: "2024-01-01",
    });
    await alice.mutation(api.moments.create, {
      projectId,
      timelineId,
      name: "End",
      date: "2024-12-31",
    });
    await t.run(async (ctx) => {
      await ctx.db.patch(firstMomentId, { provenanceSource: "planning" });
    });
    const sourceMoments = (
      await alice.query(api.moments.list, {
        projectId,
        timelineId,
        paginationOpts: { numItems: 10, cursor: null },
      })
    ).page;
    await alice.mutation(api.momentConstraints.create, {
      projectId,
      timelineId,
      subjectEntityId: sourceMoments[0]!.entityId,
      relation: "before",
      referenceEntityId: sourceMoments[1]!.entityId,
    });
    const sourceConstraintId = (
      await alice.query(api.momentConstraints.list, {
        projectId,
        timelineId,
        paginationOpts: { numItems: 10, cursor: null },
      })
    ).page[0]!.constraintId;

    await expect(
      t.mutation(api.projects.importArchive, { json: "{}" }),
    ).rejects.toThrow("Unauthenticated.");
    await expect(
      t.query(api.projects.exportArchive, { projectId }),
    ).rejects.toThrow("Unauthenticated.");

    const json = await alice.query(api.projects.exportArchive, { projectId });
    expect(json).not.toContain('"_id"');
    expect(json).not.toContain('"ownerId"');
    await expect(
      bob.query(api.projects.exportArchive, { projectId }),
    ).rejects.toThrow("Project not found.");

    const importedProjectId = await bob.mutation(
      api.projects.importArchive,
      { json },
    );
    expect(importedProjectId).not.toBe(projectId);
    const importedProject = (
      await bob.query(api.projects.list, {
        paginationOpts: { numItems: 10, cursor: null },
      })
    ).page[0];
    expect(importedProject).toMatchObject({
      _id: importedProjectId,
      name: "Portable project",
    });

    const importedTimeline = (
      await bob.query(api.timelines.list, {
        projectId: importedProjectId,
        paginationOpts: { numItems: 10, cursor: null },
      })
    ).page[0];
    expect(importedTimeline).toMatchObject({ name: "First timeline" });
    const importedMoments = (
      await bob.query(api.moments.list, {
        projectId: importedProjectId,
        timelineId: importedTimeline!._id,
        paginationOpts: { numItems: 10, cursor: null },
      })
    ).page;
    expect(importedMoments.map(({ entityId }) => entityId)).toEqual(
      sourceMoments.map(({ entityId }) => entityId),
    );
    expect(importedMoments.map(({ assertionId }) => assertionId)).toEqual(
      sourceMoments.map(({ assertionId }) => assertionId),
    );
    expect(importedMoments[0]?.provenanceSource).toBe("planning");

    const importedConstraints = (
      await bob.query(api.momentConstraints.list, {
        projectId: importedProjectId,
        timelineId: importedTimeline!._id,
        paginationOpts: { numItems: 10, cursor: null },
      })
    ).page;
    expect(importedConstraints).toHaveLength(1);
    expect(importedConstraints[0]).toMatchObject({
      constraintId: sourceConstraintId,
      relation: "before",
      provenance: { kind: "authored" },
    });
    expect(
      await bob.query(api.projects.exportArchive, {
        projectId: importedProjectId,
      }),
    ).toBe(json);
    await expect(
      alice.query(api.timelines.list, {
        projectId: importedProjectId,
        paginationOpts: { numItems: 10, cursor: null },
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
  // Avoid the Argon2 WASM runtime so these tests focus on project ownership.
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
