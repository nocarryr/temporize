import { Temporal } from "@js-temporal/polyfill";
import { parseEntityId, type EntityKey } from "@temporize/core";
import type {
  DurationConstraintDocument,
  DurationDocument,
  MomentConstraintDocument,
  MomentDocument,
} from "@temporize/persistence";
import type { Id } from "../../../convex/_generated/dataModel.js";
import { describe, expect, it } from "vitest";
import {
  buildCanonicalTemporalModel,
  type CanonicalEntity,
  type CanonicalMoment,
} from "./index.js";

const authored = { kind: "authored" } as const;
const fakeId = <
  TableName extends
    | "users"
    | "projects"
    | "timelines"
    | "moments"
    | "durations"
    | "momentConstraints"
    | "durationConstraints",
>(value: string): Id<TableName> => value as Id<TableName>;
const ownership = {
  ownerId: fakeId<"users">("owner"),
  projectId: fakeId<"projects">("project"),
  timelineId: fakeId<"timelines">("timeline"),
  createdAt: 1,
  updatedAt: 2,
};

function moment(
  entityId: string,
  fields: Partial<Omit<MomentDocument, "_id" | "_creationTime">> = {},
): MomentDocument {
  return {
    _id: fakeId<"moments">(`document-${entityId}`),
    _creationTime: 1,
    ...ownership,
    entityId,
    name: entityId,
    specifications: [],
    ...fields,
  };
}

function duration(
  entityId: string,
  fields: Partial<Pick<DurationDocument, "components" | "bounds" | "unresolved">> =
    {},
): DurationDocument {
  return {
    _id: fakeId<"durations">(`document-${entityId}`),
    _creationTime: 1,
    ...ownership,
    entityId,
    name: entityId,
    provenance: authored,
    components: [{ unit: "months", value: 1 }],
    ...fields,
  };
}

function momentConstraint(
  constraintId: string,
  subjectEntityId: string,
  referenceEntityId: string,
  fields: Partial<
    Pick<MomentConstraintDocument, "relation" | "offset">
  > = {},
): MomentConstraintDocument {
  return {
    _id: fakeId<"momentConstraints">(`document-${constraintId}`),
    _creationTime: 1,
    ...ownership,
    constraintId,
    subjectEntityId,
    relation: "before",
    referenceEntityId,
    provenance: authored,
    ...fields,
  };
}

function durationConstraint(
  constraintId: string,
  startEntityId: string,
  endEntityId: string,
  durationEntityId: string,
): DurationConstraintDocument {
  return {
    _id: fakeId<"durationConstraints">(`document-${constraintId}`),
    _creationTime: 1,
    ...ownership,
    constraintId,
    startEntityId,
    endEntityId,
    durationEntityId,
    provenance: authored,
  };
}

function completeInput() {
  const start = moment("start", {
    assertionId: "legacy-start",
    date: "1999-01-01",
    specifications: [{
      kind: "exact",
      id: "start-date",
      value: "2020-01-31",
      provenance: authored,
    }],
  });
  const end = moment("end");
  const window = moment("window", {
    specifications: [{
      kind: "bounded",
      id: "window-bounds",
      range: {
        minimum: {
          kind: "reference",
          reference: { kind: "moment", id: "start" },
          inclusive: true,
        },
        maximum: {
          kind: "reference",
          reference: { kind: "moment", id: "end" },
          inclusive: true,
        },
      },
      provenance: authored,
    }],
  });
  const unresolved = moment("unresolved");
  const month = duration("month");
  const order = momentConstraint("start-before-end", "start", "end");
  const missing = momentConstraint(
    "end-before-missing",
    "end",
    "not-present",
  );
  const calendar = durationConstraint(
    "calendar-start-end",
    "start",
    "end",
    "month",
  );
  return {
    documents: {
      moments: [start, end, window, unresolved],
      durations: [month],
      momentConstraints: [order, missing],
      durationConstraints: [calendar],
    },
    start,
    end,
    month,
    order,
    calendar,
  };
}

