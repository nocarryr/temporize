import { parseEntityId } from "@temporize/core";
import { describe, expect, it } from "vitest";
import {
  parseProjectArchive,
  ProjectArchiveError,
  stringifyProjectArchive,
} from "./index.js";
import type { PortableProject, PortableProjectV2 } from "./types.js";

function validProject(): PortableProject {
  return {
    format: "temporize-project",
    version: 1,
    name: "A portable project",
    timelines: [
      {
        name: "Launch",
        moments: [
          {
            id: parseEntityId("moment-start"),
            kind: "moment",
            name: "Start",
            specifications: [
              {
                kind: "exact",
                id: parseEntityId("date-start"),
                value: "2024-02-29",
                provenance: { kind: "authored", source: "project-owner" },
              },
            ],
          },
          {
            id: parseEntityId("moment-finish"),
            kind: "moment",
            name: "Finish",
            specifications: [
              {
                kind: "exact",
                id: parseEntityId("date-finish"),
                value: "2024-03-01",
                provenance: { kind: "authored" },
              },
            ],
          },
        ],
        constraints: [
          {
            id: parseEntityId("constraint-order"),
            subject: { id: parseEntityId("moment-start"), kind: "moment" },
            relation: "before",
            reference: { id: parseEntityId("moment-finish"), kind: "moment" },
            provenance: { kind: "authored", source: "planning" },
          },
        ],
      },
    ],
  };
}

function asJsonValue(project: PortableProject): Record<string, unknown> {
  return JSON.parse(JSON.stringify(project)) as Record<string, unknown>;
}

function validProjectV2(): PortableProjectV2 {
  const project = validProject();
  return {
    ...project,
    version: 2,
    timelines: project.timelines.map((timeline) => ({
      ...timeline,
      durations: [
        {
          id: parseEntityId("duration-launch"),
          kind: "duration",
          name: "Launch window",
          expression: {
            components: [
              { unit: "months", value: 2 },
              { unit: "days", value: -3 },
            ],
          },
          provenance: { kind: "authored", source: "project-owner" },
        },
      ],
      durationConstraints: [
        {
          id: parseEntityId("constraint-duration"),
          start: { id: parseEntityId("moment-start"), kind: "moment" },
          end: { id: parseEntityId("moment-finish"), kind: "moment" },
          duration: {
            id: parseEntityId("duration-launch"),
            kind: "duration",
          },
          provenance: { kind: "authored" },
        },
      ],
    })),
  };
}

function asJsonValueV2(project: PortableProjectV2): Record<string, unknown> {
  return JSON.parse(JSON.stringify(project)) as Record<string, unknown>;
}

