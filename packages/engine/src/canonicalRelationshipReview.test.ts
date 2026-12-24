import type {
  AuthoredWorkspaceDocuments,
  DurationConstraintDocument,
  DurationDocument,
  MomentConstraintDocument,
  MomentDocument,
} from "@temporize/persistence";
import type { Id } from "../../../convex/_generated/dataModel.js";
import { describe, expect, it } from "vitest";
import { buildCanonicalTemporalModel } from "./index.js";

const authored = { kind: "authored" } as const;
const fakeId = <T extends "users" | "projects" | "timelines" | "moments" |
  "durations" | "momentConstraints" | "durationConstraints">(value: string) =>
    value as Id<T>;
const ownership = {
  ownerId: fakeId<"users">("owner"),
  projectId: fakeId<"projects">("project"),
  timelineId: fakeId<"timelines">("timeline"),
  createdAt: 1,
  updatedAt: 2,
};

function moment(id: string, specifications: NonNullable<MomentDocument["specifications"]> = []): MomentDocument {
  return {
    _id: fakeId<"moments">(`doc-${id}`),
    _creationTime: 1,
    ...ownership,
    entityId: id,
    name: id,
    specifications,
  };
}

function exact(id: string, value: string): MomentDocument {
  return moment(id, [{ kind: "exact", id: `${id}-date`, value, provenance: authored }]);
}

function bounded(id: string, lower: string, upper: string): MomentDocument {
  return moment(id, [{
    kind: "bounded",
    id: `${id}-bounds`,
    range: {
      minimum: { kind: "value", value: lower, inclusive: true },
      maximum: { kind: "value", value: upper, inclusive: true },
    },
    provenance: authored,
  }]);
}

function duration(days: number): DurationDocument {
  return {
    _id: fakeId<"durations">("duration-doc"),
    _creationTime: 1,
    ...ownership,
    entityId: "duration",
    name: "duration",
    components: [{ unit: "days", value: days }],
    provenance: authored,
  };
}

function span(id: string, start: string, end: string): DurationConstraintDocument {
  return {
    _id: fakeId<"durationConstraints">(`doc-${id}`),
    _creationTime: 1,
    ...ownership,
    constraintId: id,
    startEntityId: start,
    endEntityId: end,
    durationEntityId: "duration",
    provenance: authored,
  };
}

function order(
  id: string,
  subject: string,
  reference: string,
  relation: MomentConstraintDocument["relation"] = "before",
): MomentConstraintDocument {
  return {
    _id: fakeId<"momentConstraints">(`doc-${id}`),
    _creationTime: 1,
    ...ownership,
    constraintId: id,
    subjectEntityId: subject,
    referenceEntityId: reference,
    relation,
    provenance: authored,
  };
}

function documents(input: Partial<AuthoredWorkspaceDocuments>): AuthoredWorkspaceDocuments {
  return {
    moments: input.moments ?? [],
    durations: input.durations ?? [],
    momentConstraints: input.momentConstraints ?? [],
    durationConstraints: input.durationConstraints ?? [],
  };
}

