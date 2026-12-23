import { parseEntityId } from "@temporize/core";
import type {
  CalendarDuration,
  CalendarDurationConstraint,
  MomentConstraint,
  MomentEntity,
} from "@temporize/core";
import type { Id } from "../../../convex/_generated/dataModel.js";
import { describe, expect, it } from "vitest";
import {
  authoredMomentSpecifications,
  toCalendarDuration,
  toDurationConstraint,
  toMomentConstraint,
  toMomentEntity,
  validateStoredDuration,
  type DurationConstraintDocument,
  type DurationDocument,
  type MomentConstraintDocument,
  type MomentDocument,
} from "./index.js";

const authored = { kind: "authored" } as const;
const sourced = { kind: "authored", source: "planner" } as const;
const entityId = (value: string) => parseEntityId(value);
const fakeId = <
  TableName extends "users" | "projects" | "timelines" | "moments" |
    "durations" | "momentConstraints" | "durationConstraints",
>(value: string): Id<TableName> => value as Id<TableName>;

const ownership = {
  ownerId: fakeId<"users">("owner"),
  projectId: fakeId<"projects">("project"),
  timelineId: fakeId<"timelines">("timeline"),
  createdAt: 1,
  updatedAt: 2,
};

function storedMoment(
  fields: Partial<Omit<MomentDocument, "_id" | "_creationTime">> = {},
): MomentDocument {
  return {
    _id: fakeId<"moments">("moment-document"),
    _creationTime: 1,
    ...ownership,
    entityId: "moment",
    name: "Moment",
    specifications: [],
    ...fields,
  };
}

function storedLegacyMoment(
  fields: Pick<MomentDocument, "assertionId" | "date"> &
    Partial<Pick<MomentDocument, "provenanceSource">>,
): MomentDocument {
  return {
    _id: fakeId<"moments">("legacy-moment-document"),
    _creationTime: 1,
    ...ownership,
    entityId: "moment",
    name: "Moment",
    ...fields,
  };
}

function storedDuration(
  fields: Partial<
    Pick<DurationDocument, "components" | "bounds" | "unresolved">
  > = {},
): DurationDocument {
  return {
    _id: fakeId<"durations">("duration-document"),
    _creationTime: 1,
    ...ownership,
    entityId: "duration",
    name: "Duration",
    provenance: sourced,
    ...fields,
  };
}

function storedMomentConstraint(
  fields: Partial<
    Omit<MomentConstraintDocument, "_id" | "_creationTime">
  > = {},
): MomentConstraintDocument {
  return {
    _id: fakeId<"momentConstraints">("moment-constraint-document"),
    _creationTime: 1,
    ...ownership,
    constraintId: "moment-constraint",
    subjectEntityId: "subject",
    relation: "before",
    referenceEntityId: "reference",
    provenance: authored,
    ...fields,
  };
}

function storedDurationConstraint(
  fields: Partial<
    Omit<DurationConstraintDocument, "_id" | "_creationTime">
  > = {},
): DurationConstraintDocument {
  return {
    _id: fakeId<"durationConstraints">("duration-constraint-document"),
    _creationTime: 1,
    ...ownership,
    constraintId: "duration-constraint",
    startEntityId: "start",
    endEntityId: "end",
    durationEntityId: "duration",
    provenance: sourced,
    ...fields,
  };
}

const boundedOffset: Extract<
  NonNullable<MomentDocument["duration"]>,
  { kind: "bounded" }
> = {
  kind: "bounded",
  bounds: {
    minimum: {
      expression: { components: [{ unit: "months", value: 1 }] },
      inclusive: false,
    },
    maximum: {
      expression: { components: [{ unit: "days", value: 20 }] },
      inclusive: true,
    },
  },
  provenance: sourced,
};

