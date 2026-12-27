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

function documents(
  input: Partial<AuthoredWorkspaceDocuments> = {},
): AuthoredWorkspaceDocuments {
  return {
    moments: input.moments ?? [],
    durations: input.durations ?? [],
    momentConstraints: input.momentConstraints ?? [],
    durationConstraints: input.durationConstraints ?? [],
  };
}

function exactMoment(entityId: string, value: string): MomentDocument {
  return {
    _id: fakeId<"moments">(`document-${entityId}`),
    _creationTime: 1,
    ...ownership,
    entityId,
    name: entityId,
    specifications: [{
      kind: "exact",
      id: `${entityId}-date`,
      value,
      provenance: authored,
    }],
  };
}

function unresolvedMoment(entityId: string): MomentDocument {
  return {
    _id: fakeId<"moments">(`document-${entityId}`),
    _creationTime: 1,
    ...ownership,
    entityId,
    name: entityId,
    specifications: [{
      kind: "unresolved",
      id: `${entityId}-unknown`,
      provenance: authored,
    }],
  };
}

function boundedMoment(entityId: string, minimum: string, maximum: string): MomentDocument {
  return {
    ...unresolvedMoment(entityId),
    specifications: [{
      kind: "bounded",
      id: `${entityId}-range`,
      range: {
        minimum: { kind: "value", value: minimum, inclusive: true },
        maximum: { kind: "value", value: maximum, inclusive: true },
      },
      provenance: authored,
    }],
  };
}

function exactDuration(entityId: string): DurationDocument {
  return {
    _id: fakeId<"durations">(`document-${entityId}`),
    _creationTime: 1,
    ...ownership,
    entityId,
    name: entityId,
    provenance: authored,
    components: [{ unit: "days", value: 1 }],
  };
}

function unresolvedDuration(entityId: string): DurationDocument {
  return {
    _id: fakeId<"durations">(`document-${entityId}`),
    _creationTime: 1,
    ...ownership,
    entityId,
    name: entityId,
    provenance: authored,
    unresolved: true,
  };
}

function boundedDuration(
  entityId: string,
  minimum: {
    unit: "days" | "weeks" | "months";
    value: number;
  },
  maximum: {
    unit: "days" | "weeks" | "months";
    value: number;
  },
): DurationDocument {
  return {
    _id: fakeId<"durations">(`document-${entityId}`),
    _creationTime: 1,
    ...ownership,
    entityId,
    name: entityId,
    provenance: authored,
    bounds: {
      minimum: {
        expression: { components: [minimum] },
        inclusive: true,
      },
      maximum: {
        expression: { components: [maximum] },
        inclusive: true,
      },
    },
  };
}

