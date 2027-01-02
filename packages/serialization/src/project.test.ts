import { parseEntityId, type BoundedCalendarDuration } from "@temporize/core";
import type { CalendarDurationResolutionConstraint } from "@temporize/engine";
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  parseProjectArchive,
  ProjectArchiveError,
  stringifyProjectArchive,
} from "./index.js";
import type {
  PortableProject,
  PortableProjectV2,
  PortableProjectV3,
  PortableProjectV4,
  PortableProjectV5,
  PortableProjectV6,
  PortableProjectV7,
} from "./types.js";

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

function validProjectV3(): PortableProjectV3 {
  const project = validProjectV2();
  const timeline = project.timelines[0]!;
  const first = timeline.moments[0]!;
  return {
    ...project,
    version: 3,
    timelines: [{
      ...timeline,
      moments: [
        {
          ...first,
          specifications: [
            ...first.specifications,
            {
              kind: "unresolved",
              id: parseEntityId("unresolved"),
              provenance: { kind: "authored", source: "unknown" },
            },
            {
              kind: "bounded",
              id: parseEntityId("bounded"),
              range: {
                minimum: {
                  kind: "reference",
                  reference: { kind: "moment", id: parseEntityId("moment-finish") },
                  inclusive: false,
                },
                maximum: { kind: "value", value: "2025-01-01", inclusive: true },
              },
              provenance: { kind: "authored", source: "bounds" },
            },
            {
              kind: "bounded",
              id: parseEntityId("minimum-only"),
              range: { minimum: { kind: "value", value: "2023-01-01", inclusive: false } },
              provenance: { kind: "authored" },
            },
            {
              kind: "bounded",
              id: parseEntityId("maximum-only"),
              range: {
                maximum: {
                  kind: "reference",
                  reference: { kind: "moment", id: first.id },
                  inclusive: true,
                },
              },
              provenance: { kind: "authored" },
            },
          ],
        },
        ...timeline.moments.slice(1),
        {
          id: parseEntityId("empty-moment"),
          kind: "moment",
          name: "Unspecified",
          specifications: [],
        },
      ],
    }],
  };
}

type MutableV3 = {
  version: unknown;
  timelines: {
    name: string;
    moments: { id: string; kind: string; name: string; specifications: Record<string, unknown>[] }[];
    constraints: unknown[];
    durations: { id: string }[];
    durationConstraints: unknown[];
  }[];
};

function mutableV3(): MutableV3 {
  return JSON.parse(JSON.stringify(validProjectV3())) as MutableV3;
}

function validProjectV4(): PortableProjectV4 {
  const project = validProjectV2();
  const boundedDuration: BoundedCalendarDuration = {
    id: parseEntityId("duration-bounded"),
    kind: "duration",
    name: "Bounded window",
    bounds: {
      minimum: {
        expression: { components: [{ unit: "days", value: 3 }] },
        inclusive: true,
      },
      maximum: {
        expression: {
          components: [
            { unit: "months", value: 2 },
            { unit: "days", value: -1 },
          ],
        },
        inclusive: false,
      },
    },
    provenance: { kind: "authored", source: "project-owner" },
  };
  return {
    ...project,
    version: 4,
    timelines: project.timelines.map((timeline) => ({
      ...timeline,
      durations: [...timeline.durations, boundedDuration],
    })),
  };
}

function validProjectV5(): PortableProjectV5 {
  const project = validProjectV4();
  const timeline = project.timelines[0]!;
  const unresolvedDuration = {
    id: parseEntityId("duration-unresolved"),
    kind: "duration" as const,
    name: "Unresolved window",
    unresolved: true as const,
    provenance: { kind: "authored" as const, source: "legacy import" },
  };
  return {
    ...project,
    version: 5,
    timelines: [{
      ...timeline,
      durations: [...timeline.durations, unresolvedDuration],
      durationConstraints: [
        ...timeline.durationConstraints,
        {
          id: parseEntityId("constraint-unresolved-duration"),
          start: { id: parseEntityId("moment-start"), kind: "moment" },
          end: { id: parseEntityId("moment-finish"), kind: "moment" },
          duration: { id: unresolvedDuration.id, kind: "duration" },
          provenance: { kind: "authored" },
        },
      ],
    }],
  };
}