describe("canonical relationship evaluation", () => {
  it("keeps duration relationships in an unchecked cycle unresolved", () => {
    const model = buildCanonicalTemporalModel(documents({
      moments: [moment("a"), moment("b")],
      durations: [duration(1)],
      durationConstraints: [span("ab", "a", "b"), span("ba", "b", "a")],
    }));

    expect(model.durationConstraints.map((entry) => entry.interpretation.state))
      .toEqual(["unresolved", "unresolved"]);
    expect(model.status).toMatchObject({
      completeness: "partial",
      consistency: "undetermined",
    });
  });

  it("preserves independently checked exact relationships in a cycle", () => {
    const model = buildCanonicalTemporalModel(documents({
      moments: [exact("a", "2020-01-01"), exact("b", "2020-01-01")],
      durations: [duration(0)],
      durationConstraints: [span("ab", "a", "b"), span("ba", "b", "a")],
    }));

    expect(model.durationConstraints.map((entry) => entry.interpretation.state))
      .toEqual(["consistent", "consistent"]);
    expect(model.status.consistency).toBe("consistent");
  });

  it("recognizes independently checked singleton date ranges with exclusive bounds", () => {
    const singleton = bounded("a", "2020-01-01", "2020-01-03");
    const specification = singleton.specifications?.[0];
    if (specification?.kind !== "bounded" ||
        specification.range.minimum?.kind !== "value" ||
        specification.range.maximum?.kind !== "value") {
      throw new Error("Expected literal bounds.");
    }
    specification.range.minimum.inclusive = false;
    specification.range.maximum.inclusive = false;
    const model = buildCanonicalTemporalModel(documents({
      moments: [singleton, exact("b", "2020-01-02")],
      durations: [duration(0)],
      durationConstraints: [span("ab", "a", "b"), span("ba", "b", "a")],
    }));

    expect(model.durationConstraints.map((entry) => entry.interpretation.state))
      .toEqual(["consistent", "consistent"]);
    expect(model.status).toMatchObject({
      completeness: "complete",
      consistency: "consistent",
    });
  });

  it("reports a checked contradiction even when another cyclic edge is blocked", () => {
    const model = buildCanonicalTemporalModel(documents({
      moments: [exact("a", "2020-01-01"), exact("b", "2020-01-03"), moment("c")],
      durations: [duration(1)],
      durationConstraints: [span("ab", "a", "b"), span("bc", "b", "c"), span("ca", "c", "a")],
    }));

    expect(model.durationConstraints.map((entry) => entry.interpretation.state))
      .toEqual(["contradiction", "unresolved", "unresolved"]);
    expect(model.status).toMatchObject({
      completeness: "partial",
      consistency: "contradictory",
    });
  });

  it("recognizes independently bounded dates that prove an authored order", () => {
    const model = buildCanonicalTemporalModel(documents({
      moments: [
        bounded("a", "2020-01-01", "2020-01-03"),
        bounded("b", "2020-01-05", "2020-01-07"),
      ],
      momentConstraints: [order("a-before-b", "a", "b")],
    }));

    expect(model.momentConstraints[0]?.interpretation.state).toBe("consistent");
    expect(model.status).toMatchObject({
      completeness: "complete",
      consistency: "consistent",
      resolution: "partially-resolved",
    });
  });

  it("does not claim overlapping ranges or an unchecked offset prove an order", () => {
    const overlapping = buildCanonicalTemporalModel(documents({
      moments: [
        bounded("a", "2020-01-01", "2020-01-06"),
        bounded("b", "2020-01-05", "2020-01-07"),
      ],
      momentConstraints: [order("a-before-b", "a", "b")],
    }));
    expect(overlapping.momentConstraints[0]?.interpretation.state).toBe("unresolved");
    expect(overlapping.status.consistency).toBe("undetermined");

    const withOffset = order("offset-order", "a", "b");
    withOffset.offset = {
      kind: "unresolved",
      provenance: authored,
    };
    const unresolvedOffset = buildCanonicalTemporalModel(documents({
      moments: [
        bounded("a", "2020-01-01", "2020-01-03"),
        bounded("b", "2020-01-05", "2020-01-07"),
      ],
      momentConstraints: [withOffset],
    }));
    expect(unresolvedOffset.momentConstraints[0]?.interpretation.state).toBe("unresolved");
    expect(unresolvedOffset.status.consistency).toBe("undetermined");
  });

  it("keeps an unchecked nested offset unresolved alongside an unrelated contradiction", () => {
    const unchecked = order("unchecked", "a", "b");
    unchecked.offset = {
      kind: "exact",
      expression: { components: [{ unit: "days", value: 1 }] },
      provenance: authored,
    };
    const checked = order("checked", "c", "d");
    checked.offset = {
      kind: "exact",
      expression: { components: [{ unit: "days", value: 1 }] },
      provenance: authored,
    };
    const contradictory = order("contradictory", "e", "f");
    const model = buildCanonicalTemporalModel(documents({
      moments: [
        bounded("a", "2020-01-01", "2020-01-03"),
        bounded("b", "2020-01-02", "2020-01-04"),
        exact("c", "2020-01-01"), exact("d", "2020-01-02"),
        exact("e", "2020-01-03"), exact("f", "2020-01-01"),
      ],
      momentConstraints: [unchecked, checked, contradictory],
    }));

    expect(model.momentConstraints[0]?.interpretation).toMatchObject({
      state: "unresolved",
      offset: { state: "unresolved" },
    });
    expect(model.momentConstraints[1]?.interpretation).toMatchObject({
      state: "consistent",
      offset: { state: "consistent" },
    });
    expect(model.momentConstraints[2]?.interpretation.state).toBe("contradiction");
    expect(model.status.consistency).toBe("contradictory");
  });

  it("uses inclusivity when proving strict order at a shared boundary", () => {
    const first = bounded("a", "2020-01-01", "2020-01-03");
    const specification = first.specifications?.[0];
    if (specification?.kind !== "bounded" || specification.range.maximum?.kind !== "value") {
      throw new Error("Expected a literal upper bound.");
    }
    const second = bounded("b", "2020-01-03", "2020-01-07");
    const input = {
      moments: [first, second],
      momentConstraints: [order("a-before-b", "a", "b")],
    };
    expect(buildCanonicalTemporalModel(documents(input)).momentConstraints[0]?.interpretation.state)
      .toBe("unresolved");
    specification.range.maximum.inclusive = false;
    expect(buildCanonicalTemporalModel(documents(input)).momentConstraints[0]?.interpretation.state)
      .toBe("consistent");
  });

  it("does not claim a blocked offset was checked using order-propagated dates", () => {
    const subject = moment("a", [{
      kind: "bounded",
      id: "offset-bound",
      range: {
        minimum: {
          kind: "reference",
          reference: { kind: "moment", id: "b" },
          inclusive: true,
          offset: {
            kind: "exact",
            expression: { components: [{ unit: "days", value: 3 }] },
            provenance: authored,
          },
        },
      },
      provenance: authored,
    }]);
    const model = buildCanonicalTemporalModel(documents({
      moments: [subject, moment("b"), exact("anchor", "2020-01-01")],
      durations: [duration(0)],
      durationConstraints: [span("ab", "a", "b"), span("ba", "b", "a")],
      momentConstraints: [
        order("a-at-anchor", "a", "anchor", "at"),
        order("b-at-anchor", "b", "anchor", "at"),
      ],
    }));

    expect(model.referenceRelationships[0]?.interpretation.state).toBe("unresolved");
    expect(model.status).toMatchObject({
      completeness: "partial",
      consistency: "undetermined",
    });
  });

  it("recognizes an offset checked from independently authored dates in a cycle", () => {
    const subject = exact("a", "2020-01-01");
    subject.specifications?.push({
      kind: "bounded",
      id: "offset-bound",
      range: {
        minimum: {
          kind: "reference",
          reference: { kind: "moment", id: "b" },
          inclusive: true,
          offset: {
            kind: "exact",
            expression: { components: [{ unit: "days", value: 0 }] },
            provenance: authored,
          },
        },
      },
      provenance: authored,
    });
    const model = buildCanonicalTemporalModel(documents({
      moments: [subject, exact("b", "2020-01-01")],
      durations: [duration(0)],
      durationConstraints: [span("ab", "a", "b"), span("ba", "b", "a")],
    }));

    expect(model.referenceRelationships[0]?.interpretation.state).toBe("resolved");
    expect(model.durationConstraints.map((entry) => entry.interpretation.state))
      .toEqual(["consistent", "consistent"]);
    expect(model.status.consistency).toBe("consistent");
  });

  it("reports an independently checked offset contradiction in a blocked cycle", () => {
    const subject = exact("a", "2020-01-01");
    subject.specifications?.push({
      kind: "bounded",
      id: "offset-bound",
      range: {
        minimum: {
          kind: "reference",
          reference: { kind: "moment", id: "b" },
          inclusive: true,
          offset: {
            kind: "exact",
            expression: { components: [{ unit: "days", value: 3 }] },
            provenance: authored,
          },
        },
      },
      provenance: authored,
    });
    const model = buildCanonicalTemporalModel(documents({
      moments: [subject, exact("b", "2020-01-01"), moment("c")],
      durations: [duration(0)],
      durationConstraints: [span("bc", "b", "c"), span("cb", "c", "b")],
    }));

    expect(model.referenceRelationships[0]?.interpretation.state).toBe("contradiction");
    expect(model.status).toMatchObject({
      completeness: "partial",
      consistency: "contradictory",
    });
  });
});
