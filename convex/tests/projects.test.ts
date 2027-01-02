/// <reference types="vite/client" />
import { registerCore, sessionIdentity } from "@convex-dev/auth/test";
import { PROJECT_ARCHIVE_LIMITS } from "@temporize/serialization";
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
  it("round-trips v7 project groups and assignments without database IDs", async () => {
    const t = createTest();
    const alice = await createAuthenticatedClient(t);
    const provenance = { kind: "authored", source: "notes" };
    const archive = {
      format: "temporize-project",
      version: 7,
      name: "Grouped project",
      groups: [{ name: "Empty" }, { name: "Milestones" }],
      timelines: [{
        name: "Timeline",
        moments: [{
          kind: "moment",
          id: "event",
          name: "Event",
          group: "Milestones",
          specifications: [{
            kind: "exact",
            id: "event-date",
            value: "2024-01-01",
            provenance,
          }],
        }],
        constraints: [],
        durations: [{
          kind: "duration",
          id: "wait",
          name: "Wait",
          group: "Milestones",
          unresolved: true,
          provenance,
        }],
        durationConstraints: [],
      }],
    };

    const projectId = await alice.mutation(api.projects.importArchive, {
      json: JSON.stringify(archive),
    });
    const json = await alice.query(api.projects.exportArchive, { projectId });
    expect(JSON.parse(json)).toEqual(archive);
    expect(json).not.toContain("_id");
    expect(json).not.toContain("groupId");

    const groups = (await alice.query(api.groups.list, {
      projectId,
      paginationOpts: { numItems: 10, cursor: null },
    })).page;
    expect(groups.map(({ name }) => name).sort()).toEqual(["Empty", "Milestones"]);
    const timeline = (await alice.query(api.timelines.list, {
      projectId,
      paginationOpts: { numItems: 10, cursor: null },
    })).page[0]!;
    const moment = (await alice.query(api.moments.list, {
      projectId,
      timelineId: timeline._id,
      paginationOpts: { numItems: 10, cursor: null },
    })).page[0]!;
    const duration = (await alice.query(api.durations.list, {
      projectId,
      timelineId: timeline._id,
      paginationOpts: { numItems: 10, cursor: null },
    })).page[0]!;
    expect(moment.groupId).toBe(groups.find(({ name }) => name === "Milestones")?._id);
    expect(duration.groupId).toBe(moment.groupId);
  });

  it("uses v7 for an empty group but otherwise exports the lowest compatible version", async () => {
    const t = createTest();
    const alice = await createAuthenticatedClient(t);
    const projectId = await alice.mutation(api.projects.create, { name: "Groups" });
    const timelineId = await alice.mutation(api.timelines.create, {
      projectId,
      name: "Timeline",
    });
    await alice.mutation(api.moments.create, {
      projectId,
      timelineId,
      name: "Moment",
      date: "2024-01-01",
    });
    expect(JSON.parse(await alice.query(api.projects.exportArchive, { projectId })))
      .toMatchObject({ version: 2 });
    await alice.mutation(api.groups.create, { projectId, name: "Empty" });
    expect(JSON.parse(await alice.query(api.projects.exportArchive, { projectId })))
      .toMatchObject({ version: 7, groups: [{ name: "Empty" }] });
  });

  it("round-trips inline Moment duration constraints in v6 archives", async () => {
    const t = createTest();
    const alice = await createAuthenticatedClient(t);
    const provenance = { kind: "authored", source: "notes" };
    const archive = {
      format: "temporize-project", version: 6, name: "Moment duration",
      timelines: [{
        name: "Timeline",
        moments: [{
          kind: "moment", id: "event", name: "Event",
          specifications: [{ kind: "exact", id: "start-date", value: "2024-01-01", provenance }],
          duration: { kind: "exact", expression: { components: [{ unit: "days", value: 3 }] }, provenance },
        }, {
          kind: "moment", id: "trip", name: "Trip",
          specifications: [{ kind: "unresolved", id: "trip-position", provenance }],
          duration: { kind: "bounded", bounds: {
            minimum: { expression: { components: [{ unit: "months", value: 1 }] }, inclusive: true },
            maximum: { expression: { components: [{ unit: "months", value: 2 }] }, inclusive: true },
          }, provenance },
        }],
        constraints: [], durations: [], durationConstraints: [],
      }],
    };
    const projectId = await alice.mutation(api.projects.importArchive, { json: JSON.stringify(archive) });
    expect(JSON.parse(await alice.query(api.projects.exportArchive, { projectId }))).toEqual(archive);
  });

  it("round-trips an unresolved Duration and its relationship in a v5 archive", async () => {
    const t = createTest();
    const alice = await createAuthenticatedClient(t);
    const provenance = { kind: "authored", source: "notes" };
    const archive = {
      format: "temporize-project", version: 5, name: "Unresolved",
      timelines: [{
        name: "Timeline",
        moments: [{
          kind: "moment", id: "anchor", name: "Anchor",
          specifications: [{ kind: "exact", id: "date", value: "2024-01-01", provenance }],
        }, {
          kind: "moment", id: "end", name: "End",
          specifications: [{ kind: "unresolved", id: "unknown", provenance }],
        }],
        constraints: [],
        durations: [{ kind: "duration", id: "delay", name: "Delay", unresolved: true, provenance }],
        durationConstraints: [{
          id: "edge", start: { kind: "moment", id: "anchor" },
          end: { kind: "moment", id: "end" },
          duration: { kind: "duration", id: "delay" }, provenance,
        }],
      }],
    };
    const projectId = await alice.mutation(api.projects.importArchive, { json: JSON.stringify(archive) });
    expect(JSON.parse(await alice.query(api.projects.exportArchive, { projectId }))).toEqual(archive);
    const timeline = (await alice.query(api.timelines.list, {
      projectId, paginationOpts: { numItems: 10, cursor: null },
    })).page[0]!;
    const duration = (await alice.query(api.durations.list, {
      projectId, timelineId: timeline._id, paginationOpts: { numItems: 10, cursor: null },
    })).page[0]!;
    await expect(alice.mutation(api.durations.remove, {
      projectId, timelineId: timeline._id, durationId: duration._id,
    })).rejects.toThrow("referenced by a constraint");
    await alice.mutation(api.durations.convert, {
      projectId, timelineId: timeline._id, durationId: duration._id,
      specification: { kind: "exact", components: [{ unit: "days", value: 2 }] },
    });
    const converted: unknown = JSON.parse(await alice.query(api.projects.exportArchive, { projectId }));
    expect(converted).toMatchObject({
      version: 3, timelines: [{
        durations: [{ id: "delay", expression: { components: [{ unit: "days", value: 2 }] }, provenance }],
        durationConstraints: archive.timelines[0]!.durationConstraints,
      }],
    });
    await alice.mutation(api.durations.convert, {
      projectId, timelineId: timeline._id, durationId: duration._id,
      specification: { kind: "unresolved" },
    });
    expect(JSON.parse(await alice.query(api.projects.exportArchive, { projectId }))).toEqual(archive);
  });

  it("round-trips bounded Durations and Moment references in v4 archives", async () => {
    const t = createTest();
    const alice = await createAuthenticatedClient(t);
    const authored = { kind: "authored", source: "notes" } as const;
    const archive = {
      format: "temporize-project", version: 4, name: "Bounds",
      timelines: [{
        name: "Timeline",
        moments: [{
          kind: "moment", id: "anchor", name: "Anchor",
          specifications: [{ kind: "exact", id: "date", value: "2024-01-01", provenance: authored }],
        }, {
          kind: "moment", id: "end", name: "End",
          specifications: [{
            kind: "bounded", id: "bound", provenance: authored,
            range: {
              minimum: { kind: "reference", reference: { kind: "moment", id: "anchor" }, inclusive: true },
            },
          }],
        }],
        constraints: [],
        durations: [{
          kind: "duration", id: "duration", name: "Bounded duration", provenance: authored,
          bounds: {
            minimum: { expression: { components: [{ unit: "months", value: 1 }] }, inclusive: false },
            maximum: { expression: { components: [{ unit: "days", value: 45 }] }, inclusive: true },
          },
        }],
        durationConstraints: [{
          id: "constraint", start: { kind: "moment", id: "anchor" },
          end: { kind: "moment", id: "end" },
          duration: { kind: "duration", id: "duration" }, provenance: authored,
        }],
      }],
    };
    const projectId = await alice.mutation(api.projects.importArchive, { json: JSON.stringify(archive) });
    expect(JSON.parse(await alice.query(api.projects.exportArchive, { projectId }))).toEqual(archive);
    const timeline = (await alice.query(api.timelines.list, {
      projectId, paginationOpts: { numItems: 10, cursor: null },
    })).page[0]!;
    const anchor = (await alice.query(api.moments.list, {
      projectId, timelineId: timeline._id, paginationOpts: { numItems: 10, cursor: null },
    })).page.find((moment) => moment.entityId === "anchor")!;
    await expect(alice.mutation(api.moments.remove, {
      projectId, timelineId: timeline._id, momentId: anchor._id,
    })).rejects.toThrow("referenced");
  });

  it("round-trips v3 Moment bounds and protects referenced Moments", async () => {
    const t = createTest();
    const alice = await createAuthenticatedClient(t);
    const bob = await createAuthenticatedClient(t);
    const authored = { kind: "authored", source: "notes" } as const;
    const archive = {
      format: "temporize-project",
      version: 3,
      name: "Bounded project",
      timelines: [{
        name: "Timeline",
        moments: [{
          kind: "moment", id: "anchor", name: "Anchor",
          specifications: [{ kind: "exact", id: "anchor-date", value: "2024-01-01", provenance: authored }],
        }, {
          kind: "moment", id: "bounded", name: "Bounded",
          specifications: [{
            kind: "bounded", id: "bound", provenance: authored,
            range: {
              minimum: { kind: "reference", reference: { kind: "moment", id: "anchor" }, inclusive: false },
              maximum: { kind: "value", value: "2024-02-01", inclusive: true },
            },
          }, {
            kind: "bounded", id: "other-bound", provenance: authored,
            range: {
              maximum: { kind: "reference", reference: { kind: "moment", id: "anchor" }, inclusive: true },
            },
          }, { kind: "unresolved", id: "unknown", provenance: authored }],
        }],
        constraints: [],
        durations: [{
          kind: "duration", id: "duration", name: "Day",
          expression: { components: [{ unit: "days", value: 1 }] }, provenance: authored,
        }],
        durationConstraints: [{
          id: "duration-edge", start: { kind: "moment", id: "anchor" },
          end: { kind: "moment", id: "bounded" },
          duration: { kind: "duration", id: "duration" }, provenance: authored,
        }],
      }],
    };
    const projectId = await alice.mutation(api.projects.importArchive, {
      json: JSON.stringify(archive),
    });
    const exported: unknown = JSON.parse(await alice.query(api.projects.exportArchive, { projectId }));
    expect(exported).toEqual(archive);
    await expect(bob.query(api.projects.exportArchive, { projectId })).rejects.toThrow("Project not found.");
    const timeline = (await alice.query(api.timelines.list, {
      projectId, paginationOpts: { numItems: 10, cursor: null },
    })).page[0]!;
    const moments = (await alice.query(api.moments.list, {
      projectId, timelineId: timeline._id, paginationOpts: { numItems: 10, cursor: null },
    })).page;
    const anchor = moments.find((moment) => moment.entityId === "anchor")!;
    const bounded = moments.find((moment) => moment.entityId === "bounded")!;
    await expect(alice.mutation(api.moments.update, {
      projectId, timelineId: timeline._id, momentId: bounded._id, name: "Changed", date: "2024-01-03",
    })).rejects.toThrow("Cannot replace multiple Moment specifications");
    await alice.mutation(api.moments.rename, {
      projectId, timelineId: timeline._id, momentId: bounded._id, name: "Renamed",
    });
    const renamed = (await alice.query(api.moments.list, {
      projectId, timelineId: timeline._id, paginationOpts: { numItems: 10, cursor: null },
    })).page.find((moment) => moment._id === bounded._id);
    expect(renamed?.specifications).toEqual(archive.timelines[0]!.moments[1]!.specifications);
    await alice.mutation(api.moments.updateBound, {
      projectId, timelineId: timeline._id, momentId: bounded._id, assertionId: "other-bound",
      maximum: { kind: "value", value: "2024-02-02", inclusive: false },
    });
    const updated = (await alice.query(api.moments.list, {
      projectId, timelineId: timeline._id, paginationOpts: { numItems: 10, cursor: null },
    })).page.find((moment) => moment._id === bounded._id)!;
    expect(updated.specifications?.[0]).toEqual(archive.timelines[0]!.moments[1]!.specifications[0]);
    expect(updated.specifications?.[1]).toMatchObject({
      id: "other-bound", provenance: authored,
      range: { maximum: { kind: "value", value: "2024-02-02", inclusive: false } },
    });
    const durationConstraint = (await alice.query(api.durations.listConstraints, {
      projectId, timelineId: timeline._id, paginationOpts: { numItems: 10, cursor: null },
    })).page[0]!;
    await alice.mutation(api.durations.removeConstraint, {
      projectId, timelineId: timeline._id, constraintId: durationConstraint.constraintId,
    });
    await expect(alice.mutation(api.moments.remove, {
      projectId, timelineId: timeline._id, momentId: anchor._id,
    })).rejects.toThrow("referenced by a Moment bound");
    await alice.mutation(api.moments.remove, {
      projectId, timelineId: timeline._id, momentId: bounded._id,
    });
    await alice.mutation(api.moments.remove, {
      projectId, timelineId: timeline._id, momentId: anchor._id,
    });
    const copyId = await alice.mutation(api.projects.importArchive, {
      json: JSON.stringify(archive),
    });
    expect(await t.run(async (ctx) => ctx.db.query("momentReferences")
      .withIndex("by_project", (q) => q.eq("projectId", copyId)).take(1))).toHaveLength(1);
    await alice.mutation(api.projects.remove, { projectId: copyId });
    expect(await t.run(async (ctx) => ctx.db.query("momentReferences")
      .withIndex("by_project", (q) => q.eq("projectId", copyId)).take(1))).toEqual([]);
  });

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
    const durationId = await alice.mutation(api.durations.create, {
      projectId,
      timelineId,
      name: "A year",
      components: [
        { unit: "months", value: 11 },
        { unit: "days", value: 30 },
      ],
    });
    const sourceDuration = (
      await alice.query(api.durations.list, {
        projectId,
        timelineId,
        paginationOpts: { numItems: 10, cursor: null },
      })
    ).page[0]!;
    await alice.mutation(api.durations.createConstraint, {
      projectId,
      timelineId,
      startEntityId: sourceMoments[0]!.entityId,
      endEntityId: sourceMoments[1]!.entityId,
      durationEntityId: sourceDuration.entityId,
    });
    const sourceDurationConstraint = (
      await alice.query(api.durations.listConstraints, {
        projectId,
        timelineId,
        paginationOpts: { numItems: 10, cursor: null },
      })
    ).page[0]!;
    await t.run(async (ctx) => {
      await ctx.db.patch(durationId, {
        provenance: { kind: "authored", source: "duration-plan" },
      });
      await ctx.db.patch(sourceDurationConstraint._id, {
        provenance: { kind: "authored", source: "calendar-model" },
      });
    });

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
    const importedDurations = (
      await bob.query(api.durations.list, {
        projectId: importedProjectId,
        timelineId: importedTimeline!._id,
        paginationOpts: { numItems: 10, cursor: null },
      })
    ).page;
    expect(importedDurations).toHaveLength(1);
    expect(importedDurations[0]).toMatchObject({
      entityId: sourceDuration.entityId,
      name: "A year",
      components: [
        { unit: "months", value: 11 },
        { unit: "days", value: 30 },
      ],
      provenance: { kind: "authored", source: "duration-plan" },
    });
    const importedDurationConstraints = (
      await bob.query(api.durations.listConstraints, {
        projectId: importedProjectId,
        timelineId: importedTimeline!._id,
        paginationOpts: { numItems: 10, cursor: null },
      })
    ).page;
    expect(importedDurationConstraints).toHaveLength(1);
    expect(importedDurationConstraints[0]).toMatchObject({
      constraintId: sourceDurationConstraint.constraintId,
      startEntityId: sourceMoments[0]!.entityId,
      endEntityId: sourceMoments[1]!.entityId,
      durationEntityId: sourceDuration.entityId,
      provenance: { kind: "authored", source: "calendar-model" },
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

  it("imports version 1 archives without adding lost Duration records", async () => {
    const t = createTest();
    const client = await createAuthenticatedClient(t);
    const json = JSON.stringify({
      format: "temporize-project",
      version: 1,
      name: "Legacy project",
      timelines: [
        {
          name: "Legacy timeline",
          moments: [
            {
              id: "legacy-moment",
              kind: "moment",
              name: "Legacy Moment",
              specifications: [
                {
                  kind: "exact",
                  id: "legacy-date",
                  value: "2024-06-01",
                  provenance: { kind: "authored", source: "legacy" },
                },
              ],
            },
          ],
          constraints: [],
        },
      ],
    });

    const projectId = await client.mutation(api.projects.importArchive, {
      json,
    });
    const timeline = (
      await client.query(api.timelines.list, {
        projectId,
        paginationOpts: { numItems: 10, cursor: null },
      })
    ).page[0]!;
    expect(
      (
        await client.query(api.moments.list, {
          projectId,
          timelineId: timeline._id,
          paginationOpts: { numItems: 10, cursor: null },
        })
      ).page[0],
    ).toMatchObject({
      entityId: "legacy-moment",
      assertionId: "legacy-date",
      provenanceSource: "legacy",
    });
    expect(
      (
        await client.query(api.durations.list, {
          projectId,
          timelineId: timeline._id,
          paginationOpts: { numItems: 10, cursor: null },
        })
      ).page,
    ).toEqual([]);

    const reExport = JSON.parse(
      await client.query(api.projects.exportArchive, { projectId }),
    ) as { version: number; timelines: Record<string, unknown>[] };
    expect(reExport).toMatchObject({
      version: 2,
      timelines: [{ durations: [], durationConstraints: [] }],
    });
  });

  it("rejects invalid, oversized, and over-limit imports atomically", async () => {
    const t = createTest();
    const client = await createAuthenticatedClient(t);
    const validTimeline = {
      name: "Timeline",
      moments: [
        {
          id: "start",
          kind: "moment",
          name: "Start",
          specifications: [
            {
              kind: "exact",
              id: "start-date",
              value: "2024-01-01",
              provenance: { kind: "authored" },
            },
          ],
        },
      ],
      constraints: [],
      durations: [
        {
          id: "duration",
          kind: "duration",
          name: "Day",
          expression: { components: [{ unit: "days", value: 1 }] },
          provenance: { kind: "authored" },
        },
      ],
      durationConstraints: [
        {
          id: "duration-constraint",
          start: { id: "missing", kind: "moment" },
          end: { id: "start", kind: "moment" },
          duration: { id: "duration", kind: "duration" },
          provenance: { kind: "authored" },
        },
      ],
    };
    const invalid = {
      format: "temporize-project",
      version: 2,
      name: "Invalid project",
      timelines: [validTimeline],
    };
    await expect(
      client.mutation(api.projects.importArchive, {
        json: JSON.stringify(invalid),
      }),
    ).rejects.toThrow(/same timeline/);

    const overRecordLimit = {
      format: "temporize-project",
      version: 1,
      name: "Too many records",
      timelines: Array.from(
        { length: PROJECT_ARCHIVE_LIMITS.maxRecords + 1 },
        (_, index) => ({
          name: `Timeline ${index}`,
          moments: [],
          constraints: [],
        }),
      ),
    };
    await expect(
      client.mutation(api.projects.importArchive, {
        json: JSON.stringify(overRecordLimit),
      }),
    ).rejects.toThrow(/1000-record limit/);

    const overByteLimit = {
      format: "temporize-project",
      version: 1,
      name: "Too large",
      timelines: [],
      padding: "x".repeat(PROJECT_ARCHIVE_LIMITS.maxBytes),
    };
    await expect(
      client.mutation(api.projects.importArchive, {
        json: JSON.stringify(overByteLimit),
      }),
    ).rejects.toThrow(/500000-byte limit/);

    expect(
      (
        await client.query(api.projects.list, {
          paginationOpts: { numItems: 10, cursor: null },
        })
      ).page,
    ).toEqual([]);
  });

  it("rejects persisted records outside the project's ownership and timelines", async () => {
    const t = createTest();
    const alice = await createAuthenticatedClient(t);
    const bob = await createAuthenticatedClient(t);
    const projectId = await alice.mutation(api.projects.create, { name: "Alice" });
    const otherProjectId = await bob.mutation(api.projects.create, { name: "Bob" });
    const timelineId = await alice.mutation(api.timelines.create, {
      projectId,
      name: "Alice timeline",
    });
    const otherTimelineId = await bob.mutation(api.timelines.create, {
      projectId: otherProjectId,
      name: "Bob timeline",
    });
    const momentId = await alice.mutation(api.moments.create, {
      projectId,
      timelineId,
      name: "Moment",
      date: "2024-01-01",
    });
    const otherProject = await t.run(async (ctx) => await ctx.db.get(otherProjectId));

    await t.run(async (ctx) => {
      await ctx.db.patch(momentId, { timelineId: otherTimelineId });
    });
    await expect(alice.query(api.projects.exportArchive, { projectId }))
      .rejects.toThrow("outside its timelines");

    await t.run(async (ctx) => {
      await ctx.db.patch(momentId, {
        timelineId,
        ownerId: otherProject!.ownerId,
      });
    });
    await expect(alice.query(api.projects.exportArchive, { projectId }))
      .rejects.toThrow("owned by another user");

    await t.run(async (ctx) => {
      await ctx.db.patch(momentId, { ownerId: (await ctx.db.get(projectId))!.ownerId });
    });
    const aliceGroupId = await alice.mutation(api.groups.create, {
      projectId,
      name: "Alice group",
    });
    const bobGroupId = await bob.mutation(api.groups.create, {
      projectId: otherProjectId,
      name: "Bob group",
    });
    await t.run(async (ctx) => {
      await ctx.db.patch(momentId, { groupId: bobGroupId });
    });
    await expect(alice.query(api.projects.exportArchive, { projectId }))
      .rejects.toThrow("group assignment outside its project");
    await t.run(async (ctx) => {
      await ctx.db.patch(momentId, { groupId: aliceGroupId });
      await ctx.db.patch(aliceGroupId, { ownerId: otherProject!.ownerId });
    });
    await expect(alice.query(api.projects.exportArchive, { projectId }))
      .rejects.toThrow("owned by another user");
  });

  it("enforces database record and serialized byte limits on export", async () => {
    const t = createTest();
    const client = await createAuthenticatedClient(t);
    const projectId = await client.mutation(api.projects.create, {
      name: "Export limits",
    });
    const timelineId = await client.mutation(api.timelines.create, {
      projectId,
      name: "Timeline",
    });
    const project = await t.run(async (ctx) => await ctx.db.get(projectId));
    await t.run(async (ctx) => {
      for (let index = 0; index < PROJECT_ARCHIVE_LIMITS.maxRecords; index++) {
        await ctx.db.insert("durations", {
          ownerId: project!.ownerId,
          projectId,
          timelineId,
          entityId: `duration-${index}`,
          name: "Duration",
          components: [{ unit: "days", value: 1 }],
          provenance: { kind: "authored" },
          createdAt: 0,
          updatedAt: 0,
        });
      }
    });
    await expect(
      client.query(api.projects.exportArchive, { projectId }),
    ).rejects.toThrow(/1000-record limit/);

    await t.run(async (ctx) => {
      const durations = await ctx.db
        .query("durations")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .take(PROJECT_ARCHIVE_LIMITS.maxRecords);
      for (const duration of durations.slice(1)) {
        await ctx.db.delete(duration._id);
      }
      await ctx.db.patch(durations[0]!._id, {
        provenance: {
          kind: "authored",
          source: "x".repeat(PROJECT_ARCHIVE_LIMITS.maxBytes),
        },
      });
    });
    await expect(
      client.query(api.projects.exportArchive, { projectId }),
    ).rejects.toThrow(/500000-byte limit/);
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
