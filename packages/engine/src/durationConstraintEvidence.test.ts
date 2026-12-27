import { Temporal } from "@js-temporal/polyfill";
import type { Id } from "../../../convex/_generated/dataModel.js";
import type {
  DurationConstraintDocument,
  DurationDocument,
  MomentDocument,
} from "@temporize/persistence";
import { parseEntityId } from "@temporize/core";
import { describe, expect, it } from "vitest";
import {
  analyzeDurationConstraintDiagnosticEvidence,
  buildCanonicalTemporalModel,
  type CanonicalDurationConstraint,
} from "./index.js";

const authored = { kind: "authored" } as const;
const fakeId = <
  TableName extends
    | "users"
    | "projects"
    | "timelines"
    | "moments"
    | "durations"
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
  date?: string,
): MomentDocument {
  return {
    _id: fakeId<"moments">(`document-${entityId}`),
    _creationTime: 1,
    ...ownership,
    entityId,
    name: entityId,
    specifications: date === undefined
      ? []
      : [{
          kind: "exact",
          id: `${entityId}-date`,
          value: date,
          provenance: authored,
        }],
  };
}

function durationMetadata(entityId: string) {
  return {
    _id: fakeId<"durations">(`document-${entityId}`),
    _creationTime: 1,
    ...ownership,
    entityId,
    name: entityId,
    provenance: authored,
  };
}

function duration(entityId: string, days: number): DurationDocument {
  return {
    ...durationMetadata(entityId),
    components: [{ unit: "days", value: days }],
  };
}

function durationConstraint(
  constraintId: string,
  startEntityId: string,
  endEntityId: string,
): DurationConstraintDocument {
  return {
    _id: fakeId<"durationConstraints">(`document-${constraintId}`),
    _creationTime: 1,
    ...ownership,
    constraintId,
    startEntityId,
    endEntityId,
    durationEntityId: "span",
    provenance: authored,
  };
}

function relationship({
  start = "2020-01-10",
  end = "2020-01-05",
  days = 3,
  startId = "start",
  endId = "end",
  includeEnd = true,
}: {
  start?: string;
  end?: string;
  days?: number;
  startId?: string;
  endId?: string;
  includeEnd?: boolean;
} = {}): CanonicalDurationConstraint {
  const model = buildCanonicalTemporalModel({
    moments: [
      moment(startId, start),
      ...(includeEnd && endId !== startId ? [moment(endId, end)] : []),
    ],
    durations: [duration("span", days)],
    momentConstraints: [],
    durationConstraints: [
      durationConstraint("relationship", startId, endId),
    ],
  });
  const result = model.durationConstraints[0];
  if (result === undefined) throw new Error("Expected relationship.");
  return result;
}