function validProjectV6(): PortableProjectV6 {
  const project = validProjectV5();
  const timeline = project.timelines[0]!;
  const [start, ...rest] = timeline.moments;
  return {
    ...project,
    version: 6,
    timelines: [{
      ...timeline,
      constraints: [
        { ...timeline.constraints[0]!, offset: {
          kind: "exact" as const,
          expression: { components: [{ unit: "weeks" as const, value: 3 }] },
          provenance: { kind: "authored" as const, source: "diary" },
        } },
        {
          ...timeline.constraints[0]!,
          id: parseEntityId("constraint-bounded-offset"),
          offset: { kind: "bounded" as const, bounds: {
            minimum: { expression: { components: [{ unit: "weeks" as const, value: 2 }] }, inclusive: true },
            maximum: { expression: { components: [{ unit: "weeks" as const, value: 4 }] }, inclusive: true },
          }, provenance: { kind: "authored" as const } },
        },
      ],
      moments: [
        { ...start!, specifications: [{
          kind: "bounded" as const,
          id: parseEntityId("bound-start"),
          range: { minimum: {
            kind: "reference" as const,
            reference: { kind: "moment" as const, id: parseEntityId("moment-finish") },
            inclusive: true,
            offset: { kind: "exact" as const,
              expression: { components: [{ unit: "days" as const, value: 3 }] },
              provenance: { kind: "authored" as const } },
          } },
          provenance: { kind: "authored" as const },
        }], duration: { kind: "bounded", bounds: {
          minimum: { expression: { components: [{ unit: "days", value: 1 }] }, inclusive: true },
          maximum: { expression: { components: [{ unit: "days", value: 6 }] }, inclusive: true },
        }, provenance: { kind: "authored", source: "diary" } } },
        ...rest.map((moment) => ({ ...moment, duration: {
          kind: "exact" as const,
          expression: { components: [{ unit: "months" as const, value: 2 }] },
          provenance: { kind: "authored" as const },
        } })),
      ],
    }],
  };
}

function validProjectV7(): PortableProjectV7 {
  const project = validProjectV6();
  return {
    ...project,
    version: 7,
    groups: [{ name: "Milestones" }, { name: "Unused" }],
    timelines: project.timelines.map((timeline) => ({
      ...timeline,
      moments: timeline.moments.map((moment, index) =>
        index === 0 ? { ...moment, group: "Milestones" } : moment,
      ),
      durations: timeline.durations.map((duration, index) =>
        index === 0 ? { ...duration, group: "Milestones" } : duration,
      ),
    })),
  };
}