function momentConstraint(
  constraintId: string,
  subjectEntityId: string,
  referenceEntityId: string,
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

function expectStatus(
  model: ReturnType<typeof buildCanonicalTemporalModel>,
  status: {
    completeness: "complete" | "partial";
    consistency: "consistent" | "contradictory" | "undetermined";
    resolution: "resolved" | "partially-resolved" | "unresolved";
  },
) {
  expect(model.status).toEqual(status);
  expect(model.analysis).not.toHaveProperty("status");
}

describe("canonical analysis status dimensions", () => {
  it("treats an empty model as complete, consistent, and resolved", () => {
    expectStatus(buildCanonicalTemporalModel(documents()), {
      completeness: "complete",
      consistency: "consistent",
      resolution: "resolved",
    });
  });

  it("treats a completely resolved, consistent model as resolved", () => {
    const model = buildCanonicalTemporalModel(documents({
      moments: [
        exactMoment("start", "2020-01-01"),
        exactMoment("end", "2020-01-02"),
      ],
      durations: [exactDuration("one-day")],
      durationConstraints: [
        durationConstraint("span", "start", "end", "one-day"),
      ],
    }));

    expectStatus(model, {
      completeness: "complete",
      consistency: "consistent",
      resolution: "resolved",
    });
  });

  it("does not make an unreferenced explicitly unresolved Duration partial or inconsistent", () => {
    const model = buildCanonicalTemporalModel(documents({
      moments: [exactMoment("known", "2020-01-01")],
      durations: [unresolvedDuration("unused-duration")],
    }));

    expectStatus(model, {
      completeness: "complete",
      consistency: "consistent",
      resolution: "partially-resolved",
    });
  });

  it("reports mixed resolved and unresolved entities independently", () => {
    const model = buildCanonicalTemporalModel(documents({
      moments: [
        exactMoment("known", "2020-01-01"),
        unresolvedMoment("unknown"),
      ],
      durations: [exactDuration("known-duration")],
    }));

    expectStatus(model, {
      completeness: "complete",
      consistency: "consistent",
      resolution: "partially-resolved",
    });
  });

  it("makes a missing endpoint partial and consistency undetermined", () => {
    const model = buildCanonicalTemporalModel(documents({
      moments: [exactMoment("known", "2020-01-01")],
      momentConstraints: [
        momentConstraint("known-before-missing", "known", "missing"),
      ],
    }));

    expectStatus(model, {
      completeness: "partial",
      consistency: "undetermined",
      resolution: "partially-resolved",
    });
  });

  it("retains a real contradiction in otherwise partial analysis", () => {
    const sharedId = "ambiguous-relationship";
    const model = buildCanonicalTemporalModel(documents({
      moments: [
        exactMoment("start", "2020-01-01"),
        exactMoment("end", "2020-01-03"),
        exactMoment("later", "2020-01-02"),
        exactMoment("earlier", "2020-01-01"),
        exactMoment("independent", "2020-05-01"),
      ],
      durations: [exactDuration("one-day")],
      momentConstraints: [
        momentConstraint("known-contradiction", "later", "earlier"),
        momentConstraint(sharedId, "start", "end"),
      ],
      durationConstraints: [
        durationConstraint(sharedId, "start", "end", "one-day"),
      ],
    }));

    expect(model.momentConstraints[0]?.interpretation.state).toBe(
      "contradiction",
    );
    expect(model.durationConstraints[0]?.interpretation.diagnostics)
      .toContainEqual(expect.objectContaining({
        reason: "ambiguous-analysis-identity",
      }));
    expectStatus(model, {
      completeness: "partial",
      consistency: "contradictory",
      resolution: "partially-resolved",
    });
  });

  it("does not assign an ambiguous same-ID diagnostic to either relationship", () => {
    const sharedId = "shared-relationship-id";
    const model = buildCanonicalTemporalModel(documents({
      moments: [
        exactMoment("start", "2020-01-01"),
        exactMoment("end", "2020-01-03"),
      ],
      durations: [exactDuration("one-day")],
      momentConstraints: [
        momentConstraint(sharedId, "start", "end"),
      ],
      durationConstraints: [
        durationConstraint(sharedId, "start", "end", "one-day"),
      ],
    }));

    expect(model.momentConstraints[0]?.interpretation.state).toBe("consistent");
    expect(model.durationConstraints[0]?.interpretation).toMatchObject({
      state: "unresolved",
      diagnostics: [{
        reason: "ambiguous-analysis-identity",
      }],
    });
    expectStatus(model, {
      completeness: "partial",
      consistency: "undetermined",
      resolution: "partially-resolved",
    });
  });

  it("does not attribute diagnostics between separate assertions sharing an ID", () => {
    const makeSubject = (entityId: string, value: string): MomentDocument => ({
      ...exactMoment(entityId, value),
      specifications: [
        {
          kind: "exact",
          id: `${entityId}-date`,
          value,
          provenance: authored,
        },
        {
          kind: "bounded",
          id: "shared-assertion",
          range: {
            minimum: {
              kind: "reference",
              reference: { kind: "moment", id: "reference" },
              inclusive: true,
            },
          },
          provenance: authored,
        },
      ],
    });
    const model = buildCanonicalTemporalModel(documents({
      moments: [
        exactMoment("reference", "2020-01-02"),
        makeSubject("first", "2020-01-01"),
        makeSubject("second", "2020-01-03"),
      ],
    }));

    expect(model.referenceRelationships.map((entry) => entry.interpretation.state))
      .toEqual(["unresolved", "unresolved"]);
    expectStatus(model, {
      completeness: "partial",
      consistency: "undetermined",
      resolution: "partially-resolved",
    });
  });

  it("reports a proven two-sided bound cycle despite unrelated incomplete analysis", () => {
    const subject: MomentDocument = {
      ...unresolvedMoment("subject"),
      specifications: [{
        kind: "bounded",
        id: "two-sided-bound",
        range: {
          minimum: {
            kind: "reference",
            reference: { kind: "moment", id: "reference" },
            inclusive: false,
          },
          maximum: {
            kind: "reference",
            reference: { kind: "moment", id: "reference" },
            inclusive: true,
          },
        },
        provenance: authored,
      }],
    };
    const model = buildCanonicalTemporalModel(documents({
      moments: [subject, unresolvedMoment("reference")],
      momentConstraints: [momentConstraint("missing", "subject", "absent")],
    }));

    expect(model.analysis.orderConsistency.kind).toBe("contradiction");
    expect(model.status).toMatchObject({
      completeness: "partial",
      consistency: "contradictory",
    });
  });

  it("proves standalone reversed day and week bounds contradictory", () => {
    const model = buildCanonicalTemporalModel(documents({
      durations: [
        boundedDuration(
          "reversed",
          { unit: "weeks", value: 1 },
          { unit: "days", value: 6 },
        ),
      ],
    }));

    expect(model.durations[0]?.interpretation.status).toBe("bounded");
    expectStatus(model, {
      completeness: "complete",
      consistency: "contradictory",
      resolution: "resolved",
    });
  });

  it("applies discrete-date semantics to exclusive Duration bounds", () => {
    const duration = boundedDuration(
      "empty-integer-range",
      { unit: "days", value: 1 },
      { unit: "days", value: 2 },
    );
    if (duration.bounds?.minimum !== undefined) {
      duration.bounds.minimum.inclusive = false;
    }
    if (duration.bounds?.maximum !== undefined) {
      duration.bounds.maximum.inclusive = false;
    }
    const model = buildCanonicalTemporalModel(documents({
      durations: [duration],
    }));

    expectStatus(model, {
      completeness: "complete",
      consistency: "contradictory",
      resolution: "resolved",
    });
  });

  it("does not compare anchor-dependent standalone bounds", () => {
    const model = buildCanonicalTemporalModel(documents({
      durations: [
        boundedDuration(
          "calendar-bounds",
          { unit: "months", value: 1 },
          { unit: "days", value: 1 },
        ),
      ],
    }));

    expectStatus(model, {
      completeness: "complete",
      consistency: "undetermined",
      resolution: "resolved",
    });
  });

  it("uses an exact relationship to establish anchor-dependent Duration bounds", () => {
    const calendarBounds = boundedDuration(
      "calendar",
      { unit: "months", value: 1 },
      { unit: "months", value: 2 },
    );
    const model = buildCanonicalTemporalModel(documents({
      moments: [exactMoment("start", "2020-01-01"), exactMoment("end", "2020-02-01")],
      durations: [calendarBounds],
      durationConstraints: [durationConstraint("checked", "start", "end", "calendar")],
    }));

    expect(model.durationConstraints[0]?.interpretation.state).toBe("consistent");
    expect(model.status.consistency).toBe("consistent");

    const extra = buildCanonicalTemporalModel(documents({
      moments: [exactMoment("start", "2020-01-01"), exactMoment("end", "2020-02-01")],
      durations: [calendarBounds, boundedDuration(
        "unanchored", { unit: "months", value: 1 }, { unit: "days", value: 1 },
      )],
      durationConstraints: [durationConstraint("checked", "start", "end", "calendar")],
    }));
    expect(extra.status.consistency).toBe("undetermined");

    const invalid = buildCanonicalTemporalModel(documents({
      moments: [exactMoment("start", "2020-01-01"), exactMoment("end", "2020-04-01")],
      durations: [calendarBounds],
      durationConstraints: [durationConstraint("checked", "start", "end", "calendar")],
    }));
    expect(invalid.status.consistency).toBe("contradictory");
  });

  it("does not infer a shared bounded Duration from incompatible local relationships", () => {
    const model = buildCanonicalTemporalModel(documents({
      moments: [
        exactMoment("a", "2020-01-01"), exactMoment("b", "2020-01-03"),
        exactMoment("c", "2020-02-01"), exactMoment("d", "2020-02-04"),
      ],
      durations: [boundedDuration("shared", { unit: "days", value: 1 }, { unit: "days", value: 5 })],
      durationConstraints: [
        durationConstraint("ab", "a", "b", "shared"),
        durationConstraint("cd", "c", "d", "shared"),
      ],
    }));
    expect(model.durationConstraints.map((entry) => entry.interpretation.state))
      .toEqual(["consistent", "consistent"]);
    expect(model.status.consistency).toBe("undetermined");
  });

  it("can establish a shared exact Duration across several relationships", () => {
    const model = buildCanonicalTemporalModel(documents({
      moments: [
        exactMoment("a", "2020-01-01"), exactMoment("b", "2020-01-02"),
        exactMoment("c", "2020-02-01"), exactMoment("d", "2020-02-02"),
      ],
      durations: [exactDuration("one-day")],
      durationConstraints: [
        durationConstraint("ab", "a", "b", "one-day"),
        durationConstraint("cd", "c", "d", "one-day"),
      ],
    }));
    expect(model.status.consistency).toBe("consistent");
  });

  it("establishes exact witnesses through a branched derivation chain", () => {
    const names = ["a", "b", "c", "d", "e"];
    const model = buildCanonicalTemporalModel(documents({
      moments: [
        exactMoment("a", "2020-01-01"),
        ...names.slice(1).map(unresolvedMoment),
        unresolvedMoment("branch"),
      ],
      durations: [exactDuration("one-day")],
      durationConstraints: [
        ...names.slice(1).map((name, index) =>
          durationConstraint(`edge-${name}`, names[index]!, name, "one-day")),
        durationConstraint("branch-edge", "c", "branch", "one-day"),
      ],
    }));
    expect(model.moments.find((moment) => moment.id === "branch")?.interpretation.status)
      .toBe("exact");
    expect(model.status.consistency).toBe("consistent");
  });

  it("does not infer a shared date from independently feasible inline spans", () => {
    const withSpan = (
      id: string, reference: string,
      minimum: { unit: "months" | "days"; value: number },
      maximum: { unit: "months" | "days"; value: number },
    ): MomentDocument => ({
      ...boundedMoment(id, "2021-01-01", "2021-02-28"),
      specifications: [
        ...(boundedMoment(id, "2021-01-01", "2021-02-28").specifications ?? []),
        {
          kind: "bounded", id: `${id}-reference`,
          range: { minimum: {
            kind: "reference", reference: { kind: "moment", id: reference }, inclusive: true,
          } },
          provenance: authored,
        },
      ],
      duration: {
        kind: "bounded",
        bounds: {
          minimum: { expression: { components: [minimum] }, inclusive: true },
          maximum: { expression: { components: [maximum] }, inclusive: true },
        },
        provenance: authored,
      },
    });
    const model = buildCanonicalTemporalModel(documents({
      moments: [
        withSpan("a", "b", { unit: "months", value: 1 }, { unit: "days", value: 28 }),
        withSpan("b", "a", { unit: "days", value: 31 }, { unit: "months", value: 1 }),
      ],
    }));
    expect(model.moments.every((moment) => moment.span?.kind === "bounded")).toBe(true);
    expect(model.status.consistency).not.toBe("consistent");
  });

  it("does not establish an infeasible bounded strict-order chain", () => {
    const names = ["a", "b", "c", "d", "e"];
    const moments = names.map((name, index): MomentDocument => {
      const base = boundedMoment(name, "2020-01-01", "2020-01-04");
      const predecessor = names[index - 1];
      return predecessor === undefined ? base : {
        ...base,
        specifications: [...(base.specifications ?? []), {
          kind: "bounded", id: `${name}-after`,
          range: { minimum: {
            kind: "reference", reference: { kind: "moment", id: predecessor }, inclusive: false,
          } },
          provenance: authored,
        }],
      };
    });
    const model = buildCanonicalTemporalModel(documents({ moments }));
    expect(model.status.consistency).not.toBe("consistent");
  });

  it("keeps correlated range resolution from establishing consistency", () => {
    const anchor: MomentDocument = {
      ...unresolvedMoment("anchor"),
      specifications: [{
        kind: "bounded",
        id: "anchor-range",
        range: {
          minimum: {
            kind: "value",
            value: "2020-01-01",
            inclusive: true,
          },
          maximum: {
            kind: "value",
            value: "2020-01-10",
            inclusive: true,
          },
        },
        provenance: authored,
      }],
    };
    const model = buildCanonicalTemporalModel(documents({
      moments: [
        anchor,
        unresolvedMoment("b"),
        unresolvedMoment("c"),
        unresolvedMoment("d"),
      ],
      durations: [
        exactDuration("one-day"),
        {
          ...exactDuration("two-days"),
          components: [{ unit: "days", value: 2 }],
        },
        {
          ...exactDuration("zero-days"),
          components: [{ unit: "days", value: 0 }],
        },
      ],
      durationConstraints: [
        durationConstraint("ab", "anchor", "b", "one-day"),
        durationConstraint("ac", "anchor", "c", "two-days"),
        durationConstraint("bd", "b", "d", "zero-days"),
        durationConstraint("cd", "c", "d", "zero-days"),
      ],
    }));

    expect(model.analysis.calendar.unresolved).toContainEqual(
      expect.objectContaining({ reason: "range-dependencies-unresolved" }),
    );
    expect(model.status.consistency).toBe("undetermined");
  });

  it("does not infer a witness from intersecting authored ranges", () => {
    const rangedMoment = (
      entityId: string,
      minimum: string,
      maximum: string,
    ): MomentDocument => ({
      ...unresolvedMoment(entityId),
      specifications: [{
        kind: "bounded",
        id: `${entityId}-range`,
        range: {
          minimum: { kind: "value", value: minimum, inclusive: true },
          maximum: { kind: "value", value: maximum, inclusive: true },
        },
        provenance: authored,
      }],
    });
    const model = buildCanonicalTemporalModel(documents({
      moments: [
        rangedMoment("left", "2020-01-01", "2020-01-06"),
        rangedMoment("right", "2020-01-05", "2020-01-10"),
      ],
      momentConstraints: [
        momentConstraint("overlapping-order", "left", "right"),
      ],
    }));

    expect(model.momentConstraints[0]?.interpretation.state).toBe("unresolved");
    expect(model.status.consistency).toBe("undetermined");
  });

  it("does not establish a witness when a referenced Moment is missing", () => {
    const subject: MomentDocument = {
      ...unresolvedMoment("subject"),
      specifications: [{
        kind: "bounded",
        id: "missing-floor",
        range: {
          minimum: {
            kind: "reference",
            reference: { kind: "moment", id: "missing" },
            inclusive: true,
          },
        },
        provenance: authored,
      }],
    };
    const model = buildCanonicalTemporalModel(documents({
      moments: [subject],
    }));

    expect(model.referenceRelationships[0]?.reference.status).toBe("missing");
    expect(model.status).toMatchObject({
      completeness: "partial",
      consistency: "undetermined",
    });
  });

  it("does not promote an ambiguous concrete relationship to consistent", () => {
    const sharedId = "ambiguous-concrete-id";
    const model = buildCanonicalTemporalModel(documents({
      moments: [
        exactMoment("start", "2020-01-01"),
        exactMoment("end", "2020-01-03"),
      ],
      durations: [exactDuration("one-day")],
      momentConstraints: [
        momentConstraint(sharedId, "start", "end"),
      ],
      durationConstraints: [
        durationConstraint(sharedId, "start", "end", "one-day"),
      ],
    }));

    expect(model.durationConstraints[0]?.interpretation.diagnostics)
      .toContainEqual(expect.objectContaining({
        reason: "ambiguous-analysis-identity",
      }));
    expect(model.status.consistency).toBe("undetermined");
  });

  it("establishes satisfiability despite an unreferenced unresolved span", () => {
    const floating: MomentDocument = {
      ...unresolvedMoment("floating"),
      duration: {
        kind: "exact",
        expression: { components: [{ unit: "days", value: 1 }] },
        provenance: authored,
      },
    };
    const model = buildCanonicalTemporalModel(documents({
      moments: [floating],
    }));

    expect(model.moments[0]?.span).toMatchObject({ kind: "unresolved" });
    expect(model.status).toMatchObject({
      completeness: "partial",
      consistency: "consistent",
    });
  });

  it("leaves an unanchored calendar-dependent span undetermined", () => {
    const floating: MomentDocument = {
      ...unresolvedMoment("floating-calendar-span"),
      duration: {
        kind: "bounded",
        bounds: {
          minimum: {
            expression: { components: [{ unit: "months", value: 1 }] },
            inclusive: true,
          },
          maximum: {
            expression: { components: [{ unit: "days", value: 1 }] },
            inclusive: true,
          },
        },
        provenance: authored,
      },
    };
    const model = buildCanonicalTemporalModel(documents({
      moments: [floating],
    }));

    expect(model.moments[0]?.span).toMatchObject({ kind: "unresolved" });
    expect(model.status.consistency).toBe("undetermined");
  });

  it("does not use an out-of-range floating Duration as a witness", () => {
    const floating: MomentDocument = {
      ...unresolvedMoment("floating-huge-span"),
      duration: {
        kind: "bounded",
        bounds: {
          minimum: {
            expression: { components: [{ unit: "days", value: 1_000_000_000 }] },
            inclusive: false,
          },
        },
        provenance: authored,
      },
    };
    const model = buildCanonicalTemporalModel(documents({
      moments: [floating],
    }));

    expect(model.status.consistency).toBe("undetermined");
  });

  it("does not claim a floating exclusive-empty span is satisfiable", () => {
    const floating: MomentDocument = {
      ...unresolvedMoment("floating-exclusive-span"),
      duration: {
        kind: "bounded",
        bounds: {
          minimum: {
            expression: { components: [{ unit: "days", value: 1 }] },
            inclusive: false,
          },
          maximum: {
            expression: { components: [{ unit: "days", value: 2 }] },
            inclusive: false,
          },
        },
        provenance: authored,
      },
    };
    const model = buildCanonicalTemporalModel(documents({ moments: [floating] }));
    expect(model.status.consistency).not.toBe("consistent");
  });
});