describe("authoredMomentSpecifications", () => {
  it("converts legacy exact assertions and their provenance", () => {
    const withSource = storedLegacyMoment({
      assertionId: "legacy-specification",
      date: "2024-02-29",
    });
    expect(
      authoredMomentSpecifications({
        ...withSource,
        provenanceSource: "planner",
      }),
    ).toEqual([
      {
        kind: "exact",
        id: entityId("legacy-specification"),
        value: "2024-02-29",
        provenance: sourced,
      },
    ]);
    expect(authoredMomentSpecifications(withSource)[0]?.provenance).toEqual(
      authored,
    );
  });

  it("prefers present modern specifications, including an empty list", () => {
    const modern = storedMoment({
      assertionId: "ignored-legacy-assertion",
      date: "1999-01-01",
      provenanceSource: "ignored",
      specifications: [
        {
          kind: "unresolved",
          id: "modern-specification",
          provenance: sourced,
        },
      ],
    });

    expect(authoredMomentSpecifications(modern)).toEqual([
      {
        kind: "unresolved",
        id: entityId("modern-specification"),
        provenance: sourced,
      },
    ]);
    expect(authoredMomentSpecifications(storedMoment())).toEqual([]);
  });

  it("maps modern relative endpoints, offsets, and IDs on both sides", () => {
    const moment = storedMoment({
      specifications: [
        {
          kind: "bounded",
          id: "bounded-specification",
          range: {
            minimum: {
              kind: "reference",
              reference: { kind: "moment", id: "minimum-moment" },
              inclusive: false,
              offset: boundedOffset,
            },
            maximum: {
              kind: "reference",
              reference: { kind: "moment", id: "maximum-moment" },
              inclusive: true,
              offset: {
                kind: "exact",
                expression: {
                  components: [{ unit: "days", value: 2 }],
                },
                provenance: authored,
              },
            },
          },
          provenance: sourced,
        },
        {
          kind: "bounded",
          id: "maximum-only",
          range: {
            maximum: {
              kind: "reference",
              reference: { kind: "moment", id: "missing-maximum" },
              inclusive: false,
            },
          },
          provenance: authored,
        },
      ],
    });

    expect(authoredMomentSpecifications(moment)).toEqual([
      {
        kind: "bounded",
        id: entityId("bounded-specification"),
        range: {
          minimum: {
            kind: "reference",
            reference: {
              kind: "moment",
              id: entityId("minimum-moment"),
            },
            inclusive: false,
            offset: boundedOffset,
          },
          maximum: {
            kind: "reference",
            reference: {
              kind: "moment",
              id: entityId("maximum-moment"),
            },
            inclusive: true,
            offset: {
              kind: "exact",
              expression: { components: [{ unit: "days", value: 2 }] },
              provenance: authored,
            },
          },
        },
        provenance: sourced,
      },
      {
        kind: "bounded",
        id: entityId("maximum-only"),
        range: {
          maximum: {
            kind: "reference",
            reference: {
              kind: "moment",
              id: entityId("missing-maximum"),
            },
            inclusive: false,
          },
        },
        provenance: authored,
      },
    ]);
  });

  it("rejects legacy moments missing either exact field", () => {
    const base = storedLegacyMoment({
      assertionId: "legacy-specification",
      date: "2024-01-01",
    });
    const missingDate = { ...base };
    const missingAssertion = { ...base };
    delete missingDate.date;
    delete missingAssertion.assertionId;

    expect(() => authoredMomentSpecifications(missingDate)).toThrow(
      "Moment is missing its authored specification.",
    );
    expect(() => authoredMomentSpecifications(missingAssertion)).toThrow(
      "Moment is missing its authored specification.",
    );
  });
});

describe("toMomentEntity", () => {
  it("maps identity, authored specifications, and a present duration", () => {
    const stored = storedMoment({
      entityId: "entity",
      name: "Milestone",
      specifications: [
        {
          kind: "exact",
          id: "date",
          value: "2025-01-15",
          provenance: sourced,
        },
      ],
      duration: boundedOffset,
    });
    const expected: MomentEntity<string> = {
      id: entityId("entity"),
      kind: "moment",
      name: "Milestone",
      specifications: [
        {
          kind: "exact",
          id: entityId("date"),
          value: "2025-01-15",
          provenance: sourced,
        },
      ],
      duration: boundedOffset,
    };

    expect(toMomentEntity(stored)).toEqual(expected);
  });

  it("omits a duration property when none is stored", () => {
    const converted = toMomentEntity(storedMoment());

    expect(converted).toEqual({
      id: entityId("moment"),
      kind: "moment",
      name: "Moment",
      specifications: [],
    });
    expect(converted).not.toHaveProperty("duration");
  });
});