describe("analyzeDurationConstraintDiagnosticEvidence", () => {
  it("retains canonical status separately while returning expected-end and signed elapsed evidence", () => {
    const constraint = relationship();
    const result = analyzeDurationConstraintDiagnosticEvidence(constraint);

    expect(constraint.interpretation.state).toBe("contradiction");
    expect(result.expectedEnd).toMatchObject({
      kind: "calculated",
      evaluation: {
        expectedEnd: Temporal.PlainDate.from("2020-01-13"),
        provenance: {
          kind: "derived",
          method: "calendar-duration-constraint",
        },
      },
      inputs: {
        start: {
          kind: "canonical-exact",
          origin: "specified",
        },
      },
    });
    if (result.expectedEnd.kind !== "calculated" ||
        !("expectedEnd" in result.expectedEnd.evaluation)) {
      throw new Error("Expected an exact end evaluation.");
    }
    expect(result.expectedEnd.evaluation.expectedEnd.toString()).toBe("2020-01-13");
    expect(result.signedElapsedDays).toMatchObject({
      kind: "calculated",
      calculation: { elapsedDays: -5 },
    });
  });

  it("uses a canonical derived start for expected end but not for elapsed days", () => {
    const model = buildCanonicalTemporalModel({
      moments: [
        moment("a", "2020-01-10"),
        moment("b"),
        moment("c"),
      ],
      durations: [duration("span", 3)],
      momentConstraints: [],
      durationConstraints: [
        durationConstraint("a-to-b", "a", "b"),
        durationConstraint("b-to-c", "b", "c"),
      ],
    });
    const bToC = model.durationConstraints.find(
      (constraint) => constraint.id === parseEntityId("b-to-c"),
    );
    if (bToC === undefined) throw new Error("Expected B-to-C relationship.");
    const result = analyzeDurationConstraintDiagnosticEvidence(bToC);

    expect(result.expectedEnd).toMatchObject({
      kind: "calculated",
      inputs: {
        start: {
          kind: "canonical-exact",
          origin: "derived",
        },
      },
    });
    expect(result.signedElapsedDays).toEqual({
      kind: "unavailable",
      reason: "missing-start-authored-exact",
    });
  });

  it("uses one authored exact fallback only for a contradictory canonical start", () => {
    const constraint = relationship();
    if (constraint.start.status === "missing") throw new Error("Expected start.");
    const interpretation = {
      status: "contradiction",
      origin: "specified",
      provenance: [],
      diagnostics: [],
    } as const;
    const result = analyzeDurationConstraintDiagnosticEvidence({
      ...constraint,
      start: {
        ...constraint.start,
        entity: { ...constraint.start.entity, interpretation },
      },
    });

    expect(result.expectedEnd).toMatchObject({
      kind: "calculated",
      inputs: {
        start: {
          kind: "authored-exact-fallback",
          origin: "specified",
          value: Temporal.PlainDate.from("2020-01-10"),
        },
      },
    });
    if (result.expectedEnd.kind !== "calculated") {
      throw new Error("Expected a calculated end.");
    }
    expect(result.expectedEnd.inputs.start.value.toString()).toBe("2020-01-10");
  });

  it("preserves missing targets and unresolved durations as unavailable evidence", () => {
    const missing = analyzeDurationConstraintDiagnosticEvidence(
      relationship({ includeEnd: false }),
    );
    expect(missing.expectedEnd).toEqual({
      kind: "unavailable",
      reason: "missing-target",
    });
    expect(missing.signedElapsedDays).toEqual({
      kind: "unavailable",
      reason: "missing-target",
    });

    const model = buildCanonicalTemporalModel({
      moments: [moment("start", "2020-01-10"), moment("end", "2020-01-13")],
      durations: [{ ...durationMetadata("span"), unresolved: true }],
      momentConstraints: [],
      durationConstraints: [durationConstraint("relationship", "start", "end")],
    });
    const constraint = model.durationConstraints[0];
    if (constraint === undefined) throw new Error("Expected relationship.");
    expect(analyzeDurationConstraintDiagnosticEvidence(constraint).expectedEnd)
      .toEqual({ kind: "unavailable", reason: "unresolved-duration" });

    const missingAnchor = buildCanonicalTemporalModel({
      moments: [moment("start"), moment("end")],
      durations: [duration("span", 3)],
      momentConstraints: [],
      durationConstraints: [durationConstraint("relationship", "start", "end")],
    }).durationConstraints[0];
    if (missingAnchor === undefined) throw new Error("Expected relationship.");
    expect(analyzeDurationConstraintDiagnosticEvidence(missingAnchor))
      .toMatchObject({
        expectedEnd: { kind: "unavailable", reason: "missing-start" },
        signedElapsedDays: {
          kind: "unavailable",
          reason: "missing-start-authored-exact",
        },
      });
  });

  it("returns bounded expected-end ranges with the Engine provenance", () => {
    const model = buildCanonicalTemporalModel({
      moments: [moment("start", "2020-01-10"), moment("end")],
      durations: [{
        ...durationMetadata("span"),
        bounds: {
          minimum: {
            inclusive: true,
            expression: { components: [{ unit: "days", value: 2 }] },
          },
          maximum: {
            inclusive: false,
            expression: { components: [{ unit: "days", value: 5 }] },
          },
        },
      }],
      momentConstraints: [],
      durationConstraints: [durationConstraint("relationship", "start", "end")],
    });
    const constraint = model.durationConstraints[0];
    if (constraint === undefined) throw new Error("Expected relationship.");
    const result = analyzeDurationConstraintDiagnosticEvidence(constraint);

    expect(result.expectedEnd).toMatchObject({
      kind: "calculated",
      evaluation: {
        evaluation: {
          range: {
            lower: {
              inclusive: true,
              value: Temporal.PlainDate.from("2020-01-12"),
            },
            upper: {
              inclusive: false,
              value: Temporal.PlainDate.from("2020-01-15"),
            },
          },
        },
        provenance: {
          kind: "derived",
          method: "bounded-calendar-duration-constraint",
        },
      },
    });
    if (result.expectedEnd.kind !== "calculated" ||
        !("range" in result.expectedEnd.evaluation.evaluation)) {
      throw new Error("Expected a bounded end evaluation.");
    }
    const range = result.expectedEnd.evaluation.evaluation.range;
    expect(range.lower?.value.toString()).toBe("2020-01-12");
    expect(range.upper?.value.toString()).toBe("2020-01-15");
  });

  it("retains the existing zero-day self relation and reports calculation failures", () => {
    const self = relationship({ startId: "same", endId: "same" });
    const selfResult = analyzeDurationConstraintDiagnosticEvidence(self);
    expect(selfResult.signedElapsedDays).toMatchObject({
      kind: "calculated",
      calculation: { elapsedDays: 0 },
    });

    if (self.duration.status === "missing") throw new Error("Expected duration.");
    const failed = analyzeDurationConstraintDiagnosticEvidence({
      ...self,
      duration: {
        ...self.duration,
        entity: {
          ...self.duration.entity,
          authored: {
            ...self.duration.entity.authored,
            id: parseEntityId("other"),
          },
        },
      },
    });
    expect(failed.expectedEnd.kind).toBe("calculation-failed");
    if (failed.expectedEnd.kind !== "calculation-failed") {
      throw new Error("Expected calculation failure.");
    }
    expect(failed.expectedEnd.error).toBe(
      "Duration does not match the constraint reference.",
    );
    expect(failed.expectedEnd.cause).toBeInstanceOf(Error);
  });
});
