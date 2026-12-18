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

describe("calendar durations", () => {
  it("renames each Duration type without changing its specification", async () => {
    const t = convexTest(schema, modules);
    registerCore(t);
    const alice = await createAuthenticatedClient(t);
    const bob = await createAuthenticatedClient(t);
    const projectId = await alice.mutation(api.projects.create, { name: "Project" });
    const timelineId = await alice.mutation(api.timelines.create, { projectId, name: "Timeline" });
    const args = { projectId, timelineId, name: "Original" };
    const ids = [
      await alice.mutation(api.durations.create, {
        ...args, components: [{ unit: "days", value: 3 }],
      }),
      await alice.mutation(api.durations.createBounded, {
        ...args, bounds: { minimum: {
          expression: { components: [{ unit: "months", value: 1 }] }, inclusive: true,
        } },
      }),
      await alice.mutation(api.durations.createUnresolved, args),
    ];
    for (const durationId of ids) {
      const before = await t.run(async (ctx) => ctx.db.get(durationId));
      await expect(bob.mutation(api.durations.rename, {
        ...args, durationId, name: "Unauthorized",
      })).rejects.toThrow("Project not found.");
      await expect(alice.mutation(api.durations.rename, {
        ...args, durationId, name: "  ",
      })).rejects.toThrow("Duration name");
      await alice.mutation(api.durations.rename, {
        ...args, durationId, name: " Renamed ",
      });
      const after = await t.run(async (ctx) => ctx.db.get(durationId));
      expect(after?.name).toBe("Renamed");
      expect({ ...after, name: before?.name, updatedAt: before?.updatedAt }).toEqual(before);
    }
    await t.run(async (ctx) => ctx.db.patch(ids[0]!, {
      bounds: {
        minimum: {
          expression: { components: [{ unit: "days", value: 1 }] }, inclusive: true,
        },
      },
    }));
    await expect(alice.mutation(api.durations.rename, {
      ...args, durationId: ids[0]!, name: "Invalid",
    })).rejects.toThrow("exactly one specification");
  });

  it("updates a bounded Duration name without overwriting its bounds", async () => {
    const t = convexTest(schema, modules);
    registerCore(t);
    const alice = await createAuthenticatedClient(t);
    const projectId = await alice.mutation(api.projects.create, { name: "Project" });
    const timelineId = await alice.mutation(api.timelines.create, { projectId, name: "Timeline" });
    const bounds = {
      minimum: {
        expression: { components: [{ unit: "months" as const, value: 1 }] },
        inclusive: true,
      },
    };
    const boundedId = await alice.mutation(api.durations.createBounded, {
      projectId, timelineId, name: "Bounded", bounds,
    });
    const updatedBounds = {
      maximum: {
        expression: { components: [{ unit: "days" as const, value: 20 }] },
        inclusive: false,
      },
    };
    await t.run(async (ctx) => ctx.db.patch(boundedId, { bounds: updatedBounds }));

    await alice.mutation(api.durations.updateBounded, {
      projectId, timelineId, durationId: boundedId, name: "Renamed bounded",
    });
    expect(await t.run(async (ctx) => ctx.db.get(boundedId))).toMatchObject({
      name: "Renamed bounded", bounds: updatedBounds,
    });
  });

  it("creates, renames, and explicitly converts unresolved Durations", async () => {
    const t = convexTest(schema, modules);
    registerCore(t);
    const alice = await createAuthenticatedClient(t);
    const bob = await createAuthenticatedClient(t);
    const projectId = await alice.mutation(api.projects.create, { name: "Project" });
    const timelineId = await alice.mutation(api.timelines.create, { projectId, name: "Timeline" });
    const args = { projectId, timelineId, name: "Unknown" };
    await expect(bob.mutation(api.durations.createUnresolved, args)).rejects.toThrow("Project not found.");
    const durationId = await alice.mutation(api.durations.createUnresolved, args);
    const original = await t.run(async (ctx) => ctx.db.get(durationId));
    expect(original).toMatchObject({ name: "Unknown", unresolved: true, provenance: { kind: "authored" } });
    expect(original?.components).toBeUndefined();
    expect(original?.bounds).toBeUndefined();
    const archive: unknown = JSON.parse(await alice.query(api.projects.exportArchive, { projectId }));
    expect(archive).toMatchObject({
      version: 5, timelines: [{ durations: [{ name: "Unknown", unresolved: true }] }],
    });
    await expect(bob.mutation(api.durations.updateUnresolved, {
      ...args, durationId, name: "Stolen",
    })).rejects.toThrow("Project not found.");
    await alice.mutation(api.durations.updateUnresolved, { ...args, durationId, name: "Renamed" });
    await expect(bob.mutation(api.durations.convert, {
      projectId, timelineId, durationId, specification: { kind: "unresolved" },
    })).rejects.toThrow("Project not found.");
    await expect(alice.mutation(api.durations.convert, {
      projectId, timelineId, durationId, specification: { kind: "unresolved" },
    })).rejects.toThrow("already unresolved");
    const exact = { kind: "exact" as const, components: [{ unit: "days" as const, value: 3 }] };
    await alice.mutation(api.durations.convert, { projectId, timelineId, durationId, specification: exact });
    let updated = await t.run(async (ctx) => ctx.db.get(durationId));
    expect(updated).toMatchObject({ entityId: original!.entityId, name: "Renamed", components: exact.components });
    expect(updated?.unresolved).toBeUndefined();
    await alice.mutation(api.durations.convert, {
      projectId, timelineId, durationId, specification: { kind: "unresolved" },
    });
    updated = await t.run(async (ctx) => ctx.db.get(durationId));
    expect(updated).toMatchObject({ entityId: original!.entityId, name: "Renamed", unresolved: true });
    expect(updated?.components).toBeUndefined();
  });

  it("explicitly converts referenced Durations while preserving identity and provenance", async () => {
    const t = convexTest(schema, modules);
    registerCore(t);
    const alice = await createAuthenticatedClient(t);
    const bob = await createAuthenticatedClient(t);
    const projectId = await alice.mutation(api.projects.create, { name: "Project" });
    const timelineId = await alice.mutation(api.timelines.create, { projectId, name: "Timeline" });
    const momentId = await alice.mutation(api.moments.create, {
      projectId, timelineId, name: "Moment", date: "2024-01-01",
    });
    const durationId = await alice.mutation(api.durations.create, {
      projectId, timelineId, name: "Duration", components: [{ unit: "days", value: 1 }],
    });
    const initial = await t.run(async (ctx) => {
      await ctx.db.patch(durationId, { provenance: { kind: "authored", source: "notes" } });
      return { duration: await ctx.db.get(durationId), moment: await ctx.db.get(momentId) };
    });
    const constraintId = await alice.mutation(api.durations.createConstraint, {
      projectId, timelineId, startEntityId: initial.moment!.entityId,
      endEntityId: initial.moment!.entityId, durationEntityId: initial.duration!.entityId,
    });
    const bounded = {
      kind: "bounded" as const,
      bounds: { minimum: {
        expression: { components: [{ unit: "months" as const, value: 1 }] }, inclusive: false,
      } },
    };
    const args = { projectId, timelineId, durationId, specification: bounded };
    await expect(bob.mutation(api.durations.convert, args)).rejects.toThrow("Project not found.");
    await alice.mutation(api.durations.convert, args);
    let updated = await t.run(async (ctx) => ctx.db.get(durationId));
    expect(updated).toMatchObject({
      entityId: initial.duration!.entityId, provenance: { kind: "authored", source: "notes" },
      bounds: bounded.bounds,
    });
    expect(updated?.components).toBeUndefined();
    expect((await t.run(async (ctx) => ctx.db.get(constraintId)))?.durationEntityId)
      .toBe(initial.duration!.entityId);
    await expect(alice.mutation(api.durations.convert, args)).rejects.toThrow("already bounded");
    const exact = { kind: "exact" as const, components: [{ unit: "days" as const, value: 2 }] };
    await expect(alice.mutation(api.durations.convert, {
      ...args, specification: { kind: "exact", components: [] },
    })).rejects.toThrow("at least one component");
    expect(await t.run(async (ctx) => ctx.db.get(durationId))).toEqual(updated);
    await alice.mutation(api.durations.convert, { ...args, specification: exact });
    updated = await t.run(async (ctx) => ctx.db.get(durationId));
    expect(updated).toMatchObject({ entityId: initial.duration!.entityId, components: exact.components });
    expect(updated?.bounds).toBeUndefined();
    expect(updated?.provenance).toEqual({ kind: "authored", source: "notes" });
  });

  it("persists and updates bounded durations without allowing accidental conversion", async () => {
    const t = convexTest(schema, modules);
    registerCore(t);
    const alice = await createAuthenticatedClient(t);
    const bob = await createAuthenticatedClient(t);
    const projectId = await alice.mutation(api.projects.create, { name: "Project" });
    const timelineId = await alice.mutation(api.timelines.create, { projectId, name: "Timeline" });
    const minimum = {
      expression: { components: [{ unit: "months" as const, value: 1 }] },
      inclusive: false,
    };
    const maximum = {
      expression: { components: [{ unit: "days" as const, value: 45 }] },
      inclusive: true,
    };
    const args = { projectId, timelineId, name: "Range", bounds: { minimum, maximum } };
    await expect(bob.mutation(api.durations.createBounded, args)).rejects.toThrow("Project not found.");
    await expect(alice.mutation(api.durations.createBounded, {
      ...args,
      bounds: { minimum: { ...minimum, expression: { components: [] } } },
    })).rejects.toThrow("at least one component");
    await expect(alice.mutation(api.durations.createBounded, {
      ...args,
      bounds: { maximum: {
        ...maximum, expression: { components: [{ unit: "days", value: 0.5 }] },
      } },
    })).rejects.toThrow("safe integers");
    const durationId = await alice.mutation(api.durations.createBounded, args);
    await expect(alice.mutation(api.durations.update, {
      projectId, timelineId, durationId, name: "Accidental",
      components: [{ unit: "days", value: 1 }],
    })).rejects.toThrow("bounded Duration editor");
    await expect(bob.mutation(api.durations.updateBounded, {
      ...args, durationId,
    })).rejects.toThrow("Project not found.");
    await alice.mutation(api.durations.updateBounded, {
      ...args, durationId, name: "Updated", bounds: { maximum },
    });
    const duration = (await alice.query(api.durations.list, {
      projectId, timelineId, paginationOpts: page,
    })).page[0];
    expect(duration).toMatchObject({
      name: "Updated", bounds: { maximum }, provenance: { kind: "authored" },
    });
    expect(duration?.components).toBeUndefined();
    const archive: unknown = JSON.parse(await alice.query(api.projects.exportArchive, { projectId }));
    expect(archive).toMatchObject({
      version: 4,
      timelines: [{ durations: [{ name: "Updated", bounds: { maximum } }] }],
    });
    const definedId = await alice.mutation(api.durations.create, {
      projectId, timelineId, name: "Exact", components: [{ unit: "days", value: 1 }],
    });
    await expect(alice.mutation(api.durations.updateBounded, {
      ...args, durationId: definedId,
    })).rejects.toThrow("not bounded");
  });

  it("rejects malformed stored Duration shapes on export instead of dropping data", async () => {
    const t = convexTest(schema, modules);
    registerCore(t);
    const client = await createAuthenticatedClient(t);
    const projectId = await client.mutation(api.projects.create, { name: "Project" });
    const timelineId = await client.mutation(api.timelines.create, { projectId, name: "Timeline" });
    const durationId = await client.mutation(api.durations.create, {
      projectId, timelineId, name: "Duration", components: [{ unit: "days", value: 1 }],
    });
    await t.run(async (ctx) => ctx.db.patch(durationId, {
      bounds: {
        minimum: { expression: { components: [{ unit: "days", value: 2 }] }, inclusive: true },
      },
    }));
    await expect(client.query(api.projects.exportArchive, { projectId }))
      .rejects.toThrow("exactly one specification");
  });

  it("enforces ownership, valid components, references, and deletion safety", async () => {
    const t = convexTest(schema, modules);
    registerCore(t);
    const alice = await createAuthenticatedClient(t);
    const bob = await createAuthenticatedClient(t);
    const projectId = await alice.mutation(api.projects.create, { name: "Project" });
    const timelineId = await alice.mutation(api.timelines.create, {
      projectId,
      name: "Timeline",
    });
    const args = {
      projectId,
      timelineId,
      name: "A month",
      components: [{ unit: "months" as const, value: 1 }],
    };
    await expect(t.mutation(api.durations.create, args)).rejects.toThrow("Unauthenticated.");
    await expect(bob.mutation(api.durations.create, args)).rejects.toThrow("Project not found.");
    await expect(alice.mutation(api.durations.create, {
      ...args,
      components: [],
    })).rejects.toThrow("at least one component");
    await expect(alice.mutation(api.durations.create, {
      ...args,
      components: [{ unit: "months", value: 1.5 }],
    })).rejects.toThrow("safe integers");

    const durationId = await alice.mutation(api.durations.create, args);
    const duration = (await alice.query(api.durations.list, {
      projectId,
      timelineId,
      paginationOpts: page,
    })).page[0]!;
    const startId = await alice.mutation(api.moments.create, {
      projectId,
      timelineId,
      name: "Start",
      date: "2024-01-31",
    });
    const endId = await alice.mutation(api.moments.create, {
      projectId,
      timelineId,
      name: "End",
      date: "2024-02-29",
    });
    const moments = (await alice.query(api.moments.list, {
      projectId,
      timelineId,
      paginationOpts: page,
    })).page;
    const relation = {
      projectId,
      timelineId,
      startEntityId: moments[0]!.entityId,
      endEntityId: moments[1]!.entityId,
      durationEntityId: duration.entityId,
    };
    await expect(alice.mutation(api.durations.createConstraint, {
      ...relation,
      endEntityId: "missing",
    })).rejects.toThrow("End Moment not found.");
    await expect(bob.mutation(api.durations.createConstraint, relation)).rejects
      .toThrow("Project not found.");
    await expect(bob.query(api.durations.list, {
      projectId,
      timelineId,
      paginationOpts: page,
    })).rejects.toThrow("Project not found.");
    await expect(bob.query(api.durations.listConstraints, {
      projectId,
      timelineId,
      paginationOpts: page,
    })).rejects.toThrow("Project not found.");
    await alice.mutation(api.durations.createConstraint, relation);
    const constraint = (await alice.query(api.durations.listConstraints, {
      projectId,
      timelineId,
      paginationOpts: page,
    })).page[0]!;
    expect(constraint).toMatchObject({
      ...relation,
      provenance: { kind: "authored" },
    });
    const otherTimelineId = await alice.mutation(api.timelines.create, {
      projectId,
      name: "Other timeline",
    });
    const otherMomentId = await alice.mutation(api.moments.create, {
      projectId,
      timelineId: otherTimelineId,
      name: "Other Moment",
      date: "2024-01-01",
    });
    const otherMoment = await t.run(async (ctx) => await ctx.db.get(otherMomentId));
    const otherDurationId = await alice.mutation(api.durations.create, {
      projectId,
      timelineId: otherTimelineId,
      name: "Other Duration",
      components: [{ unit: "days", value: 1 }],
    });
    const otherDuration = await t.run(async (ctx) => await ctx.db.get(otherDurationId));
    await expect(alice.mutation(api.durations.updateConstraint, {
      ...relation,
      constraintId: constraint.constraintId,
      startEntityId: otherMoment!.entityId,
    })).rejects.toThrow("Start Moment not found.");
    await expect(alice.mutation(api.durations.createConstraint, {
      ...relation,
      durationEntityId: otherDuration!.entityId,
    })).rejects.toThrow("Duration not found.");
    await expect(bob.mutation(api.durations.updateConstraint, {
      ...relation,
      constraintId: constraint.constraintId,
    })).rejects.toThrow("Project not found.");
    await alice.mutation(api.durations.updateConstraint, {
      ...relation,
      constraintId: constraint.constraintId,
      startEntityId: relation.endEntityId,
      endEntityId: relation.startEntityId,
    });
    const updatedConstraint = (await alice.query(api.durations.listConstraints, {
      projectId,
      timelineId,
      paginationOpts: page,
    })).page[0]!;
    expect(updatedConstraint).toMatchObject({
      constraintId: constraint.constraintId,
      startEntityId: relation.endEntityId,
      endEntityId: relation.startEntityId,
    });
    await expect(alice.mutation(api.durations.updateConstraint, {
      ...relation,
      constraintId: constraint.constraintId,
      durationEntityId: "missing",
    })).rejects.toThrow("Duration not found.");
    expect((await alice.query(api.durations.listConstraints, {
      projectId,
      timelineId,
      paginationOpts: page,
    })).page[0]).toMatchObject(updatedConstraint);
    await expect(bob.mutation(api.durations.removeConstraint, {
      projectId,
      timelineId,
      constraintId: constraint.constraintId,
    })).rejects.toThrow("Project not found.");
    await expect(alice.mutation(api.durations.remove, {
      projectId,
      timelineId,
      durationId,
    })).rejects.toThrow("referenced by a constraint");
    for (const momentId of [startId, endId]) {
      await expect(alice.mutation(api.moments.remove, {
        projectId,
        timelineId,
        momentId,
      })).rejects.toThrow("referenced by a Duration constraint");
    }

    await alice.mutation(api.durations.update, {
      ...args,
      durationId,
      name: "Updated",
      components: [{ unit: "days", value: -1 }],
    });
    const updated = (await alice.query(api.durations.list, {
      projectId,
      timelineId,
      paginationOpts: page,
    })).page[0]!;
    expect(updated).toMatchObject({
      entityId: duration.entityId,
      name: "Updated",
      components: [{ unit: "days", value: -1 }],
    });
    await expect(alice.mutation(api.durations.update, {
      ...args,
      durationId,
      components: [{ unit: "days", value: Number.MAX_SAFE_INTEGER + 1 }],
    })).rejects.toThrow("safe integers");
    await expect(bob.mutation(api.durations.update, {
      ...args,
      durationId,
    })).rejects.toThrow("Project not found.");
    expect((await alice.query(api.durations.list, {
      projectId,
      timelineId,
      paginationOpts: page,
    })).page[0]).toMatchObject(updated);
    await alice.mutation(api.durations.removeConstraint, {
      projectId,
      timelineId,
      constraintId: constraint.constraintId,
    });
    await alice.mutation(api.durations.remove, { projectId, timelineId, durationId });
    expect((await alice.query(api.durations.list, {
      projectId,
      timelineId,
      paginationOpts: page,
    })).page).toEqual([]);
  });

  it("cascades duration records when a timeline or project is deleted", async () => {
    const t = convexTest(schema, modules);
    registerCore(t);
    const client = await createAuthenticatedClient(t);
    for (const removeProject of [false, true]) {
      const projectId = await client.mutation(api.projects.create, { name: "Project" });
      const timelineId = await client.mutation(api.timelines.create, {
        projectId,
        name: "Timeline",
      });
      const momentId = await client.mutation(api.moments.create, {
        projectId,
        timelineId,
        name: "Moment",
        date: "2024-01-01",
      });
      const durationId = await client.mutation(api.durations.create, {
        projectId,
        timelineId,
        name: "Duration",
        components: [{ unit: "days", value: 1 }],
      });
      const moment = await t.run(async (ctx) => await ctx.db.get(momentId));
      const duration = await t.run(async (ctx) => await ctx.db.get(durationId));
      const constraintId = await client.mutation(api.durations.createConstraint, {
        projectId,
        timelineId,
        startEntityId: moment!.entityId,
        endEntityId: moment!.entityId,
        durationEntityId: duration!.entityId,
      });
      if (removeProject) {
        await client.mutation(api.projects.remove, { projectId });
      } else {
        await client.mutation(api.timelines.remove, { timelineId });
      }
      await expect(t.run(async (ctx) => await ctx.db.get(durationId))).resolves.toBeNull();
      await expect(t.run(async (ctx) => await ctx.db.get(constraintId))).resolves.toBeNull();
    }
  });
});

async function createAuthenticatedClient(t: ReturnType<typeof convexTest>) {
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
