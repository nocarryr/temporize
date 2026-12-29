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

describe("moments", () => {
  it("requires authentication and isolates owner, project, and timeline scope", async () => {
    const t = createTest();
    const alice = await createAuthenticatedClient(t);
    const bob = await createAuthenticatedClient(t);
    const aliceProject = await alice.mutation(api.projects.create, {
      name: "Alice project",
    });
    const aliceOtherProject = await alice.mutation(api.projects.create, {
      name: "Alice other",
    });
    const aliceTimeline = await alice.mutation(api.timelines.create, {
      projectId: aliceProject,
      name: "Alice timeline",
    });
    const otherTimeline = await alice.mutation(api.timelines.create, {
      projectId: aliceOtherProject,
      name: "Other timeline",
    });
    const bobProject = await bob.mutation(api.projects.create, {
      name: "Bob project",
    });
    const bobTimeline = await bob.mutation(api.timelines.create, {
      projectId: bobProject,
      name: "Bob timeline",
    });

    const args = {
      projectId: aliceProject,
      timelineId: aliceTimeline,
      name: "Founding",
      date: "2024-01-02",
    };
    await expect(
      t.query(api.moments.list, {
        projectId: aliceProject,
        timelineId: aliceTimeline,
        paginationOpts: page,
      }),
    ).rejects.toThrow("Unauthenticated.");
    await expect(t.mutation(api.moments.create, args)).rejects.toThrow(
      "Unauthenticated.",
    );

    const momentId = await alice.mutation(api.moments.create, args);
    await expect(
      bob.query(api.moments.list, {
        projectId: aliceProject,
        timelineId: aliceTimeline,
        paginationOpts: page,
      }),
    ).rejects.toThrow("Project not found.");
    await expect(
      bob.mutation(api.moments.remove, {
        projectId: aliceProject,
        timelineId: aliceTimeline,
        momentId,
      }),
    ).rejects.toThrow("Project not found.");
    await expect(
      bob.mutation(api.moments.update, {
        projectId: aliceProject,
        timelineId: aliceTimeline,
        momentId,
        name: "Stolen",
        date: "2024-01-03",
      }),
    ).rejects.toThrow("Project not found.");
    await expect(
      alice.query(api.moments.list, {
        projectId: aliceOtherProject,
        timelineId: aliceTimeline,
        paginationOpts: page,
      }),
    ).rejects.toThrow("Timeline not found.");
    await expect(
      alice.query(api.moments.list, {
        projectId: aliceOtherProject,
        timelineId: otherTimeline,
        paginationOpts: page,
      }),
    ).resolves.toMatchObject({ page: [] });
    await expect(
      bob.query(api.moments.list, {
        projectId: bobProject,
        timelineId: bobTimeline,
        paginationOpts: page,
      }),
    ).resolves.toMatchObject({ page: [] });
  });

  it("rejects invalid, impossible, and out-of-scope dates", async () => {
    const t = createTest();
    const { client, projectId, timelineId } = await createTimeline(t);
    const base = { projectId, timelineId, name: "Moment" };

    for (const date of [
      "2023-02-29",
      "2024-02-30",
      "2024-13-01",
      "2024-2-01",
      "2024-02-01T12:00:00",
    ]) {
      await expect(
        client.mutation(api.moments.create, { ...base, date }),
      ).rejects.toThrow("Invalid moment date");
    }

    const error: unknown = await client
      .mutation(api.moments.create, { ...base, date: "2023-02-29" })
      .catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(Error);
    if (!(error instanceof Error)) throw new Error("Expected an error.");
    expect(error.message).toContain("Invalid moment date");
    expect(error.cause).toBeInstanceOf(RangeError);
  });

  it("performs chronological CRUD while preserving domain IDs", async () => {
    const t = createTest();
    const { client, projectId, timelineId } = await createTimeline(t);
    const laterId = await client.mutation(api.moments.create, {
      projectId,
      timelineId,
      name: "Later",
      date: "2025-06-20",
    });
    const earlierId = await client.mutation(api.moments.create, {
      projectId,
      timelineId,
      name: "Earlier",
      date: "2024-06-20",
    });
    const initial = (
      await client.query(api.moments.list, {
        projectId,
        timelineId,
        paginationOpts: page,
      })
    ).page;

    expect(initial.map(({ _id }) => _id)).toEqual([earlierId, laterId]);
    expect(initial[0]).toMatchObject({
      name: "Earlier",
      date: "2024-06-20",
    });
    expect(initial[0]?.entityId).toMatch(/^[0-9a-f-]{36}$/);
    expect(initial[0]?.assertionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(initial[0]?.entityId).not.toBe(initial[0]?.assertionId);

    await expect(
      client.mutation(api.moments.update, {
        projectId,
        timelineId,
        momentId: earlierId,
        name: "Invalid update",
        date: "2025-02-29",
      }),
    ).rejects.toThrow("Invalid moment date");

    await client.mutation(api.moments.update, {
      projectId,
      timelineId,
      momentId: earlierId,
      name: "  First  ",
      date: "2026-01-01",
    });
    const updated = (
      await client.query(api.moments.list, {
        projectId,
        timelineId,
        paginationOpts: page,
      })
    ).page;
    expect(updated.map(({ _id }) => _id)).toEqual([laterId, earlierId]);
    const first = updated.find(({ _id }) => _id === earlierId);
    expect(first).toMatchObject({
      name: "First",
      date: "2026-01-01",
      entityId: initial[0]?.entityId,
      assertionId: initial[0]?.assertionId,
    });

    await client.mutation(api.moments.remove, {
      projectId,
      timelineId,
      momentId: laterId,
    });
    expect(
      (
        await client.query(api.moments.list, {
          projectId,
          timelineId,
          paginationOpts: page,
        })
      ).page,
    ).toMatchObject([{ _id: earlierId }]);
  });

  it("preserves the assertion identity when a Moment becomes unresolved and exact again", async () => {
    const t = createTest();
    const { client, projectId, timelineId } = await createTimeline(t);
    const momentId = await client.mutation(api.moments.create, {
      projectId, timelineId, name: "Unknown",
    });
    const list = async () => (await client.query(api.moments.list, {
      projectId, timelineId, paginationOpts: page,
    })).page[0]!;
    const initial = await list();
    expect(initial.date).toBeUndefined();
    expect(initial.specifications).toMatchObject([{ kind: "unresolved" }]);
    const assertionId = initial.specifications![0]!.id;

    await client.mutation(api.moments.update, {
      projectId, timelineId, momentId, name: "Known", date: "2024-02-29",
    });
    expect(await list()).toMatchObject({
      date: "2024-02-29",
      specifications: [{ id: assertionId, kind: "exact", value: "2024-02-29" }],
    });
    await client.mutation(api.moments.update, {
      projectId, timelineId, momentId, name: "Unknown again",
    });
    expect(await list()).toMatchObject({
      specifications: [{ id: assertionId, kind: "unresolved" }],
    });
    expect((await list()).date).toBeUndefined();
    const json = await client.query(api.projects.exportArchive, { projectId });
    expect(JSON.parse(json)).toMatchObject({
      version: 3,
      timelines: [{ moments: [{ specifications: [{ id: assertionId, kind: "unresolved" }] }] }],
    });
    const other = await createAuthenticatedClient(t);
    await expect(other.mutation(api.moments.rename, {
      projectId, timelineId, momentId, name: "Stolen",
    })).rejects.toThrow("Project not found.");
  });

  it("preserves legacy exact assertion provenance when its date is cleared", async () => {
    const t = createTest();
    const { client, projectId, timelineId } = await createTimeline(t);
    const momentId = await client.mutation(api.moments.create, {
      projectId, timelineId, name: "Legacy", date: "2024-01-01",
    });
    await t.run(async (ctx) => {
      await ctx.db.patch(momentId, { provenanceSource: "source" });
    });
    const before = (await client.query(api.moments.list, {
      projectId, timelineId, paginationOpts: page,
    })).page[0]!;
    await client.mutation(api.moments.update, {
      projectId, timelineId, momentId, name: "Legacy",
    });
    const after = (await client.query(api.moments.list, {
      projectId, timelineId, paginationOpts: page,
    })).page[0]!;
    expect(after.date).toBeUndefined();
    expect(after.specifications).toEqual([{
      kind: "unresolved",
      id: before.assertionId,
      provenance: { kind: "authored", source: "source" },
    }]);
  });

  it("edits a bound without losing its assertion and protects scoped references", async () => {
    const t = createTest();
    const { client, projectId, timelineId } = await createTimeline(t);
    const anchorId = await client.mutation(api.moments.create, {
      projectId, timelineId, name: "Anchor", date: "2024-01-01",
    });
    const targetId = await client.mutation(api.moments.create, {
      projectId, timelineId, name: "Target",
    });
    const moments = (await client.query(api.moments.list, {
      projectId, timelineId, paginationOpts: page,
    })).page;
    const anchor = moments.find((moment) => moment._id === anchorId)!;
    const target = moments.find((moment) => moment._id === targetId)!;
    const assertionId = target.specifications![0]!.id;
    const args = { projectId, timelineId, momentId: targetId, assertionId };
    const reference = {
      kind: "reference" as const,
      reference: { kind: "moment" as const, id: anchor.entityId },
      inclusive: false,
    };
    await client.mutation(api.moments.updateBound, {
      ...args,
      minimum: reference,
      maximum: { kind: "value", value: "2024-02-01", inclusive: true },
    });
    const listTarget = async () => (await client.query(api.moments.list, {
      projectId, timelineId, paginationOpts: page,
    })).page.find((moment) => moment._id === targetId)!;
    expect((await listTarget()).specifications).toEqual([{
      kind: "bounded", id: assertionId, provenance: { kind: "authored" },
      range: {
        minimum: reference,
        maximum: { kind: "value", value: "2024-02-01", inclusive: true },
      },
    }]);
    await expect(client.mutation(api.moments.remove, {
      projectId, timelineId, momentId: anchorId,
    })).rejects.toThrow("referenced by a Moment bound");
    const before = await listTarget();
    await expect(client.mutation(api.moments.updateBound, args)).rejects.toThrow("at least one endpoint");
    await expect(client.mutation(api.moments.updateBound, {
      ...args, minimum: { kind: "value", value: "2024-02-30", inclusive: true },
    })).rejects.toThrow("Invalid moment date");
    await expect(client.mutation(api.moments.updateBound, {
      ...args, minimum: { ...reference, reference: { kind: "moment", id: "missing" } },
    })).rejects.toThrow("Referenced Moment not found");
    const otherTimelineId = await client.mutation(api.timelines.create, {
      projectId, name: "Other timeline",
    });
    await client.mutation(api.moments.create, {
      projectId, timelineId: otherTimelineId, name: "Out of scope",
    });
    const otherMoment = (await client.query(api.moments.list, {
      projectId, timelineId: otherTimelineId, paginationOpts: page,
    })).page[0]!;
    await expect(client.mutation(api.moments.updateBound, {
      ...args, minimum: { ...reference, reference: { kind: "moment", id: otherMoment.entityId } },
    })).rejects.toThrow("Referenced Moment not found");
    await expect(client.mutation(api.moments.updateBound, {
      ...args, assertionId: "missing", minimum: reference,
    })).rejects.toThrow("Moment assertion not found");
    const other = await createAuthenticatedClient(t);
    await expect(other.mutation(api.moments.updateBound, {
      ...args, minimum: reference,
    })).rejects.toThrow("Project not found");
    expect(await listTarget()).toEqual(before);
    await client.mutation(api.moments.updateBound, {
      ...args, minimum: { kind: "value", value: "2024-01-02", inclusive: true },
    });
    expect((await listTarget()).specifications?.[0]).toMatchObject({
      kind: "bounded", id: assertionId,
      range: { minimum: { kind: "value", value: "2024-01-02", inclusive: true } },
    });
    await client.mutation(api.moments.updateBound, { ...args, minimum: reference });
    await client.mutation(api.moments.update, {
      projectId, timelineId, momentId: targetId, name: "Target", date: "2024-01-03",
    });
    expect(await listTarget()).toMatchObject({
      date: "2024-01-03",
      specifications: [{ kind: "exact", id: assertionId, value: "2024-01-03" }],
    });
    await client.mutation(api.moments.updateBound, { ...args, minimum: reference });
    await client.mutation(api.moments.update, {
      projectId, timelineId, momentId: targetId, name: "Target",
    });
    await client.mutation(api.moments.remove, {
      projectId, timelineId, momentId: anchorId,
    });
    expect((await listTarget()).specifications?.[0]).toMatchObject({
      kind: "unresolved", id: assertionId,
    });
  });

  it("atomically saves an editor name with a single exact or unresolved assertion", async () => {
    const t = createTest();
    const { client, projectId, timelineId } = await createTimeline(t);
    const momentId = await client.mutation(api.moments.create, {
      projectId,
      timelineId,
      name: "Draft",
    });
    const listMoment = async () =>
      (
        await client.query(api.moments.list, {
          projectId,
          timelineId,
          paginationOpts: page,
        })
      ).page[0]!;
    const assertionId = (await listMoment()).specifications![0]!.id;

    await client.mutation(api.moments.saveEditor, {
      projectId,
      timelineId,
      momentId,
      name: "  Rename only  ",
      changes: [],
    });
    expect(await listMoment()).toMatchObject({
      name: "Rename only",
      specifications: [{ id: assertionId, kind: "unresolved" }],
    });
    const other = await createAuthenticatedClient(t);
    await expect(
      other.mutation(api.moments.saveEditor, {
        projectId,
        timelineId,
        momentId,
        name: "Stolen",
        changes: [],
      }),
    ).rejects.toThrow("Project not found.");

    await client.mutation(api.moments.saveEditor, {
      projectId,
      timelineId,
      momentId,
      name: "Exact",
      changes: [{ kind: "exact", assertionId, date: "2024-02-29" }],
    });
    expect(await listMoment()).toMatchObject({
      name: "Exact",
      specifications: [
        { id: assertionId, kind: "exact", value: "2024-02-29" },
      ],
    });

    const exactDuration = {
      kind: "exact" as const,
      expression: { components: [{ unit: "days" as const, value: 3 }] },
      provenance: { kind: "authored" as const, source: "diary" },
    };
    await client.mutation(api.moments.saveEditor, {
      projectId, timelineId, momentId, name: "Exact", changes: [], duration: exactDuration,
    });
    expect(await listMoment()).toMatchObject({ duration: exactDuration });
    await expect(client.mutation(api.moments.saveEditor, {
      projectId, timelineId, momentId, name: "Invalid", changes: [],
      duration: { ...exactDuration, expression: { components: [{ unit: "days", value: 1.5 }] } },
    })).rejects.toThrow("safe integers");
    await client.mutation(api.moments.saveEditor, {
      projectId, timelineId, momentId, name: "Exact", changes: [], duration: null,
    });
    expect((await listMoment()).duration).toBeUndefined();

    const before = await listMoment();
    await expect(
      client.mutation(api.moments.saveEditor, {
        projectId,
        timelineId,
        momentId,
        name: "Must roll back",
        changes: [{ kind: "unresolved", assertionId: "missing" }],
      }),
    ).rejects.toThrow("Moment assertion not found");
    expect(await listMoment()).toEqual(before);

    await client.mutation(api.moments.saveEditor, {
      projectId,
      timelineId,
      momentId,
      name: "Unknown",
      changes: [{ kind: "unresolved", assertionId }],
    });
    const unresolved = await listMoment();
    expect(unresolved).toMatchObject({
      name: "Unknown",
      specifications: [{ id: assertionId, kind: "unresolved" }],
    });
    expect(unresolved.date).toBeUndefined();
  });

  it("applies multiple bounded editor changes sequentially and atomically", async () => {
    const t = createTest();
    const { client, projectId, timelineId } = await createTimeline(t);
    const anchorId = await client.mutation(api.moments.create, {
      projectId,
      timelineId,
      name: "Anchor",
      date: "2024-01-01",
    });
    const targetId = await client.mutation(api.moments.create, {
      projectId,
      timelineId,
      name: "Target",
    });
    const donorId = await client.mutation(api.moments.create, {
      projectId,
      timelineId,
      name: "Donor",
    });
    const moments = (
      await client.query(api.moments.list, {
        projectId,
        timelineId,
        paginationOpts: page,
      })
    ).page;
    const anchor = moments.find(({ _id }) => _id === anchorId)!;
    const target = moments.find(({ _id }) => _id === targetId)!;
    const donor = moments.find(({ _id }) => _id === donorId)!;
    const firstAssertionId = target.specifications![0]!.id;
    const secondAssertionId = donor.specifications![0]!.id;
    await t.run(async (ctx) => {
      await ctx.db.patch(targetId, {
        specifications: [
          {
            id: firstAssertionId,
            kind: "unresolved",
            provenance: { kind: "authored" },
          },
          {
            id: secondAssertionId,
            kind: "unresolved",
            provenance: { kind: "authored" },
          },
        ],
      });
    });

    const listTarget = async () =>
      (
        await client.query(api.moments.list, {
          projectId,
          timelineId,
          paginationOpts: page,
        })
      ).page.find(({ _id }) => _id === targetId)!;
    const before = await listTarget();
    const changes = [
      {
        kind: "bounded" as const,
        assertionId: firstAssertionId,
        minimum: {
          kind: "reference" as const,
          reference: { kind: "moment" as const, id: anchor.entityId },
          inclusive: true,
        },
      },
      {
        kind: "bounded" as const,
        assertionId: secondAssertionId,
        maximum: { kind: "value" as const, value: "2024-02-30", inclusive: false },
      },
    ];
    await expect(
      client.mutation(api.moments.saveEditor, {
        projectId,
        timelineId,
        momentId: targetId,
        name: "Must roll back",
        changes,
      }),
    ).rejects.toThrow("Invalid moment date");
    expect(await listTarget()).toEqual(before);
    expect(
      await t.run(async (ctx) =>
        ctx.db
          .query("momentReferences")
          .withIndex("by_timeline_source", (q) =>
            q
              .eq("timelineId", timelineId)
              .eq("sourceEntityId", target.entityId),
          )
          .collect(),
      ),
    ).toEqual([]);

    await client.mutation(api.moments.saveEditor, {
      projectId,
      timelineId,
      momentId: targetId,
      name: "Bounded target",
      changes: [
        changes[0]!,
        {
          ...changes[1]!,
          maximum: {
            kind: "value",
            value: "2024-02-29",
            inclusive: false,
          },
        },
      ],
    });
    const saved = await listTarget();
    expect(saved).toMatchObject({
      name: "Bounded target",
      specifications: [
        {
          id: firstAssertionId,
          kind: "bounded",
          range: { minimum: changes[0]!.minimum },
        },
        {
          id: secondAssertionId,
          kind: "bounded",
          range: {
            maximum: {
              kind: "value",
              value: "2024-02-29",
              inclusive: false,
            },
          },
        },
      ],
    });
    expect(saved.date).toBeUndefined();
    expect(
      await t.run(async (ctx) =>
        ctx.db
          .query("momentReferences")
          .withIndex("by_timeline_source", (q) =>
            q
              .eq("timelineId", timelineId)
              .eq("sourceEntityId", target.entityId),
          )
          .collect(),
      ),
    ).toMatchObject([{ targetEntityId: anchor.entityId }]);

    await expect(
      client.mutation(api.moments.saveEditor, {
        projectId,
        timelineId,
        momentId: targetId,
        name: "Rejected",
        changes: [changes[0]!, changes[0]!],
      }),
    ).rejects.toThrow("Duplicate Moment assertion");
    await expect(
      client.mutation(api.moments.saveEditor, {
        projectId,
        timelineId,
        momentId: targetId,
        name: "Rejected",
        changes: [{ kind: "exact", assertionId: firstAssertionId, date: "2024-03-01" }],
      }),
    ).rejects.toThrow("Cannot replace multiple Moment specifications");
    expect(await listTarget()).toEqual(saved);
  });

  it("cascades more than 100 moments through timeline and project removal", async () => {
    const t = createTest();
    const alice = await createAuthenticatedClient(t);
    const projectId = await alice.mutation(api.projects.create, {
      name: "Cascade project",
    });
    const timelineIds = await Promise.all(
      ["First", "Second"].map((name) =>
        alice.mutation(api.timelines.create, { projectId, name }),
      ),
    );
    const momentIds = await t.run(async (ctx) => {
      const ids = [];
      for (const timelineId of timelineIds) {
        const timeline = await ctx.db.get(timelineId);
        if (timeline === null) {
          throw new Error("Missing timeline.");
        }
        for (let index = 0; index < 101; index += 1) {
          ids.push(
            await ctx.db.insert("moments", {
              ownerId: timeline.ownerId,
              projectId,
              timelineId,
              entityId: `entity-${String(index)}`,
              assertionId: `assertion-${String(index)}`,
              name: `Moment ${String(index)}`,
              date: "2024-01-01",
              createdAt: 0,
              updatedAt: 0,
            }),
          );
        }
      }
      return ids;
    });

    await alice.mutation(api.timelines.remove, {
      timelineId: timelineIds[0]!,
    });
    await alice.mutation(api.projects.remove, { projectId });

    for (const momentId of momentIds) {
      await expect(t.run(async (ctx) => ctx.db.get(momentId))).resolves.toBeNull();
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

async function createTimeline(t: ReturnType<typeof createTest>) {
  const client = await createAuthenticatedClient(t);
  const projectId = await client.mutation(api.projects.create, {
    name: "Project",
  });
  const timelineId = await client.mutation(api.timelines.create, {
    projectId,
    name: "Timeline",
  });
  return { client, projectId, timelineId };
}