describe("buildCanonicalTemporalModel", () => {
  it("constructs all categories, keeps source and authored data, and shares lookup objects", () => {
    const { documents, start, month, order, calendar } = completeInput();
    const model = buildCanonicalTemporalModel(documents);
    const canonicalStart = model.moments.find(
      (entry) => entry.authored.id === parseEntityId("start"),
    );
    const canonicalEnd = model.moments.find(
      (entry) => entry.authored.id === parseEntityId("end"),
    );
    expect(model.moments).toHaveLength(4);
    expect(model.durations).toHaveLength(1);
    expect(model.momentConstraints).toHaveLength(2);
    expect(model.durationConstraints).toHaveLength(1);
    expect(model.status).toEqual({
      completeness: "partial",
      consistency: "undetermined",
      resolution: "partially-resolved",
    });
    expect(model.analysis).not.toHaveProperty("status");
    expect(model.scope).toEqual({
      ownerId: ownership.ownerId,
      projectId: ownership.projectId,
      timelineId: ownership.timelineId,
    });

    expect(canonicalStart?.source).toEqual(start);
    expect(canonicalStart?.source).not.toBe(start);
    expect(canonicalStart?.source.date).toBe("1999-01-01");
    const exactSpecification = canonicalStart?.authored.specifications[0];
    expect(exactSpecification?.kind).toBe("exact");
    if (exactSpecification?.kind !== "exact") {
      throw new Error("Expected an exact authored specification.");
    }
    expect(exactSpecification.value).toBeInstanceOf(Temporal.PlainDate);
    expect(canonicalStart?.interpretation).toMatchObject({
      status: "exact",
      origin: "specified",
      value: Temporal.PlainDate.from("2020-01-31"),
    });
    expect(canonicalEnd?.interpretation).toMatchObject({
      status: "exact",
      origin: "derived",
      precision: "unknown",
      value: Temporal.PlainDate.from("2020-02-29"),
    });
    expect(canonicalEnd?.interpretation).not.toHaveProperty("conditional");

    const startKey = { kind: "moment", id: parseEntityId("start") } as const;
    const durationKey = {
      kind: "duration",
      id: parseEntityId("month"),
    } as const;
    const orderKey = {
      kind: "momentConstraint",
      id: parseEntityId("start-before-end"),
    } as const;
    const calendarKey = {
      kind: "durationConstraint",
      id: parseEntityId("calendar-start-end"),
    } as const;
    const unknown: EntityKey<"moment"> = {
      kind: "moment",
      id: parseEntityId("absent"),
    };
    expect(model.lookup.get(startKey)).toBe(canonicalStart);
    expect(model.lookup.get(durationKey)).toBe(model.durations[0]);
    expect(model.lookup.get(orderKey)).toBe(model.momentConstraints[0]);
    expect(model.lookup.get(calendarKey)).toBe(model.durationConstraints[0]);
    expect(model.lookup.get(unknown)).toBeUndefined();
    expect(model.lookup.has(unknown)).toBe(false);

    expect(model.durations[0]?.source).toEqual(month);
    expect(model.momentConstraints[0]?.source).toEqual(order);
    expect(model.durationConstraints[0]?.source).toEqual(calendar);
    expect(model).not.toHaveProperty("dependencies");
    expect(model.momentConstraints[0]).not.toHaveProperty("dependencies");
    expect(model.durationConstraints[0]).not.toHaveProperty("dependencies");
  });

  it("retains unresolved entities, missing endpoints, and both reference-bound sides", () => {
    const model = buildCanonicalTemporalModel(completeInput().documents);
    const unresolved = model.lookup.get({
      kind: "moment",
      id: parseEntityId("unresolved"),
    });
    expect(unresolved?.interpretation.status).toBe("unresolved");

    const missingConstraint = model.momentConstraints.find(
      (entry) => entry.authored.id === parseEntityId("end-before-missing"),
    );
    expect(missingConstraint?.reference).toEqual({
      status: "missing",
      key: { kind: "moment", id: parseEntityId("not-present") },
    });
    expect(missingConstraint?.interpretation.state).toBe("unresolved");

    const windowRelationships = model.referenceRelationships.filter(
      (relationship) =>
        relationship.source.moment.id === parseEntityId("window"),
    );
    expect(windowRelationships.map((relationship) => relationship.source.side))
      .toEqual(["minimum", "maximum"]);
    expect(windowRelationships.map((relationship) =>
      relationship.relationship.id,
    )).toEqual([
      parseEntityId("window-bounds"),
      parseEntityId("window-bounds"),
    ]);
    expect(windowRelationships[0]?.subject.status).toBe("resolved");
    expect(windowRelationships[0]?.reference.status).toBe("resolved");
    expect(windowRelationships[1]?.reference.status).toBe("resolved");
    if (
      windowRelationships[0]?.subject.status !== "resolved" ||
      windowRelationships[0]?.reference.status !== "resolved" ||
      windowRelationships[1]?.reference.status !== "resolved"
    ) {
      throw new Error("Expected resolved reference-bound endpoints.");
    }
    expect(windowRelationships[0].subject.entity.id).toBe(
      parseEntityId("window"),
    );
    expect(windowRelationships[0].reference.entity.id).toBe(
      parseEntityId("start"),
    );
    expect(windowRelationships[1].reference.entity.id).toBe(
      parseEntityId("end"),
    );
  });

  it("isolates and freezes ordinary output while preserving Temporal values", () => {
    const { documents, start } = completeInput();
    const model = buildCanonicalTemporalModel(documents);
    const canonical = model.lookup.get({
      kind: "moment",
      id: parseEntityId("start"),
    });

    start.name = "mutated after build";
    start.specifications?.push({
      kind: "unresolved",
      id: "late-specification",
      provenance: authored,
    });

    expect(canonical?.source.name).toBe("start");
    expect(canonical?.authored.name).toBe("start");
    expect(canonical?.source.specifications).toHaveLength(1);
    expect(Object.isFrozen(model)).toBe(true);
    expect(Object.isFrozen(model.moments)).toBe(true);
    expect(Object.isFrozen(canonical?.source)).toBe(true);
    expect(Object.isFrozen(canonical?.source.specifications)).toBe(true);
    expect(Object.isFrozen(model.lookup)).toBe(true);
    expect(canonical?.interpretation.status).toBe("exact");
    if (canonical?.interpretation.status !== "exact") {
      throw new Error("Expected an exact start date.");
    }
    expect(canonical.interpretation.value).toBeInstanceOf(Temporal.PlainDate);
    expect(canonical.interpretation.value.toString()).toBe("2020-01-31");
  });

  it("uses structural kind-qualified lookup without cross-kind ID uniqueness", () => {
    const sharedMoment = moment("shared", {
      specifications: [{
        kind: "exact",
        id: "shared-date",
        value: "2020-01-01",
        provenance: authored,
      }],
    });
    const end = moment("end");
    const sharedDuration = duration("shared", {
      components: [{ unit: "days", value: 1 }],
    });
    const model = buildCanonicalTemporalModel({
      moments: [sharedMoment, end],
      durations: [sharedDuration],
      momentConstraints: [],
      durationConstraints: [
        durationConstraint("shared-relationship", "shared", "end", "shared"),
      ],
    });
    const momentEntry = model.lookup.get({
      kind: "moment",
      id: parseEntityId("shared"),
    });
    const durationEntry = model.lookup.get({
      kind: "duration",
      id: parseEntityId("shared"),
    });
    expect(momentEntry?.kind).toBe("moment");
    expect(durationEntry?.kind).toBe("duration");
    expect(momentEntry).not.toBe(durationEntry);
    expect(model.analysis.calendar.cycles).toEqual({ kind: "acyclic" });
    expect(model.lookup.get({
      kind: "moment",
      id: parseEntityId("end"),
    })?.interpretation).toMatchObject({
      status: "exact",
      origin: "derived",
      value: Temporal.PlainDate.from("2020-01-02"),
    });
    expect(model.durationConstraints[0]?.interpretation.state).toBe("consistent");
    expect(model.durationConstraints[0]?.start).toMatchObject({
      status: "resolved",
      key: { kind: "moment", id: parseEntityId("shared") },
      entity: momentEntry,
    });
    expect(model.durationConstraints[0]?.duration).toMatchObject({
      status: "resolved",
      key: { kind: "duration", id: parseEntityId("shared") },
      entity: durationEntry,
    });

    const equivalentKey = {
      kind: "moment",
      id: parseEntityId("shared"),
    } as const;
    const entity: CanonicalEntity | undefined = model.lookup.get(equivalentKey);
    const momentCollection: readonly CanonicalMoment[] = model.moments;
    expect(entity).toBe(momentCollection[0]);
  });

  it("does not resolve inline offset placeholders against colliding real IDs", () => {
    const start = moment("start", {
      specifications: [{
        kind: "exact",
        id: "start-date",
        value: "2020-01-01",
        provenance: authored,
      }],
    });
    const end = moment("end");
    const offsetDurationId = "offset";
    const realDuration = duration(offsetDurationId, {
      components: [{ unit: "days", value: 99 }],
    });
    const offset = momentConstraint(
      offsetDurationId,
      "start",
      "end",
      {
        offset: {
          kind: "exact",
          expression: { components: [{ unit: "days", value: 2 }] },
          provenance: authored,
        },
      },
    );

    const model = buildCanonicalTemporalModel({
      moments: [start, end],
      durations: [realDuration],
      momentConstraints: [offset],
      durationConstraints: [],
    });
    expect(model.lookup.get({
      kind: "moment",
      id: parseEntityId("end"),
    })?.interpretation).toMatchObject({
      status: "exact",
      origin: "derived",
      value: Temporal.PlainDate.from("2020-01-03"),
    });
    expect(model.durations[0]?.authored).toMatchObject({
      expression: {
        components: [{ unit: "days", value: 99 }],
      },
    });
    expect(model.momentConstraints[0]?.authored.offset).toEqual(offset.offset);
  });

  it("rejects malformed and ambiguous same-kind input while accepting empty input", () => {
    const valid = completeInput().documents;
    expect(() =>
      buildCanonicalTemporalModel({
        ...valid,
        moments: [...valid.moments, valid.moments[0]!],
      }),
    ).toThrow("Duplicate Moment ID");
    expect(() =>
      buildCanonicalTemporalModel({
        ...valid,
        moments: valid.moments.map((entry, index) =>
          index === 0
            ? { ...entry, timelineId: fakeId<"timelines">("other") }
            : entry,
        ),
      }),
    ).toThrow("one owner, project, and timeline");
    expect(() =>
      buildCanonicalTemporalModel({
        ...valid,
        moments: [
          moment("bad-date", {
            specifications: [{
              kind: "exact",
              id: "bad-date-specification",
              value: "2020-02-30",
              provenance: authored,
            }],
          }),
        ],
        durations: [],
        momentConstraints: [],
        durationConstraints: [],
      }),
    ).toThrow(RangeError);

    const empty = buildCanonicalTemporalModel({
      moments: [],
      durations: [],
      momentConstraints: [],
      durationConstraints: [],
    });
    expect(empty.scope).toBeUndefined();
    expect(empty.status).toEqual({
      completeness: "complete",
      consistency: "consistent",
      resolution: "resolved",
    });
    expect(empty.analysis).not.toHaveProperty("status");
    expect(empty.lookup.has({
      kind: "moment",
      id: parseEntityId("anything"),
    })).toBe(false);
  });

  it("keeps a standalone unresolved Moment consistent but unresolved", () => {
    const model = buildCanonicalTemporalModel({
      moments: [moment("unknown")],
      durations: [],
      momentConstraints: [],
      durationConstraints: [],
    });

    expect(model.moments[0]?.interpretation.status).toBe("unresolved");
    expect(model.status).toEqual({
      completeness: "complete",
      consistency: "consistent",
      resolution: "unresolved",
    });
  });

  it("preserves bounded durations, offsets, references, and authored provenance", () => {
    const offset = {
      kind: "bounded",
      bounds: {
        minimum: {
          expression: { components: [{ unit: "days", value: 1 }] },
          inclusive: false,
        },
      },
      provenance: { kind: "authored", source: "offset source" },
    } satisfies NonNullable<MomentConstraintDocument["offset"]>;
    const subject = moment("subject", {
      specifications: [{
        kind: "bounded",
        id: "reference-bound",
        range: {
          minimum: {
            kind: "reference",
            reference: { kind: "moment", id: "reference" },
            inclusive: true,
            offset,
          },
        },
        provenance: { kind: "authored", source: "bound source" },
      }],
    });
    const boundedDuration: DurationDocument = {
      _id: fakeId<"durations">("bounded-duration-document"),
      _creationTime: 1,
      ...ownership,
      entityId: "bounded-duration",
      name: "bounded-duration",
      provenance: authored,
      bounds: {
        minimum: {
          expression: { components: [{ unit: "days", value: 2 }] },
          inclusive: false,
        },
        maximum: {
          expression: { components: [{ unit: "days", value: 5 }] },
          inclusive: true,
        },
      },
    };
    const order = momentConstraint("order", "subject", "reference", {
      relation: "after",
      offset,
    });
    const span = durationConstraint("span", "subject", "reference", "bounded-duration");
    const model = buildCanonicalTemporalModel({
      moments: [subject, moment("reference")],
      durations: [boundedDuration],
      momentConstraints: [order],
      durationConstraints: [span],
    });

    expect(model.moments[0]?.authored.specifications[0]).toMatchObject({
      kind: "bounded",
      range: { minimum: { kind: "reference", inclusive: true, offset } },
      provenance: { kind: "authored", source: "bound source" },
    });
    expect(model.referenceRelationships[0]?.source.endpoint).toMatchObject({
      kind: "reference",
      inclusive: true,
      offset,
    });
    expect(model.referenceRelationships[0]?.interpretation.state).toBe("unresolved");
    expect(model.durations[0]?.interpretation).toMatchObject({
      status: "bounded",
      origin: "specified",
      bounds: boundedDuration.bounds,
    });
    expect(model.durations[0]?.authored.provenance).toEqual(authored);
    expect(model.momentConstraints[0]?.authored).toMatchObject({
      offset,
      provenance: authored,
    });
    expect(model.durationConstraints[0]?.authored).toMatchObject({
      provenance: authored,
      duration: { kind: "duration", id: parseEntityId("bounded-duration") },
    });
  });
});