describe("project archive serialization", () => {
  it("keeps v1 round-tripping IDs, dates, references, and provenance unchanged", () => {
    const project = validProject();

    expect(parseProjectArchive(stringifyProjectArchive(project))).toEqual(
      project,
    );
    const serialized = JSON.parse(
      stringifyProjectArchive(project),
    ) as Record<string, unknown>;
    expect(serialized.version).toBe(1);
    expect(
      (serialized.timelines as Record<string, unknown>[])[0],
    ).not.toHaveProperty("durations");
  });

  it("round-trips v2 calendar durations and duration constraints", () => {
    const project = validProjectV2();

    expect(parseProjectArchive(stringifyProjectArchive(project))).toEqual(
      project,
    );
  });

  it.each([
    "2023-02-29",
    "2024-02-30",
    "2024-2-29",
    "2024-02-29T00:00:00",
  ])("rejects an invalid or non-canonical date: %s", (date) => {
    const archive = asJsonValue(validProject()) as {
      timelines: {
        moments: { specifications: { value: unknown }[] }[];
      }[];
    };
    archive.timelines[0]!.moments[0]!.specifications[0]!.value = date;

    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(
      ProjectArchiveError,
    );
  });

  it.each(["", " \t "])("rejects an empty domain ID: %j", (id) => {
    const archive = asJsonValue(validProject()) as {
      timelines: { moments: { id: unknown }[] }[];
    };
    archive.timelines[0]!.moments[0]!.id = id;

    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(
      /non-empty entity ID/,
    );
  });

  it("rejects a constraint whose reference is outside its timeline", () => {
    const project = validProject();
    const archive = asJsonValue(project) as {
      timelines: {
        name: string;
        moments: { id: string }[];
        constraints: { reference: { id: string } }[];
      }[];
    };
    archive.timelines.push({
      name: "Other",
      moments: [{ id: "other-moment" }],
      constraints: [],
    });
    archive.timelines[0]!.constraints[0]!.reference.id = "other-moment";

    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(
      /does not reference a Moment in the same timeline/,
    );
  });

  it("rejects a duplicate ID across domain records", () => {
    const archive = asJsonValue(validProject()) as {
      timelines: {
        constraints: { id: string }[];
        moments: { specifications: { id: string }[] }[];
      }[];
    };
    archive.timelines[0]!.constraints[0]!.id =
      archive.timelines[0]!.moments[0]!.specifications[0]!.id;

    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(
      /duplicate domain ID/,
    );
  });

  it("rejects multiple date specifications that the persisted model cannot store", () => {
    const archive = asJsonValue(validProject()) as {
      timelines: {
        moments: {
          specifications: {
            kind: string;
            id: string;
            value: string;
            provenance: { kind: string };
          }[];
        }[];
      }[];
    };
    archive.timelines[0]!.moments[0]!.specifications.push({
      kind: "exact",
      id: "date-extra",
      value: "2024-03-02",
      provenance: { kind: "authored" },
    });

    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(
      /must contain exactly one exact date/,
    );
  });

  it("enforces archive record and UTF-8 byte limits", () => {
    const tooManyRecords = asJsonValue(validProject()) as {
      timelines: { name: string; moments: unknown[]; constraints: unknown[] }[];
    };
    tooManyRecords.timelines = Array.from({ length: 1_001 }, () => ({
      name: "Timeline",
      moments: [],
      constraints: [],
    }));
    expect(() =>
      parseProjectArchive(JSON.stringify(tooManyRecords)),
    ).toThrow(/1000-record limit/);

    const project = validProject();
    const firstTimeline = project.timelines[0]!;
    const firstMoment = firstTimeline.moments[0]!;
    const oversizedProject: PortableProject = {
      ...project,
      timelines: [
        {
          ...firstTimeline,
          moments: [
            {
              ...firstMoment,
              specifications: firstMoment.specifications.map((specification) => ({
                ...specification,
                provenance: {
                  kind: "authored",
                  source: "é".repeat(250_000),
                },
              })),
            },
            ...firstTimeline.moments.slice(1),
          ],
        },
      ],
    };
    expect(() =>
      parseProjectArchive(JSON.stringify(oversizedProject)),
    ).toThrow(/byte limit/);
    expect(() => stringifyProjectArchive(oversizedProject)).toThrow(
      /byte limit/,
    );
  });

  it("rejects malformed JSON", () => {
    expect(() => parseProjectArchive('{"format":')).toThrow(
      /Malformed project archive JSON/,
    );
  });

  it.each([0, 3, "1", "2"])("rejects an unsupported version: %j", (version) => {
    const archive = asJsonValue(validProject());
    archive.version = version;

    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(
      /unsupported archive version/,
    );
  });

  it("requires v2 timeline duration fields and rejects unsupported fields", () => {
    const missing = asJsonValueV2(validProjectV2()) as {
      timelines: Record<string, unknown>[];
    };
    delete missing.timelines[0]!.durationConstraints;
    expect(() => parseProjectArchive(JSON.stringify(missing))).toThrow(
      /missing required field.*durationConstraints/,
    );

    const unsupported = asJsonValueV2(validProjectV2()) as {
      timelines: { durations: Record<string, unknown>[] }[];
    };
    unsupported.timelines[0]!.durations[0]!.ownerId = "owner-1";
    expect(() => parseProjectArchive(JSON.stringify(unsupported))).toThrow(
      /unsupported field.*ownerId/,
    );
  });

  it.each([
    ["start", "duration-start"],
    ["end", "other-moment"],
    ["duration", "other-duration"],
  ] as const)(
    "rejects a duration constraint %s reference outside its timeline",
    (field, id) => {
      const archive = asJsonValueV2(validProjectV2()) as {
        timelines: {
          durationConstraints: Record<string, { id: string }>[];
        }[];
      };
      const reference = archive.timelines[0]!.durationConstraints[0]![field];
      expect(reference).toBeDefined();
      reference!.id = id;

      expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(
        /does not reference a (Moment|Duration) in the same timeline/,
      );
    },
  );

  it("rejects duplicate IDs across v2 domain records", () => {
    const archive = asJsonValueV2(validProjectV2()) as {
      timelines: {
        durations: { id: string }[];
        moments: { specifications: { id: string }[] }[];
        durationConstraints: { id: string; duration: { id: string } }[];
      }[];
    };
    const timeline = archive.timelines[0]!;
    timeline.durations[0]!.id = timeline.moments[0]!.specifications[0]!.id;
    timeline.durationConstraints[0]!.duration.id = timeline.durations[0]!.id;

    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(
      /duplicate domain ID/,
    );
  });

  it.each([
    ["id", "", /non-empty entity ID/],
    ["name", " padded ", /surrounding whitespace/],
    ["provenance", { kind: "derived" }, /expected "authored"/],
  ])("rejects an invalid duration %s", (field, value, error) => {
    const archive = asJsonValueV2(validProjectV2()) as {
      timelines: { durations: Record<string, unknown>[] }[];
    };
    archive.timelines[0]!.durations[0]![field] = value;

    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(error);
  });

  it.each([
    { components: [] },
    { components: [{ unit: "hours", value: 1 }] },
    { components: [{ unit: "days", value: 1.5 }] },
    {
      components: [{ unit: "days", value: Number.MAX_SAFE_INTEGER + 1 }],
    },
    { components: [{ unit: "days", value: null }] },
    { components: [{ unit: "days", value: 1, extra: true }] },
  ])("rejects invalid duration components: $components", ({ components }) => {
    const archive = asJsonValueV2(validProjectV2()) as {
      timelines: { durations: { expression: { components: unknown[] } }[] }[];
    };
    archive.timelines[0]!.durations[0]!.expression.components = components;

    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(
      ProjectArchiveError,
    );
  });

  it("counts v2 durations and duration constraints toward the record limit", () => {
    const tooManyDurations = asJsonValueV2(validProjectV2()) as {
      timelines: {
        name: string;
        moments: unknown[];
        constraints: unknown[];
        durations: {
          id: string;
          kind: string;
          name: string;
          expression: { components: { unit: string; value: number }[] };
          provenance: { kind: string };
        }[];
        durationConstraints: unknown[];
      }[];
    };
    tooManyDurations.timelines = [
      {
        name: "Limit",
        moments: [],
        constraints: [],
        durations: Array.from({ length: 1_000 }, (_, index) => ({
          id: `duration-${index}`,
          kind: "duration",
          name: `Duration ${index}`,
          expression: { components: [{ unit: "days", value: 1 }] },
          provenance: { kind: "authored" },
        })),
        durationConstraints: [],
      },
    ];

    expect(() =>
      parseProjectArchive(JSON.stringify(tooManyDurations)),
    ).toThrow(/1000-record limit/);

    const tooManyConstraints = asJsonValueV2(validProjectV2()) as {
      timelines: {
        durationConstraints: {
          id: string;
          start: { id: string; kind: string };
          end: { id: string; kind: string };
          duration: { id: string; kind: string };
          provenance: { kind: string };
        }[];
      }[];
    };
    const original =
      tooManyConstraints.timelines[0]!.durationConstraints[0]!;
    tooManyConstraints.timelines[0]!.durationConstraints = Array.from(
      { length: 996 },
      (_, index) => ({
        ...original,
        id: `duration-constraint-${index}`,
      }),
    );

    expect(() =>
      parseProjectArchive(JSON.stringify(tooManyConstraints)),
    ).toThrow(/1000-record limit/);
  });

  it("rejects unsupported fields instead of dropping them", () => {
    const archive = asJsonValue(validProject());
    archive.ownerId = "owner-1";

    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(
      /unsupported field.*ownerId/,
    );
  });

  it.each([" padded ", "x".repeat(101)])(
    "rejects names that cannot be persisted without changing them",
    (name) => {
      const archive = asJsonValue(validProject());
      archive.name = name;

      expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(
        /surrounding whitespace|at most 100 characters/,
      );
    },
  );
});
