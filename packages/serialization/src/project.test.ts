import { parseEntityId } from "@temporize/core";
import { describe, expect, it } from "vitest";
import {
  parseProjectArchive,
  ProjectArchiveError,
  stringifyProjectArchive,
} from "./index.js";
import type { PortableProject } from "./types.js";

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

describe("project archive serialization", () => {
  it("round-trips IDs, dates, typed references, and authored provenance", () => {
    const project = validProject();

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

  it.each([0, 2, "1"])("rejects an unsupported version: %j", (version) => {
    const archive = asJsonValue(validProject());
    archive.version = version;

    expect(() => parseProjectArchive(JSON.stringify(archive))).toThrow(
      /unsupported archive version/,
    );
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
