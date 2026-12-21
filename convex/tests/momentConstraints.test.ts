/// <reference types="vite/client" />
import { registerCore, sessionIdentity } from "@convex-dev/auth/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, components, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import schema from "../schema";

const modules = import.meta.glob("../!(*.*.*)*.*s");
const page = { numItems: 10, cursor: null };

beforeEach(() => {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://test.convex.cloud");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("momentConstraints", () => {
  it("persists inline exact and bounded offsets and restricts their direction", async () => {
    const t = createTest();
    const { client, projectId, timelineId } = await createTimelineWithMoments(t);
    const [subject, reference] = (await client.query(api.moments.list, {
      projectId, timelineId, paginationOpts: page,
    })).page;
    const exactOffset = {
      kind: "exact" as const,
      expression: { components: [{ unit: "weeks" as const, value: 3 }] },
      provenance: { kind: "authored" as const },
    };
    const constraintId = await client.mutation(api.momentConstraints.create, {
      projectId, timelineId, subjectEntityId: subject!.entityId,
      relation: "before", referenceEntityId: reference!.entityId, offset: exactOffset,
    });
    let row = (await client.query(api.momentConstraints.list, {
      projectId, timelineId, paginationOpts: page,
    })).page.find((constraint) => constraint._id === constraintId)!;
    expect(row.offset).toEqual(exactOffset);
    const domainConstraintId = row.constraintId;

    const boundedOffset = {
      kind: "bounded" as const,
      bounds: {
        minimum: { expression: { components: [{ unit: "days" as const, value: 1 }] }, inclusive: true },
        maximum: { expression: { components: [{ unit: "days" as const, value: 6 }] }, inclusive: true },
      },
      provenance: { kind: "authored" as const },
    };
    await client.mutation(api.momentConstraints.update, {
      projectId, timelineId, constraintId: domainConstraintId, subjectEntityId: subject!.entityId,
      relation: "before", referenceEntityId: reference!.entityId, offset: boundedOffset,
    });
    await expect(client.mutation(api.momentConstraints.update, {
      projectId, timelineId, constraintId: domainConstraintId, subjectEntityId: subject!.entityId,
      relation: "at", referenceEntityId: reference!.entityId, offset: boundedOffset,
    })).rejects.toThrow("requires a before or after");
    await expect(client.mutation(api.momentConstraints.update, {
      projectId, timelineId, constraintId: domainConstraintId, subjectEntityId: subject!.entityId,
      relation: "at", referenceEntityId: reference!.entityId,
    })).rejects.toThrow("requires a before or after");
    await expect(client.mutation(api.momentConstraints.create, {
      projectId, timelineId, subjectEntityId: subject!.entityId,
      relation: "after", referenceEntityId: reference!.entityId,
      offset: { ...exactOffset, expression: { components: [{ unit: "days" as const, value: -1 }] } },
    })).rejects.toThrow("non-negative safe integer");
    await client.mutation(api.momentConstraints.update, {
      projectId, timelineId, constraintId: domainConstraintId, subjectEntityId: subject!.entityId,
      relation: "after", referenceEntityId: reference!.entityId, offset: null,
    });
    row = (await client.query(api.momentConstraints.list, {
      projectId, timelineId, paginationOpts: page,
    })).page.find((constraint) => constraint._id === constraintId)!;
    expect(row).toMatchObject({ relation: "after" });
    expect(row.offset).toBeUndefined();
  });

  it("requires authentication and isolates owner, project, and timeline scope", async () => {
    const t = createTest();
    const alice = await createAuthenticatedClient(t);
    const bob = await createAuthenticatedClient(t);
    const aliceProject = await alice.mutation(api.projects.create, {
      name: "Alice",
    });
    const aliceOtherProject = await alice.mutation(api.projects.create, {
      name: "Alice other",
    });
    const aliceTimeline = await alice.mutation(api.timelines.create, {
      projectId: aliceProject,
      name: "Alice timeline",
    });
    const [subject, reference] = await createMomentPair(
      alice,
      aliceProject,
      aliceTimeline,
    );
    const otherTimeline = await alice.mutation(api.timelines.create, {
      projectId: aliceOtherProject,
      name: "Other timeline",
    });
    const bobProject = await bob.mutation(api.projects.create, {
      name: "Bob",
    });
    const bobTimeline = await bob.mutation(api.timelines.create, {
      projectId: bobProject,
      name: "Bob timeline",
    });
    const args = {
      projectId: aliceProject,
      timelineId: aliceTimeline,
      subjectEntityId: subject.entityId,
      relation: "before" as const,
      referenceEntityId: reference.entityId,
    };

    await expect(
      t.query(api.momentConstraints.list, {
        projectId: aliceProject,
        timelineId: aliceTimeline,
        paginationOpts: page,
      }),
    ).rejects.toThrow("Unauthenticated.");
    await expect(t.mutation(api.momentConstraints.create, args)).rejects.toThrow(
      "Unauthenticated.",
    );
    await expect(
      bob.mutation(api.momentConstraints.create, args),
    ).rejects.toThrow("Project not found.");

    const constraintId = await alice.mutation(
      api.momentConstraints.create,
      args,
    );
    await expect(
      bob.mutation(api.momentConstraints.update, {
        ...args,
        constraintId,
      }),
    ).rejects.toThrow("Project not found.");
    await expect(
      bob.mutation(api.momentConstraints.remove, {
        projectId: aliceProject,
        timelineId: aliceTimeline,
        constraintId,
      }),
    ).rejects.toThrow("Project not found.");
    const constraint = (
      await alice.query(api.momentConstraints.list, {
        projectId: aliceProject,
        timelineId: aliceTimeline,
        paginationOpts: page,
      })
    ).page[0]!;
    const update = {
      ...args,
      constraintId: constraint.constraintId,
      relation: "atOrAfter" as const,
    };
    await expect(
      bob.mutation(api.momentConstraints.update, update),
    ).rejects.toThrow("Project not found.");
    await expect(
      bob.mutation(api.momentConstraints.remove, {
        projectId: aliceProject,
        timelineId: aliceTimeline,
        constraintId: constraint.constraintId,
      }),
    ).rejects.toThrow("Project not found.");
    await expect(
      alice.mutation(api.momentConstraints.update, {
        ...update,
        projectId: aliceOtherProject,
        timelineId: aliceTimeline,
      }),
    ).rejects.toThrow("Timeline not found.");
    await expect(
      alice.mutation(api.momentConstraints.remove, {
        projectId: aliceOtherProject,
        timelineId: aliceTimeline,
        constraintId: constraint.constraintId,
      }),
    ).rejects.toThrow("Timeline not found.");
    await expect(
      bob.query(api.momentConstraints.list, {
        projectId: aliceProject,
        timelineId: aliceTimeline,
        paginationOpts: page,
      }),
    ).rejects.toThrow("Project not found.");
    await expect(
      alice.query(api.momentConstraints.list, {
        projectId: aliceOtherProject,
        timelineId: aliceTimeline,
        paginationOpts: page,
      }),
    ).rejects.toThrow("Timeline not found.");
    await expect(
      alice.query(api.momentConstraints.list, {
        projectId: aliceOtherProject,
        timelineId: otherTimeline,
        paginationOpts: page,
      }),
    ).resolves.toMatchObject({ page: [] });
    await expect(
      bob.query(api.momentConstraints.list, {
        projectId: bobProject,
        timelineId: bobTimeline,
        paginationOpts: page,
      }),
    ).resolves.toMatchObject({ page: [] });
  });

  it("performs relation CRUD with stable IDs and independent assertions", async () => {
    const t = createTest();
    const { client, projectId, timelineId } =
      await createTimelineWithMoments(t);
    const [subject, reference] = (
      await client.query(api.moments.list, {
        projectId,
        timelineId,
        paginationOpts: page,
      })
    ).page;
    const base = {
      projectId,
      timelineId,
      subjectEntityId: subject!.entityId,
      referenceEntityId: reference!.entityId,
    };

    await client.mutation(api.momentConstraints.create, {
      ...base,
      relation: "before",
    });
    const secondRowId = await client.mutation(api.momentConstraints.create, {
      ...base,
      relation: "atOrBefore",
    });
    const initial = (
      await client.query(api.momentConstraints.list, {
        projectId,
        timelineId,
        paginationOpts: page,
      })
    ).page;
    expect(initial).toHaveLength(2);
    expect(initial.map(({ _id }) => _id)).toContain(secondRowId);
    expect(initial[0]?.constraintId).toMatch(/^[0-9a-f-]{36}$/);
    expect(initial[0]?.provenance).toEqual({ kind: "authored" });

    const edited = initial[0]!;
    await client.mutation(api.momentConstraints.update, {
      projectId,
      timelineId,
      constraintId: edited.constraintId,
      subjectEntityId: edited.referenceEntityId,
      relation: "after",
      referenceEntityId: edited.subjectEntityId,
    });
    const updated = (
      await client.query(api.momentConstraints.list, {
        projectId,
        timelineId,
        paginationOpts: page,
      })
    ).page;
    expect(updated.find(({ _id }) => _id === edited._id)).toMatchObject({
      constraintId: edited.constraintId,
      subjectEntityId: edited.referenceEntityId,
      relation: "after",
      referenceEntityId: edited.subjectEntityId,
      createdAt: edited.createdAt,
    });

    await client.mutation(api.momentConstraints.remove, {
      projectId,
      timelineId,
      constraintId: edited.constraintId,
    });
    expect(
      (
        await client.query(api.momentConstraints.list, {
          projectId,
          timelineId,
          paginationOpts: page,
        })
      ).page.map(({ _id }) => _id),
    ).toEqual([secondRowId]);
  });

  it("rejects invalid and cross-timeline entity references", async () => {
    const t = createTest();
    const { client, projectId, timelineId } =
      await createTimelineWithMoments(t);
    const [first] = (
      await client.query(api.moments.list, {
        projectId,
        timelineId,
        paginationOpts: page,
      })
    ).page;
    const otherTimeline = await client.mutation(api.timelines.create, {
      projectId,
      name: "Other",
    });
    const [foreign] = await createMomentPair(
      client,
      projectId,
      otherTimeline,
    );

    await expect(
      client.mutation(api.momentConstraints.create, {
        projectId,
        timelineId,
        subjectEntityId: " ",
        relation: "at",
        referenceEntityId: first!.entityId,
      }),
    ).rejects.toThrow("Entity IDs must not be empty.");
    await expect(
      client.mutation(api.momentConstraints.create, {
        projectId,
        timelineId,
        subjectEntityId: foreign.entityId,
        relation: "before",
        referenceEntityId: first!.entityId,
      }),
    ).rejects.toThrow("Subject Moment not found.");
    await expect(
      client.mutation(api.momentConstraints.create, {
        projectId,
        timelineId,
        subjectEntityId: first!.entityId,
        relation: "after",
        referenceEntityId: foreign.entityId,
      }),
    ).rejects.toThrow("Reference Moment not found.");
  });

  it("blocks deleting either Moment referenced by a constraint", async () => {
    const t = createTest();
    const { client, projectId, timelineId } =
      await createTimelineWithMoments(t);
    const [subject, reference] = (
      await client.query(api.moments.list, {
        projectId,
        timelineId,
        paginationOpts: page,
      })
    ).page;
    await client.mutation(api.momentConstraints.create, {
      projectId,
      timelineId,
      subjectEntityId: subject!.entityId,
      relation: "at",
      referenceEntityId: reference!.entityId,
    });

    for (const momentId of [subject!._id, reference!._id]) {
      await expect(
        client.mutation(api.moments.remove, {
          projectId,
          timelineId,
          momentId,
        }),
      ).rejects.toThrow(
        "Cannot remove Moment because it is referenced by a Moment constraint. Remove the constraint first.",
      );
    }
  });

  it("cascades more than 100 constraints before moments and parents", async () => {
    const t = createTest();
    const client = await createAuthenticatedClient(t);
    const projectId = await client.mutation(api.projects.create, {
      name: "Cascade",
    });
    const timelineIds = await Promise.all(
      ["One", "Two"].map((name) =>
        client.mutation(api.timelines.create, { projectId, name }),
      ),
    );
    const { momentIds, constraintIds } = await t.run(async (ctx) => {
      const project = await ctx.db.get(projectId);
      if (project === null) {
        throw new Error("Missing project.");
      }
      const momentIds = [];
      const constraintIds = [];
      for (const timelineId of timelineIds) {
        const first = await ctx.db.insert("moments", {
          ownerId: project.ownerId,
          projectId,
          timelineId,
          entityId: `first-${timelineId}`,
          assertionId: `first-assertion-${timelineId}`,
          name: "First",
          date: "2024-01-01",
          createdAt: 0,
          updatedAt: 0,
        });
        const second = await ctx.db.insert("moments", {
          ownerId: project.ownerId,
          projectId,
          timelineId,
          entityId: `second-${timelineId}`,
          assertionId: `second-assertion-${timelineId}`,
          name: "Second",
          date: "2024-01-02",
          createdAt: 0,
          updatedAt: 0,
        });
        momentIds.push(first, second);
        for (let index = 0; index < 101; index += 1) {
          constraintIds.push(
            await ctx.db.insert("momentConstraints", {
              ownerId: project.ownerId,
              projectId,
              timelineId,
              constraintId: `constraint-${timelineId}-${String(index)}`,
              subjectEntityId: `first-${timelineId}`,
              relation: "before",
              referenceEntityId: `second-${timelineId}`,
              provenance: { kind: "authored" },
              createdAt: index,
              updatedAt: index,
            }),
          );
        }
      }
      return { momentIds, constraintIds };
    });

    await client.mutation(api.timelines.remove, {
      timelineId: timelineIds[0]!,
    });
    await client.mutation(api.projects.remove, { projectId });

    for (const id of [...momentIds, ...constraintIds]) {
      await expect(t.run(async (ctx) => ctx.db.get(id))).resolves.toBeNull();
    }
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

async function createMomentPair(
  client: Awaited<ReturnType<typeof createAuthenticatedClient>>,
  projectId: Id<"projects">,
  timelineId: Id<"timelines">,
) {
  await Promise.all([
    client.mutation(api.moments.create, {
      projectId,
      timelineId,
      name: "First",
      date: "2024-01-01",
    }),
    client.mutation(api.moments.create, {
      projectId,
      timelineId,
      name: "Second",
      date: "2024-01-02",
    }),
  ]);
  const moments = (
    await client.query(api.moments.list, {
      projectId,
      timelineId,
      paginationOpts: page,
    })
  ).page;
  if (moments.length !== 2) {
    throw new Error("Missing moments.");
  }
  const first = moments[0];
  const second = moments[1];
  if (first === undefined || second === undefined) {
    throw new Error("Missing moments.");
  }
  return [first, second] as const;
}

async function createTimelineWithMoments(t: ReturnType<typeof createTest>) {
  const client = await createAuthenticatedClient(t);
  const projectId = await client.mutation(api.projects.create, {
    name: "Project",
  });
  const timelineId = await client.mutation(api.timelines.create, {
    projectId,
    name: "Timeline",
  });
  await createMomentPair(client, projectId, timelineId);
  return { client, projectId, timelineId };
}