describe("stored duration adapters", () => {
  it("validates and maps exact durations", () => {
    const stored = storedDuration({
      components: [{ unit: "weeks", value: 2 }],
    });

    expect(() => validateStoredDuration(stored)).not.toThrow();
    expect(toCalendarDuration(stored)).toEqual({
      id: entityId("duration"),
      kind: "duration",
      name: "Duration",
      expression: { components: [{ unit: "weeks", value: 2 }] },
      provenance: sourced,
    } satisfies CalendarDuration);
  });

  it("validates and maps bounded durations", () => {
    const stored = storedDuration({
      bounds: boundedOffset.bounds,
    });

    expect(() => validateStoredDuration(stored)).not.toThrow();
    expect(toCalendarDuration(stored)).toEqual({
      id: entityId("duration"),
      kind: "duration",
      name: "Duration",
      bounds: boundedOffset.bounds,
      provenance: sourced,
    } satisfies CalendarDuration);
  });

  it("validates and maps unresolved durations", () => {
    const stored = storedDuration({
      unresolved: true,
    });

    expect(() => validateStoredDuration(stored)).not.toThrow();
    expect(toCalendarDuration(stored)).toEqual({
      id: entityId("duration"),
      kind: "duration",
      name: "Duration",
      unresolved: true,
      provenance: sourced,
    } satisfies CalendarDuration);
  });

  it("rejects missing and every pair of conflicting variants", () => {
    const variants = [
      storedDuration(),
      storedDuration({
        components: [{ unit: "days", value: 1 }],
        bounds: boundedOffset.bounds,
      }),
      storedDuration({
        bounds: boundedOffset.bounds,
        unresolved: true,
      }),
      storedDuration({
        components: [{ unit: "days", value: 1 }],
        unresolved: true,
      }),
      storedDuration({
        components: [{ unit: "days", value: 1 }],
        bounds: boundedOffset.bounds,
        unresolved: true,
      }),
    ];

    for (const stored of variants) {
      expect(() => validateStoredDuration(stored)).toThrow(
        "Duration must have exactly one specification.",
      );
      expect(() => toCalendarDuration(stored)).toThrow(
        "Duration must have exactly one specification.",
      );
    }
  });
});

describe("relationship adapters", () => {
  it("maps Moment relationships with IDs, provenance, and an offset", () => {
    const stored = storedMomentConstraint({
      constraintId: "before",
      subjectEntityId: "missing-subject",
      referenceEntityId: "missing-reference",
      relation: "before",
      offset: boundedOffset,
      provenance: sourced,
    });

    expect(toMomentConstraint(stored)).toEqual({
      id: entityId("before"),
      subject: { kind: "moment", id: entityId("missing-subject") },
      relation: "before",
      reference: { kind: "moment", id: entityId("missing-reference") },
      offset: boundedOffset,
      provenance: sourced,
    } satisfies MomentConstraint);
  });

  it("omits absent offsets and retains missing relationship references", () => {
    const converted = toMomentConstraint(storedMomentConstraint({
      constraintId: "at-or-after",
      subjectEntityId: "unknown-subject",
      referenceEntityId: "unknown-reference",
      relation: "atOrAfter",
    }));

    expect(converted).toEqual({
      id: entityId("at-or-after"),
      subject: { kind: "moment", id: entityId("unknown-subject") },
      relation: "atOrAfter",
      reference: { kind: "moment", id: entityId("unknown-reference") },
      provenance: authored,
    } satisfies MomentConstraint);
    expect(converted).not.toHaveProperty("offset");
  });

  it("maps Duration relationships without requiring referenced documents", () => {
    const converted = toDurationConstraint(storedDurationConstraint({
      constraintId: "duration-link",
      startEntityId: "missing-start",
      endEntityId: "missing-end",
      durationEntityId: "missing-duration",
    }));

    expect(converted).toEqual({
      id: entityId("duration-link"),
      start: { kind: "moment", id: entityId("missing-start") },
      end: { kind: "moment", id: entityId("missing-end") },
      duration: { kind: "duration", id: entityId("missing-duration") },
      provenance: sourced,
    } satisfies CalendarDurationConstraint);
  });
});