describe("project archive serialization", () => {
  it("round-trips v7 group definitions, including empty groups, and assignments", () => {
    const project = validProjectV7();
    expect(parseProjectArchive(stringifyProjectArchive(project))).toEqual(project);
  });

  it.each([
    [{ name: "" }, /non-empty name/],
    [{ name: " padded " }, /surrounding whitespace/],
    [{ name: "x".repeat(101) }, /at most 100 characters/],
  ])("rejects invalid v7 group definitions", (group, message) => {
    const archive = validProjectV7();
    expect(() => stringifyProjectArchive({
      ...archive,
      groups: [group],
    })).toThrow(message);
  });

  it("rejects duplicate group names and unknown group references in v7", () => {
    const archive = validProjectV7();
    expect(() => stringifyProjectArchive({
      ...archive,
      groups: [...archive.groups, { name: archive.groups[0]!.name }],
    })).toThrow(/duplicate group name/);

    const json = JSON.parse(JSON.stringify(archive)) as {
      timelines: { moments: { group?: string }[] }[];
    };
    json.timelines[0]!.moments[0]!.group = "Missing";
    expect(() => parseProjectArchive(JSON.stringify(json))).toThrow(
      /group defined in this project/,
    );
  });

  it("counts group definitions toward the v7 record limit", () => {
    const archive = validProjectV7();
    expect(() => stringifyProjectArchive({
      ...archive,
      groups: Array.from({ length: 1_001 }, (_, index) => ({ name: `Group ${index}` })),
      timelines: [],
    })).toThrow(/1000-record limit/);
  });

  it("keeps operational inline duration fields out of portable constraints", () => {
    type PortableConstraint = PortableProjectV6["timelines"][number]["durationConstraints"][number];
    expectTypeOf<PortableConstraint["durationSpecification"]>().toEqualTypeOf<undefined>();
    expectTypeOf<CalendarDurationResolutionConstraint>().not.toMatchTypeOf<PortableConstraint>();

    const project = validProjectV2();
    const withInline = {
      ...project,
      timelines: project.timelines.map((timeline) => ({
        ...timeline,
        durationConstraints: timeline.durationConstraints.map((constraint) => ({
          ...constraint,
          durationSpecification: { kind: "unresolved", provenance: { kind: "authored" } },
        })),
      })),
    };
    for (const version of [2, 3, 4, 5, 6]) {
      expect(() => parseProjectArchive(JSON.stringify({ ...withInline, version })))
        .toThrow(/unsupported field.*durationSpecification/);
    }
    // @ts-expect-error An inline operational edge is not a portable relationship.
    expect(() => stringifyProjectArchive(withInline))
      .toThrow(/unsupported field.*durationSpecification/);
  });

  it("round-trips direct exact and bounded Moment duration specifications in v6", () => {
    const project = validProjectV6();
    const archive = stringifyProjectArchive(project);
    expect(JSON.parse(archive)).toMatchObject({ version: 6 });
    expect(parseProjectArchive(archive)).toEqual(project);
  });
  it("rejects negative components in Moment-bound and relationship offsets", () => {
    const boundArchive = JSON.parse(JSON.stringify(validProjectV6())) as { timelines: Array<Record<string, unknown>> };
    const moments = boundArchive.timelines[0]!.moments as Array<Record<string, unknown>>;
    const specifications = moments[0]!.specifications as Array<Record<string, unknown>>;
    const range = specifications[0]!.range as Record<string, unknown>;
    const minimum = range.minimum as Record<string, unknown>;
    const boundOffset = minimum.offset as { expression: { components: Array<{ value: number }> } };
    boundOffset.expression.components[0]!.value = -1;
    expect(() => parseProjectArchive(JSON.stringify(boundArchive))).toThrow(ProjectArchiveError);

    const relationshipArchive = JSON.parse(JSON.stringify(validProjectV6())) as { timelines: Array<Record<string, unknown>> };
    const constraints = relationshipArchive.timelines[0]!.constraints as Array<Record<string, unknown>>;
    const offset = constraints[0]!.offset as { expression: { components: Array<{ value: number }> } };
    offset.expression.components[0]!.value = -1;
    expect(() => parseProjectArchive(JSON.stringify(relationshipArchive))).toThrow(ProjectArchiveError);
  });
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

  it("round-trips v3 specifications, including forward and self references", () => {
    const project = validProjectV3();
    expect(parseProjectArchive(stringifyProjectArchive(project))).toEqual(project);
  });

  it("round-trips v4 defined and bounded calendar durations", () => {
    const project = validProjectV4();
    expect(parseProjectArchive(stringifyProjectArchive(project))).toEqual(project);
  });

  it("round-trips v5 defined, bounded, and unresolved calendar durations", () => {
    const project = validProjectV5();
    expect(parseProjectArchive(stringifyProjectArchive(project))).toEqual(project);
  });

  it("preserves v3 Moment specification behavior in v4", () => {
    const project = validProjectV4();
    const timeline = project.timelines[0]!;
    const withV3Moments: PortableProjectV4 = {
      ...project,
      timelines: [{ ...timeline, moments: validProjectV3().timelines[0]!.moments }],
    };

    expect(parseProjectArchive(stringifyProjectArchive(withV3Moments))).toEqual(
      withV3Moments,
    );
  });

  it.each([2, 3])("rejects bounded durations in version %i", (version) => {
    const archive = { ...validProjectV4(), version };

    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(
      ProjectArchiveError,
    );
    expect(() =>
      stringifyProjectArchive(archive as unknown as PortableProjectV4),
    ).toThrow(ProjectArchiveError);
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

  it.each([0, 8, "1", "2", "3", "4", "5"])("rejects an unsupported version: %j", (version) => {
    const archive = asJsonValue(validProject());
    archive.version = version;

    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(
      /unsupported archive version/,
    );
  });

  it("keeps explicitly unresolved durations exclusive to v5", () => {
    const archive = JSON.parse(
      JSON.stringify(validProjectV5()),
    ) as Record<string, unknown> & {
      timelines: { durations: Record<string, unknown>[] }[];
    };
    archive.version = 4;
    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(
      ProjectArchiveError,
    );
    expect(() =>
      stringifyProjectArchive(archive as unknown as PortableProjectV5),
    ).toThrow(ProjectArchiveError);
  });

  it.each([
    { unresolved: false },
    { unresolved: null },
    { unresolved: "true" },
    { unresolved: true, expression: { components: [{ unit: "days", value: 1 }] } },
    { unresolved: true, extra: true },
    { unresolved: true, provenance: { kind: "derived" } },
  ])("rejects malformed v5 unresolved durations: $unresolved", (fields) => {
    const archive = JSON.parse(
      JSON.stringify(validProjectV5()),
    ) as Record<string, unknown> & {
      timelines: { durations: Record<string, unknown>[] }[];
    };
    archive.timelines[0]!.durations = [Object.assign({
      id: "invalid-unresolved",
      kind: "duration",
      name: "Invalid",
      unresolved: true,
      provenance: { kind: "authored" },
    }, fields)];
    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(
      ProjectArchiveError,
    );
    expect(() =>
      stringifyProjectArchive(archive as unknown as PortableProjectV5),
    ).toThrow(ProjectArchiveError);
  });

  it("counts unresolved durations and validates their constraint references", () => {
    const archive = JSON.parse(
      JSON.stringify(validProjectV5()),
    ) as Record<string, unknown> & {
      timelines: {
        name: string;
        moments: Record<string, unknown>[];
        constraints: unknown[];
        durations: Record<string, unknown>[];
        durationConstraints: { duration: { id: string } }[];
      }[];
    };
    archive.timelines[0]!.durationConstraints[1]!.duration.id = "missing-duration";
    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(
      /does not reference a Duration in the same timeline/,
    );

    const limited = archive;
    limited.timelines = [{
      name: "Limit",
      moments: [{
        id: "only-moment",
        kind: "moment",
        name: "Only",
        specifications: Array.from({ length: 998 }, (_, index) => ({
          kind: "unresolved",
          id: `spec-${index}`,
          provenance: { kind: "authored" },
        })),
      }],
      constraints: [],
      durations: [{
        id: "only-duration",
        kind: "duration",
        name: "Only",
        unresolved: true,
        provenance: { kind: "authored" },
      }],
      durationConstraints: [],
    }] as typeof limited.timelines;
    expect(() => parseProjectArchive(JSON.stringify(limited))).toThrow(
      /1000-record limit/,
    );
  });

  it("enforces the UTF-8 byte limit for v5 archives", () => {
    const project = validProjectV5();
    const timeline = project.timelines[0]!;
    const unresolved = timeline.durations[2]!;
    if (!("unresolved" in unresolved)) {
      throw new Error("expected unresolved duration");
    }
    const oversized: PortableProjectV5 = {
      ...project,
      timelines: [{
        ...timeline,
        durations: timeline.durations.map((duration) =>
          duration.id === unresolved.id
            ? {
                ...duration,
                provenance: {
                  kind: "authored",
                  source: "é".repeat(250_001),
                },
              }
            : duration,
        ),
      }],
    };
    expect(() => parseProjectArchive(JSON.stringify(oversized))).toThrow(
      /byte limit/,
    );
    expect(() => stringifyProjectArchive(oversized)).toThrow(/byte limit/);
  });

  it.each([
    {
      bounds: {},
    },
    {
      bounds: {
        minimum: {
          expression: { components: [] },
          inclusive: true,
        },
      },
    },
    {
      bounds: {
        maximum: {
          expression: { components: [{ unit: "hours", value: 1 }] },
          inclusive: true,
        },
      },
    },
    {
      bounds: {
        minimum: {
          expression: { components: [{ unit: "days", value: 1 }] },
          inclusive: 1,
        },
      },
    },
    {
      bounds: {
        minimum: {
          expression: { components: [{ unit: "days", value: 1 }] },
          inclusive: true,
          extra: true,
        },
      },
    },
    {
      bounds: {
        minimum: {
          expression: {
            components: [{ unit: "days", value: 1, extra: true }],
          },
          inclusive: true,
        },
      },
    },
  ])("rejects malformed v4 bounded durations: $bounds", (durationFields) => {
    const archive = JSON.parse(
      JSON.stringify(validProjectV4()),
    ) as Record<string, unknown> & {
      timelines: { durations: Record<string, unknown>[] }[];
    };
    const duration = {
      id: "invalid-bounded",
      kind: "duration",
      name: "Invalid",
      ...durationFields,
      provenance: { kind: "authored" },
    };
    archive.timelines[0]!.durations = [duration];
    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(
      ProjectArchiveError,
    );
  });

  it.each([
    {
      expression: { components: [{ unit: "days", value: 1 }] },
      bounds: { minimum: { expression: { components: [{ unit: "days", value: 1 }] }, inclusive: true } },
    },
    {},
    {
      bounds: {
        minimum: {
          expression: { components: [{ unit: "days", value: 1 }] },
          inclusive: true,
        },
        other: true,
      },
    },
    {
      bounds: {
        minimum: {
          expression: { components: [{ unit: "days", value: 1 }] },
          inclusive: true,
        },
      },
      ownerId: "owner-1",
    },
    {
      bounds: {
        minimum: {
          expression: { components: [{ unit: "days", value: 1 }] },
          inclusive: true,
        },
      },
      id: "",
    },
    {
      bounds: {
        minimum: {
          expression: { components: [{ unit: "days", value: 1 }] },
          inclusive: true,
        },
      },
      provenance: { kind: "derived" },
    },
  ])("rejects v4 durations with ambiguous or unsupported fields", (durationFields) => {
    const archive = JSON.parse(
      JSON.stringify(validProjectV4()),
    ) as Record<string, unknown> & {
      timelines: { durations: Record<string, unknown>[] }[];
    };
    archive.timelines[0]!.durations = [{
      id: "invalid-bounded",
      kind: "duration",
      name: "Invalid",
      ...durationFields,
      provenance: durationFields.provenance ?? { kind: "authored" },
    }];
    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(ProjectArchiveError);
  });

  it("counts v4 bounded durations and specifications toward the record limit", () => {
    const archive = JSON.parse(
      JSON.stringify(validProjectV4()),
    ) as Record<string, unknown> & {
      timelines: {
        name: string;
        moments: Record<string, unknown>[];
        constraints: unknown[];
        durations: Record<string, unknown>[];
        durationConstraints: unknown[];
      }[];
    };
    archive.timelines = [{
      name: "Limit",
      moments: [{
        id: "only-moment",
        kind: "moment",
        name: "Only",
        specifications: Array.from({ length: 998 }, (_, index) => ({
          kind: "unresolved",
          id: `spec-${index}`,
          provenance: { kind: "authored" },
        })),
      }],
      constraints: [],
      durations: [],
      durationConstraints: [],
    }];
    expect(() => parseProjectArchive(JSON.stringify(archive))).not.toThrow();

    archive.timelines[0]!.durations = [{
      id: "bounded-duration",
      kind: "duration",
      name: "Bounded",
      bounds: {
        minimum: {
          expression: { components: [{ unit: "days", value: 1 }] },
          inclusive: true,
        },
      },
      provenance: { kind: "authored" },
    }];
    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(
      /1000-record limit/,
    );
  });

  it("rejects v4 duration constraints with references outside the timeline", () => {
    const archive = JSON.parse(
      JSON.stringify(validProjectV4()),
    ) as {
      timelines: {
        durationConstraints: { duration: { id: string } }[];
      }[];
    };
    archive.timelines[0]!.durationConstraints[0]!.duration.id =
      "missing-duration";
    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(
      /does not reference a Duration in the same timeline/,
    );
  });

  it.each([1, 2])("keeps version %i restricted to a single exact specification", (version) => {
    const archive = mutableV3();
    archive.version = version;
    if (version === 1) {
      for (const timeline of archive.timelines) {
        delete (timeline as Partial<typeof timeline>).durations;
        delete (timeline as Partial<typeof timeline>).durationConstraints;
      }
    }
    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(
      /must contain exactly one exact date/,
    );
    archive.timelines[0]!.moments[0]!.specifications = [
      { kind: "unresolved", id: "unresolved", provenance: { kind: "authored" } },
    ];
    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(ProjectArchiveError);
  });

  it.each([
    { kind: "bounded", id: "bad", range: {}, provenance: { kind: "authored" } },
    { kind: "bounded", id: "bad", range: { minimum: null }, provenance: { kind: "authored" } },
    { kind: "bounded", id: "bad", range: { other: {} }, provenance: { kind: "authored" } },
    { kind: "bounded", id: "bad", range: { minimum: { kind: "value", value: "2023-02-29", inclusive: true } }, provenance: { kind: "authored" } },
    { kind: "bounded", id: "bad", range: { minimum: { kind: "value", value: "2024-01-01", inclusive: 1 } }, provenance: { kind: "authored" } },
    { kind: "bounded", id: "bad", range: { maximum: { kind: "value", value: "2024-01-01", inclusive: false, extra: true } }, provenance: { kind: "authored" } },
    { kind: "bounded", id: "bad", range: { maximum: { kind: "reference", reference: { kind: "duration", id: "duration-launch" }, inclusive: true } }, provenance: { kind: "authored" } },
    { kind: "bounded", id: "bad", range: { maximum: { kind: "reference", reference: { kind: "moment", id: "moment-finish", extra: true }, inclusive: true } }, provenance: { kind: "authored" } },
    { kind: "bounded", id: "bad", range: { maximum: { kind: "reference", reference: { kind: "moment", id: "" }, inclusive: true } }, provenance: { kind: "authored" } },
    { kind: "unresolved", id: "bad", value: "2024-01-01", provenance: { kind: "authored" } },
    { kind: "unresolved", id: "bad", provenance: { kind: "derived", inputs: [] } },
    { kind: "exact", id: "bad", value: "2024-01-01", provenance: { kind: "derived", inputs: [] } },
    { kind: "bounded", id: "bad", range: { minimum: { kind: "value", value: "2024-01-01", inclusive: true } }, provenance: { kind: "derived", inputs: [] } },
    { kind: "other", id: "bad", provenance: { kind: "authored" } },
  ])("rejects malformed v3 specifications: $kind", (specification) => {
    const archive = mutableV3();
    archive.timelines[0]!.moments[0]!.specifications = [specification];
    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(ProjectArchiveError);
    expect(() => stringifyProjectArchive(archive as unknown as PortableProjectV3)).toThrow(ProjectArchiveError);
  });

  it("rejects bounds referencing missing or cross-timeline Moments", () => {
    const archive = mutableV3();
    const timeline = archive.timelines[0]!;
    const other = timeline.moments.pop()!;
    archive.timelines.push({
      name: "Other",
      moments: [other],
      constraints: [],
      durations: [],
      durationConstraints: [],
    });
    const bound = {
      kind: "bounded",
      id: "cross-bound",
      range: { minimum: { kind: "reference", reference: { kind: "moment", id: other.id }, inclusive: true } },
      provenance: { kind: "authored" },
    };
    timeline.moments[0]!.specifications.push(bound);
    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(/same timeline/);
    bound.range.minimum.reference.id = "missing";
    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(/same timeline/);
  });

  it("enforces global IDs for all v3 specifications", () => {
    const archive = mutableV3();
    const timeline = archive.timelines[0]!;
    timeline.moments[0]!.specifications[1]!.id = timeline.durations[0]!.id;
    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(/duplicate domain ID/);
    timeline.moments[0]!.specifications[1]!.id = "date-finish";
    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(/duplicate domain ID/);
    timeline.moments[0]!.specifications[1]!.id = "other-spec";
    archive.timelines.push({
      name: "Other",
      moments: [{
        id: "other-moment",
        kind: "moment",
        name: "Other",
        specifications: [{ kind: "unresolved", id: "other-spec", provenance: { kind: "authored" } }],
      }],
      constraints: [],
      durations: [],
      durationConstraints: [],
    });
    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(/duplicate domain ID/);
  });

  it("counts v3 specifications towards the record limit", () => {
    const archive = mutableV3();
    const timeline = archive.timelines[0]!;
    timeline.moments = [{
      id: "only-moment",
      kind: "moment",
      name: "Only",
      specifications: Array.from({ length: 998 }, (_, i) => ({
        kind: "unresolved",
        id: `spec-${i}`,
        provenance: { kind: "authored" },
      })),
    }];
    timeline.constraints = [];
    timeline.durations = [];
    timeline.durationConstraints = [];
    expect(() => parseProjectArchive(JSON.stringify(archive))).not.toThrow();
    timeline.moments[0]!.specifications.push({
      kind: "unresolved",
      id: "one-too-many",
      provenance: { kind: "authored" },
    });
    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(/1000-record limit/);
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
