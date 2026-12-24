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
});
