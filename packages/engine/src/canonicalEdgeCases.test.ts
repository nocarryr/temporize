import { parseEntityId } from "@temporize/core";
import type {
  AuthoredWorkspaceDocuments,
  DurationConstraintDocument,
  DurationDocument,
  MomentConstraintDocument,
  MomentDocument,
} from "@temporize/persistence";
import type { Id } from "../../../convex/_generated/dataModel.js";
import { describe, expect, it } from "vitest";
import {
  analyzeDurationConstraintDiagnosticEvidence,
  buildCanonicalTemporalModel,
} from "./index.js";

const authored = (source: string) => ({ kind: "authored", source }) as const;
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
    provenance: authored(`${entityId}-duration`),
    ...(
      fields.components === undefined &&
      fields.bounds === undefined &&
      fields.unresolved !== true
        ? { components: [{ unit: "days" as const, value: 1 }] }
        : {}
    ),
    ...fields,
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
    provenance: authored(`${constraintId}-relationship`),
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
    provenance: authored(`${constraintId}-relationship`),
  };
}

function documents(
  input: Partial<AuthoredWorkspaceDocuments>,
): AuthoredWorkspaceDocuments {
  return {
    moments: input.moments ?? [],
    durations: input.durations ?? [],
    momentConstraints: input.momentConstraints ?? [],
    durationConstraints: input.durationConstraints ?? [],
  };
}

describe("canonical builder edge contracts", () => {
  it("canonicalizes a strict authored interval without rewriting its endpoints", () => {
    const boundedMoment = moment("strict-day", {
      specifications: [{
        kind: "bounded",
        id: "strict-day-range",
        range: {
          minimum: {
            kind: "value",
            value: "2020-01-01",
            inclusive: false,
          },
          maximum: {
            kind: "value",
            value: "2020-01-03",
            inclusive: false,
          },
        },
        provenance: authored("calendar-entry"),
      }],
    });

    const model = buildCanonicalTemporalModel(documents({
      moments: [boundedMoment],
    }));
    const canonical = model.moments[0]!;
    expect(canonical.interpretation).toMatchObject({
      status: "exact",
      origin: "specified",
      precision: "unknown",
      provenance: [],
      diagnostics: [],
    });
    if (canonical.interpretation.status !== "exact") {
      throw new Error("Expected exact interpretation.");
    }
    expect(canonical.interpretation.value.toString()).toBe("2020-01-02");
    expect(canonical.interpretation.range.lower?.inclusive).toBe(false);
    expect(canonical.interpretation.range.lower?.value.toString()).toBe("2020-01-01");
    expect(canonical.interpretation.range.upper?.inclusive).toBe(false);
    expect(canonical.interpretation.range.upper?.value.toString()).toBe("2020-01-03");
    expect(canonical.source).toEqual(boundedMoment);
    const authoredSpecification = canonical.authored.specifications[0];
    expect(authoredSpecification).toMatchObject({
      kind: "bounded",
      provenance: authored("calendar-entry"),
    });
    if (authoredSpecification?.kind !== "bounded") {
      throw new Error("Expected bounded authored specification.");
    }
    expect(authoredSpecification.range.minimum).toMatchObject({
      kind: "value",
      inclusive: false,
    });
    expect(authoredSpecification.range.maximum).toMatchObject({
      kind: "value",
      inclusive: false,
    });
    if (
      authoredSpecification.range.minimum?.kind !== "value" ||
      authoredSpecification.range.maximum?.kind !== "value"
    ) {
      throw new Error("Expected literal authored endpoints.");
    }
    expect(authoredSpecification.range.minimum.value.toString()).toBe("2020-01-01");
    expect(authoredSpecification.range.maximum.value.toString()).toBe("2020-01-03");
  });

  it("canonicalizes an established derived strict singleton", () => {
    const lower = moment("derived-lower", {
      specifications: [{
        kind: "exact",
        id: "derived-lower-date",
        value: "2020-01-01",
        provenance: authored("lower-entry"),
      }],
    });
    const upper = moment("derived-upper", {
      specifications: [{
        kind: "exact",
        id: "derived-upper-date",
        value: "2020-01-03",
        provenance: authored("upper-entry"),
      }],
    });
    const target = moment("derived-target");
    const afterLower = {
      ...momentConstraint(
        "derived-after-lower",
        "derived-target",
        "derived-lower",
      ),
      relation: "after" as const,
    };
    const beforeUpper = momentConstraint(
      "derived-before-upper",
      "derived-target",
      "derived-upper",
    );

    const model = buildCanonicalTemporalModel(documents({
      moments: [lower, target, upper],
      momentConstraints: [afterLower, beforeUpper],
    }));
    const canonical = model.lookup.get({
      kind: "moment",
      id: parseEntityId("derived-target"),
    });

    expect(canonical?.interpretation).toMatchObject({
      status: "exact",
      origin: "derived",
      precision: "unknown",
    });
    if (canonical?.interpretation.status !== "exact") {
      throw new Error("Expected exact interpretation.");
    }
    expect(canonical.interpretation.value.toString()).toBe("2020-01-02");
    expect(canonical.interpretation.range.lower?.value.toString()).toBe("2020-01-01");
    expect(canonical.interpretation.range.lower?.inclusive).toBe(false);
    expect(canonical.interpretation.range.upper?.value.toString()).toBe("2020-01-03");
    expect(canonical.interpretation.range.upper?.inclusive).toBe(false);
    expect(canonical.interpretation.provenance.flatMap((entry) =>
      entry.kind === "derived" ? entry.inputs : [],
    )).toEqual(expect.arrayContaining([
      { kind: "assertion", id: parseEntityId("derived-lower-date") },
      { kind: "assertion", id: parseEntityId("derived-upper-date") },
      { kind: "constraint", id: parseEntityId("derived-after-lower") },
      { kind: "constraint", id: parseEntityId("derived-before-upper") },
    ]));
    expect(canonical.source).toEqual(target);
    expect(canonical.authored.specifications).toEqual([]);
  });

  it("does not promote a propagated singleton from an unattained calendar envelope", () => {
    const start = moment("month-start", {
      specifications: [{
        kind: "exact",
        id: "month-start-date",
        value: "2020-01-31",
        provenance: authored("start-entry"),
      }],
    });
    const lower = moment("month-lower", {
      specifications: [{
        kind: "exact",
        id: "month-lower-date",
        value: "2020-02-29",
        provenance: authored("lower-entry"),
      }],
    });
    const upper = moment("month-upper", {
      specifications: [{
        kind: "exact",
        id: "month-upper-date",
        value: "2020-03-02",
        provenance: authored("upper-entry"),
      }],
    });
    const end = moment("month-end");
    const months = duration("month-window", {
      bounds: {
        minimum: {
          expression: { components: [{ unit: "months", value: 1 }] },
          inclusive: true,
        },
        maximum: {
          expression: { components: [{ unit: "months", value: 2 }] },
          inclusive: true,
        },
      },
    });
    const model = buildCanonicalTemporalModel(documents({
      moments: [start, lower, upper, end],
      durations: [months],
      momentConstraints: [
        {
          ...momentConstraint("end-after-lower", "month-end", "month-lower"),
          relation: "after",
        },
        momentConstraint("end-before-upper", "month-end", "month-upper"),
      ],
      durationConstraints: [
        durationConstraint(
          "month-span",
          "month-start",
          "month-end",
          "month-window",
        ),
      ],
    }));
    const canonical = model.lookup.get({
      kind: "moment",
      id: parseEntityId("month-end"),
    });

    expect(canonical?.interpretation).toMatchObject({
      status: "bounded",
      origin: "derived",
      precision: "unknown",
    });
    if (canonical?.interpretation.status !== "bounded") {
      throw new Error("Expected bounded interpretation.");
    }
    expect(canonical.interpretation.range.lower?.value.toString()).toBe("2020-02-29");
    expect(canonical.interpretation.range.upper?.value.toString()).toBe("2020-03-02");
    expect(canonical.interpretation.provenance.flatMap((entry) =>
      entry.kind === "derived" ? entry.inputs : [],
    )).toEqual(expect.arrayContaining([
      { kind: "constraint", id: parseEntityId("month-span") },
      { kind: "constraint", id: parseEntityId("end-after-lower") },
      { kind: "constraint", id: parseEntityId("end-before-upper") },
    ]));
  });

  it("preserves an independently established calendar date when a bounded source shares its endpoint", () => {
    const start = moment("start", {
      specifications: [{
        kind: "exact",
        id: "start-date",
        value: "2020-01-01",
        provenance: authored("start"),
      }],
    });
    const model = buildCanonicalTemporalModel(documents({
      moments: [start, moment("exact-end"), moment("bounded-end"), moment("next")],
      durations: [
        duration("day"),
        duration("window", {
          bounds: {
            minimum: { expression: { components: [{ unit: "days", value: 0 }] }, inclusive: true },
            maximum: { expression: { components: [{ unit: "days", value: 1 }] }, inclusive: true },
          },
        }),
      ],
      durationConstraints: [
        durationConstraint("exact-edge", "start", "exact-end", "day"),
        durationConstraint("bounded-edge", "start", "bounded-end", "window"),
        durationConstraint("next-edge", "exact-end", "next", "day"),
      ],
      momentConstraints: [{
        ...momentConstraint("order", "exact-end", "bounded-end"),
        relation: "atOrBefore",
      }],
    }));
    const exactEnd = model.lookup.get({ kind: "moment", id: parseEntityId("exact-end") });
    const boundedEnd = model.lookup.get({ kind: "moment", id: parseEntityId("bounded-end") });
    expect(exactEnd?.interpretation).toMatchObject({ status: "exact", origin: "derived" });
    if (exactEnd?.interpretation.status !== "exact") throw new Error("Expected an exact date.");
    expect(exactEnd.interpretation.value.toString()).toBe("2020-01-02");
    expect(exactEnd.interpretation.provenance.flatMap((entry) =>
      entry.kind === "derived" ? entry.inputs : [],
    )).toEqual(expect.arrayContaining([
      { kind: "constraint", id: parseEntityId("exact-edge") },
      { kind: "constraint", id: parseEntityId("bounded-edge") },
      { kind: "constraint", id: parseEntityId("order") },
    ]));
    expect(boundedEnd?.interpretation.status).toBe("bounded");
    const nextEdge = model.durationConstraints.find((entry) => entry.id === parseEntityId("next-edge"));
    if (nextEdge === undefined) throw new Error("Expected next relationship.");
    const evidence = analyzeDurationConstraintDiagnosticEvidence(nextEdge).expectedEnd;
    expect(evidence).toMatchObject({
      kind: "calculated",
      inputs: { start: { kind: "canonical-exact", origin: "derived" } },
    });
    if (evidence.kind !== "calculated" || !("expectedEnd" in evidence.evaluation)) {
      throw new Error("Expected calculated end.");
    }
    expect(evidence.evaluation.expectedEnd.toString()).toBe("2020-01-03");
  });

  it("counts meaningful bounded values as resolved without requiring exact dates", () => {
    const boundedMoment = moment("bounded", {
      specifications: [{
        kind: "bounded",
        id: "bounded-position",
        range: {
          minimum: { kind: "value", value: "2020-01-01", inclusive: true },
          maximum: { kind: "value", value: "2020-01-03", inclusive: true },
        },
        provenance: authored("position"),
      }],
    });
    const boundedDuration = duration("bounded-duration", {
      bounds: {
        minimum: {
          expression: { components: [{ unit: "days", value: 1 }] },
          inclusive: true,
        },
        maximum: {
          expression: { components: [{ unit: "days", value: 3 }] },
          inclusive: true,
        },
      },
    });

    const resolved = buildCanonicalTemporalModel(documents({
      moments: [boundedMoment],
      durations: [boundedDuration],
    }));
    expect(resolved.moments[0]?.interpretation.status).toBe("bounded");
    expect(resolved.moments[0]?.interpretation).toMatchObject({
      precision: "unknown",
    });
    expect(resolved.durations[0]?.interpretation.status).toBe("bounded");
    expect(resolved.status.resolution).toBe("resolved");

    const partial = buildCanonicalTemporalModel(documents({
      moments: [boundedMoment, moment("unknown")],
      durations: [boundedDuration],
    }));
    expect(partial.status.resolution).toBe("partially-resolved");
  });

  it("retains local span gap evidence without claiming global attainability", () => {
    const start = moment("leap-start", {
      specifications: [{
        kind: "bounded",
        id: "leap-window",
        range: {
          minimum: { kind: "value", value: "2019-02-28", inclusive: true },
          maximum: { kind: "value", value: "2019-03-01", inclusive: true },
        },
        provenance: authored("leap-window"),
      }],
      duration: {
        kind: "exact",
        expression: { components: [{ unit: "years", value: 1 }] },
        provenance: authored("one-year"),
      },
    });
    const model = buildCanonicalTemporalModel(documents({ moments: [start] }));
    expect(model.moments[0]?.span).toMatchObject({
      kind: "exact",
      precision: "known-inexact",
    });
    expect(model.status.resolution).toBe("resolved");

    const cutoff = moment("leap-cutoff", {
      specifications: [{
        kind: "exact",
        id: "cutoff-date",
        value: "2019-03-01",
        provenance: authored("cutoff"),
      }],
    });
    const narrowed = buildCanonicalTemporalModel(documents({
      moments: [start, cutoff],
      momentConstraints: [momentConstraint("before-cutoff", "leap-start", "leap-cutoff")],
    }));
    expect(narrowed.moments[0]?.span).toMatchObject({
      kind: "exact",
      precision: "unknown",
    });
  });

  it("uses the final propagated Moment range and retains narrowing inputs", () => {
    const start = moment("start", {
      specifications: [{
        kind: "exact",
        id: "start-date",
        value: "2020-01-01",
        provenance: authored("start-entry"),
      }],
    });
    const end = moment("end");
    const cutoffBase = moment("cutoff-base", {
      specifications: [{
        kind: "exact",
        id: "cutoff-base-date",
        value: "2020-01-04",
        provenance: authored("cutoff-base-entry"),
      }],
    });
    const cutoff = moment("cutoff");
    const window = duration("window", {
      bounds: {
        minimum: {
          expression: { components: [{ unit: "days", value: 1 }] },
          inclusive: true,
        },
        maximum: {
          expression: { components: [{ unit: "days", value: 10 }] },
          inclusive: true,
        },
      },
    });
    const oneDay = duration("one-day", {
      components: [{ unit: "days", value: 1 }],
    });
    const span = durationConstraint("start-to-end", "start", "end", "window");
    const cutoffSpan = durationConstraint(
      "cutoff-base-to-cutoff",
      "cutoff-base",
      "cutoff",
      "one-day",
    );
    const limit = momentConstraint("end-before-cutoff", "end", "cutoff");

    const model = buildCanonicalTemporalModel(documents({
      moments: [start, end, cutoffBase, cutoff],
      durations: [window, oneDay],
      momentConstraints: [limit],
      durationConstraints: [span, cutoffSpan],
    }));
    const interpretation = model.lookup.get({
      kind: "moment",
      id: parseEntityId("end"),
    })?.interpretation;

    expect(interpretation).toMatchObject({
      status: "bounded",
      origin: "derived",
      precision: "unknown",
      range: {
        lower: {
          inclusive: true,
        },
        upper: {
          inclusive: false,
        },
      },
    });
    if (interpretation?.status !== "bounded") {
      throw new Error("Expected bounded interpretation.");
    }
    expect(interpretation.range.lower?.value.toString()).toBe("2020-01-02");
    expect(interpretation.range.upper?.value.toString()).toBe("2020-01-05");
    expect(interpretation?.provenance.flatMap((entry) =>
      entry.kind === "derived" ? entry.inputs : [],
    )).toEqual(expect.arrayContaining([
      { kind: "moment", id: parseEntityId("start") },
      { kind: "duration", id: parseEntityId("window") },
      { kind: "constraint", id: parseEntityId("start-to-end") },
      { kind: "constraint", id: parseEntityId("end-before-cutoff") },
      { kind: "moment", id: parseEntityId("cutoff") },
    ]));
  });

  it("keeps an authored exact Moment specified despite a compatible span", () => {
    const start = moment("start", {
      specifications: [{
        kind: "exact",
        id: "start-date",
        value: "2020-01-01",
        provenance: authored("start-entry"),
      }],
    });
    const end = moment("end", {
      specifications: [{
        kind: "exact",
        id: "end-date",
        value: "2020-01-03",
        provenance: authored("end-entry"),
      }],
    });
    const window = duration("window", {
      bounds: {
        minimum: {
          expression: { components: [{ unit: "days", value: 1 }] },
          inclusive: true,
        },
        maximum: {
          expression: { components: [{ unit: "days", value: 10 }] },
          inclusive: true,
        },
      },
    });
    const span = durationConstraint("start-to-end", "start", "end", "window");

    const model = buildCanonicalTemporalModel(documents({
      moments: [start, end],
      durations: [window],
      durationConstraints: [span],
    }));
    const canonicalEnd = model.lookup.get({
      kind: "moment",
      id: parseEntityId("end"),
    });

    expect(canonicalEnd?.interpretation).toMatchObject({
      status: "exact",
      origin: "specified",
      precision: "unknown",
      range: {
        lower: {
          inclusive: true,
        },
        upper: {
          inclusive: true,
        },
      },
      provenance: [],
    });
    if (canonicalEnd?.interpretation.status !== "exact") {
      throw new Error("Expected exact interpretation.");
    }
    expect(canonicalEnd.interpretation.value.toString()).toBe("2020-01-03");
    expect(canonicalEnd.interpretation.range.lower?.value.toString()).toBe("2020-01-03");
    expect(canonicalEnd.interpretation.range.upper?.value.toString()).toBe("2020-01-03");
  });

  it("retains partial relationship records without turning missing targets into entities", () => {
    const anchor = moment("anchor", {
      specifications: [{
        kind: "exact",
        id: "anchor-date",
        value: "2020-01-01",
        provenance: authored("anchor-ledger"),
      }],
    });
    const order = momentConstraint("missing-before-anchor", "missing", "anchor");
    const span = durationConstraint(
      "partial-span",
      "anchor",
      "missing",
      "missing-duration",
    );

    const model = buildCanonicalTemporalModel(documents({
      moments: [anchor],
      momentConstraints: [order],
      durationConstraints: [span],
    }));

    const canonicalOrder = model.momentConstraints[0]!;
    expect(canonicalOrder.subject).toEqual({
      status: "missing",
      key: { kind: "moment", id: parseEntityId("missing") },
    });
    expect(canonicalOrder.reference).toMatchObject({
      status: "resolved",
      key: { kind: "moment", id: parseEntityId("anchor") },
    });
    expect(canonicalOrder.interpretation.state).toBe("unresolved");
    expect(canonicalOrder.source).toEqual(order);
    expect(canonicalOrder.authored.provenance).toEqual(
      authored("missing-before-anchor-relationship"),
    );

    const canonicalSpan = model.durationConstraints[0]!;
    expect(canonicalSpan.start.status).toBe("resolved");
    expect(canonicalSpan.end).toEqual({
      status: "missing",
      key: { kind: "moment", id: parseEntityId("missing") },
    });
    expect(canonicalSpan.duration).toEqual({
      status: "missing",
      key: { kind: "duration", id: parseEntityId("missing-duration") },
    });
    expect(canonicalSpan.interpretation.state).toBe("unresolved");
    expect(canonicalSpan.source).toEqual(span);
    expect(model.lookup.get({
      kind: "moment",
      id: parseEntityId("missing"),
    })).toBeUndefined();
  });

  it("keeps an exact authored date exact when another bound is unresolved", () => {
    const source = moment("partial", {
      specifications: [
        {
          kind: "exact",
          id: "known-date",
          value: "2020-02-29",
          provenance: authored("dated-letter"),
        },
        {
          kind: "bounded",
          id: "relative-floor",
          range: {
            minimum: {
              kind: "reference",
              reference: { kind: "moment", id: "not-imported" },
              inclusive: false,
            },
          },
          provenance: authored("recollection"),
        },
      ],
    });
    const model = buildCanonicalTemporalModel(documents({ moments: [source] }));
    const canonical = model.moments[0]!;

    expect(model.status).toEqual({
      completeness: "partial",
      consistency: "undetermined",
      resolution: "partially-resolved",
    });
    expect(canonical.interpretation).toMatchObject({
      status: "exact",
      origin: "specified",
      precision: "unknown",
      provenance: [],
    });
    if (canonical.interpretation.status !== "exact") {
      throw new Error("Expected exact interpretation.");
    }
    expect(canonical.interpretation.value.toString()).toBe("2020-02-29");
    expect(canonical.interpretation.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: "unresolved",
        reason: "relative-bound",
      }),
    );
    expect(canonical.source).toEqual(source);
    expect(canonical.authored.specifications).toMatchObject([
      {
        kind: "exact",
        id: parseEntityId("known-date"),
        provenance: authored("dated-letter"),
      },
      {
        kind: "bounded",
        id: parseEntityId("relative-floor"),
        provenance: authored("recollection"),
      },
    ]);
    expect(canonical.referenceRelationships).toHaveLength(1);
    expect(canonical.referenceRelationships[0]?.reference).toEqual({
      status: "missing",
      key: { kind: "moment", id: parseEntityId("not-imported") },
    });
  });

  it("retains a derived exact result while another Moment is unresolved", () => {
    const start = moment("start", {
      specifications: [{
        kind: "exact",
        id: "start-date",
        value: "2020-01-31",
        provenance: authored("contract"),
      }],
    });
    const end = moment("end");
    const floating = moment("floating");
    const month = duration("month", {
      components: [{ unit: "months", value: 1 }],
    });
    const edge = durationConstraint("start-to-end", "start", "end", "month");
    const model = buildCanonicalTemporalModel(documents({
      moments: [start, end, floating],
      durations: [month],
      durationConstraints: [edge],
    }));
    const canonicalEnd = model.lookup.get({
      kind: "moment",
      id: parseEntityId("end"),
    });

    expect(model.status).toEqual({
      completeness: "complete",
      consistency: "consistent",
      resolution: "partially-resolved",
    });
    expect(canonicalEnd?.interpretation).toMatchObject({
      status: "exact",
      origin: "derived",
      precision: "unknown",
    });
    if (canonicalEnd?.interpretation.status !== "exact") {
      throw new Error(`Expected exact end interpretation, got ${canonicalEnd?.interpretation.status}.`);
    }
    expect(canonicalEnd.interpretation.value.toString()).toBe("2020-02-29");
    const provenance = canonicalEnd.interpretation.provenance;
    expect(provenance).toHaveLength(1);
    expect(provenance[0]?.kind).toBe("derived");
    expect(provenance[0]?.inputs).toContainEqual({
      kind: "moment",
      id: parseEntityId("start"),
    });
    expect(provenance[0]?.inputs).toContainEqual({
      kind: "duration",
      id: parseEntityId("month"),
    });
    expect(provenance[0]?.inputs).toContainEqual({
      kind: "constraint",
      id: parseEntityId("start-to-end"),
    });
  });

  it("does not count contradictory Moment interpretations as resolved", () => {
    const later = moment("later", {
      specifications: [{
        kind: "exact",
        id: "later-date",
        value: "2020-02-02",
        provenance: authored("later-entry"),
      }],
    });
    const earlier = moment("earlier", {
      specifications: [{
        kind: "exact",
        id: "earlier-date",
        value: "2020-02-01",
        provenance: authored("earlier-entry"),
      }],
    });
    const model = buildCanonicalTemporalModel(documents({
      moments: [later, earlier],
      momentConstraints: [
        momentConstraint("impossible", "later", "earlier"),
        momentConstraint("missing", "later", "absent"),
      ],
    }));

    expect(model.moments.map((entry) => entry.interpretation.status)).toEqual([
      "contradiction",
      "contradiction",
    ]);
    expect(model.status).toEqual({
      completeness: "partial",
      consistency: "contradictory",
      resolution: "unresolved",
    });
  });

  it("distinguishes an evaluable bounded reference from an unresolved offset", () => {
    const reference = moment("reference", {
      specifications: [{
        kind: "exact",
        id: "reference-date",
        value: "2020-01-01",
        provenance: authored("reference-entry"),
      }],
    });
    const subject = moment("subject", {
      specifications: [{
        kind: "bounded",
        id: "window",
        range: {
          minimum: {
            kind: "reference",
            reference: { kind: "moment", id: "reference" },
            inclusive: true,
          },
          maximum: { kind: "value", value: "2020-01-05", inclusive: true },
        },
        provenance: authored("window-entry"),
      }],
    });
    const bounded = buildCanonicalTemporalModel(documents({
      moments: [subject, reference],
    }));
    expect(bounded.referenceRelationships[0]?.interpretation.state).toBe("bounded");
    expect(bounded.status).toEqual({
      completeness: "complete",
      consistency: "consistent",
      resolution: "resolved",
    });

    const unknownOffset = moment("subject", {
      specifications: [{
        kind: "bounded",
        id: "window",
        range: {
          minimum: {
            kind: "reference",
            reference: { kind: "moment", id: "reference" },
            inclusive: true,
            offset: { kind: "unresolved", provenance: authored("unknown-offset") },
          },
          maximum: { kind: "value", value: "2020-01-05", inclusive: true },
        },
        provenance: authored("window-entry"),
      }],
    });
    const unresolved = buildCanonicalTemporalModel(documents({
      moments: [unknownOffset, reference],
    }));
    expect(unresolved.referenceRelationships[0]?.interpretation.state).toBe("unresolved");
    expect(unresolved.status).toMatchObject({
      completeness: "partial",
      consistency: "undetermined",
    });

    const boundedOffset = moment("subject", {
      specifications: [{
        kind: "bounded",
        id: "offset-window",
        range: {
          minimum: {
            kind: "reference",
            reference: { kind: "moment", id: "reference" },
            inclusive: true,
            offset: {
              kind: "bounded",
              bounds: {
                minimum: {
                  expression: { components: [{ unit: "days", value: 1 }] },
                  inclusive: true,
                },
              },
              provenance: authored("bounded-offset"),
            },
          },
        },
        provenance: authored("window-entry"),
      }],
    });
    const evaluatedOffset = buildCanonicalTemporalModel(documents({
      moments: [boundedOffset, reference],
    }));
    expect(evaluatedOffset.referenceRelationships[0]?.interpretation.state)
      .toBe("bounded");
    expect(evaluatedOffset.status.consistency).toBe("consistent");
  });

  it("surfaces a proven ordering contradiction on the affected relationship and moments", () => {
    const later = moment("later", {
      specifications: [{
        kind: "exact",
        id: "later-date",
        value: "2020-02-02",
        provenance: authored("later-entry"),
      }],
    });
    const earlier = moment("earlier", {
      specifications: [{
        kind: "exact",
        id: "earlier-date",
        value: "2020-02-01",
        provenance: authored("earlier-entry"),
      }],
    });
    const impossible = momentConstraint(
      "later-before-earlier",
      "later",
      "earlier",
    );
    const model = buildCanonicalTemporalModel(documents({
      moments: [later, earlier],
      momentConstraints: [impossible],
    }));

    expect(model.status).toEqual({
      completeness: "complete",
      consistency: "contradictory",
      resolution: "unresolved",
    });
    expect(model.moments.map((entry) => entry.interpretation.status)).toEqual([
      "contradiction",
      "contradiction",
    ]);
    expect(model.momentConstraints[0]?.interpretation.state).toBe(
      "contradiction",
    );
    expect(
      model.momentConstraints[0]?.interpretation.diagnostics,
    ).toContainEqual({
      severity: "contradiction",
      reason: "exact-values-violate-relation",
      constraintId: parseEntityId("later-before-earlier"),
    });
  });

  it("keeps Moment and Duration constraint identities independent when their IDs collide", () => {
    const start = moment("start", {
      specifications: [{
        kind: "exact",
        id: "start-date",
        value: "2020-01-01",
        provenance: authored("start-entry"),
      }],
    });
    const end = moment("end", {
      specifications: [{
        kind: "exact",
        id: "end-date",
        value: "2020-01-03",
        provenance: authored("end-entry"),
      }],
    });
    const day = duration("one-day");
    const sharedId = "shared-relationship";
    const order = momentConstraint(sharedId, "start", "end");
    const span = durationConstraint(
      sharedId,
      "start",
      "end",
      "one-day",
    );
    const model = buildCanonicalTemporalModel(documents({
      moments: [start, end],
      durations: [day],
      momentConstraints: [order],
      durationConstraints: [span],
    }));
    const canonicalOrder = model.lookup.get({
      kind: "momentConstraint",
      id: parseEntityId(sharedId),
    });
    const canonicalSpan = model.lookup.get({
      kind: "durationConstraint",
      id: parseEntityId(sharedId),
    });

    expect(canonicalOrder).toBe(model.momentConstraints[0]);
    expect(canonicalSpan).toBe(model.durationConstraints[0]);
    expect(canonicalOrder).not.toBe(canonicalSpan);
    expect(canonicalOrder?.interpretation.state).toBe("consistent");
    expect(canonicalSpan?.interpretation.state).toBe("unresolved");
    expect(canonicalSpan?.interpretation.diagnostics).toContainEqual({
      severity: "unresolved",
      reason: "ambiguous-analysis-identity",
      constraintId: parseEntityId(sharedId),
      message:
        "A matching assertion or other constraint ID makes the existing ID-only Engine diagnostics non-attributable to this relationship.",
    });
  });

  it("does not transfer unresolved bound diagnostics to a Moment constraint with the same assertion ID", () => {
    const target = moment("target", {
      specifications: [{
        kind: "exact",
        id: "target-date",
        value: "2020-01-03",
        provenance: authored("target-entry"),
      }],
    });
    const subject = moment("subject", {
      specifications: [
        {
          kind: "exact",
          id: "subject-date",
          value: "2020-01-02",
          provenance: authored("subject-entry"),
        },
        {
          kind: "bounded",
          id: "shared-assertion",
          range: {
            minimum: {
              kind: "reference",
              reference: { kind: "moment", id: "unavailable" },
              inclusive: true,
              offset: {
                kind: "exact",
                expression: { components: [{ unit: "days", value: 1 }] },
                provenance: authored("offset-entry"),
              },
            },
          },
          provenance: authored("bound-entry"),
        },
      ],
    });
    const order = momentConstraint(
      "shared-assertion",
      "subject",
      "target",
    );
    const model = buildCanonicalTemporalModel(documents({
      moments: [subject, target],
      momentConstraints: [order],
    }));
    const canonical = model.momentConstraints[0]!;
    const referenceBound = model.referenceRelationships[0]!;

    expect(model.status).toEqual({
      completeness: "partial",
      consistency: "undetermined",
      resolution: "partially-resolved",
    });
    expect(referenceBound.reference).toEqual({
      status: "missing",
      key: { kind: "moment", id: parseEntityId("unavailable") },
    });
    expect(canonical.interpretation).toEqual({
      state: "consistent",
      diagnostics: [],
    });
  });

  it("does not transfer inline bound diagnostics to a Duration constraint with the same assertion ID", () => {
    const start = moment("duration-start", {
      specifications: [{
        kind: "exact",
        id: "duration-start-date",
        value: "2020-01-01",
        provenance: authored("start-entry"),
      }],
    });
    const end = moment("duration-end", {
      specifications: [
        {
          kind: "exact",
          id: "duration-end-date",
          value: "2020-01-03",
          provenance: authored("end-entry"),
        },
        {
          kind: "bounded",
          id: "shared-duration-assertion",
          range: {
            minimum: {
              kind: "reference",
              reference: { kind: "moment", id: "unavailable" },
              inclusive: true,
              offset: {
                kind: "exact",
                expression: { components: [{ unit: "days", value: 1 }] },
                provenance: authored("offset-entry"),
              },
            },
          },
          provenance: authored("bound-entry"),
        },
      ],
    });
    const twoDays = duration("two-days", {
      components: [{ unit: "days", value: 2 }],
    });
    const span = durationConstraint(
      "shared-duration-assertion",
      "duration-start",
      "duration-end",
      "two-days",
    );
    const model = buildCanonicalTemporalModel(documents({
      moments: [start, end],
      durations: [twoDays],
      durationConstraints: [span],
    }));
    const canonical = model.durationConstraints[0]!;

    expect(model.status).toEqual({
      completeness: "partial",
      consistency: "undetermined",
      resolution: "partially-resolved",
    });
    expect(canonical.interpretation).toEqual({
      state: "consistent",
      diagnostics: [],
    });
  });

  it("retains an independently provable Moment contradiction despite assertion ID collision", () => {
    const subject = moment("contradicting-subject", {
      specifications: [
        {
          kind: "exact",
          id: "subject-date",
          value: "2020-01-03",
          provenance: authored("subject-entry"),
        },
        {
          kind: "bounded",
          id: "proven-contradiction",
          range: {
            minimum: {
              kind: "reference",
              reference: { kind: "moment", id: "missing-bound-target" },
              inclusive: true,
            },
          },
          provenance: authored("bound-entry"),
        },
      ],
    });
    const target = moment("contradicting-target", {
      specifications: [{
        kind: "exact",
        id: "target-date",
        value: "2020-01-01",
        provenance: authored("target-entry"),
      }],
    });
    const model = buildCanonicalTemporalModel(documents({
      moments: [subject, target],
      momentConstraints: [
        momentConstraint(
          "proven-contradiction",
          "contradicting-subject",
          "contradicting-target",
        ),
      ],
    }));

    expect(model.momentConstraints[0]?.interpretation).toEqual({
      state: "contradiction",
      diagnostics: [{
        severity: "contradiction",
        reason: "exact-values-violate-relation",
        constraintId: parseEntityId("proven-contradiction"),
      }],
    });
  });

  it("marks an assertion-colliding Duration diagnostic ambiguous instead of a false contradiction", () => {
    const start = moment("ambiguous-start", {
      specifications: [{
        kind: "exact",
        id: "start-date",
        value: "2020-01-01",
        provenance: authored("start-entry"),
      }],
    });
    const end = moment("ambiguous-end", {
      specifications: [
        {
          kind: "exact",
          id: "end-date",
          value: "2020-01-03",
          provenance: authored("end-entry"),
        },
        {
          kind: "bounded",
          id: "ambiguous-span",
          range: {
            minimum: {
              kind: "reference",
              reference: { kind: "moment", id: "missing-bound-target" },
              inclusive: true,
              offset: {
                kind: "exact",
                expression: { components: [{ unit: "days", value: 1 }] },
                provenance: authored("offset-entry"),
              },
            },
          },
          provenance: authored("bound-entry"),
        },
      ],
    });
    const oneDay = duration("one-day");
    const model = buildCanonicalTemporalModel(documents({
      moments: [start, end],
      durations: [oneDay],
      durationConstraints: [
        durationConstraint(
          "ambiguous-span",
          "ambiguous-start",
          "ambiguous-end",
          "one-day",
        ),
      ],
    }));

    expect(model.durationConstraints[0]?.interpretation).toEqual({
      state: "unresolved",
      diagnostics: [{
        severity: "unresolved",
        reason: "ambiguous-analysis-identity",
        constraintId: parseEntityId("ambiguous-span"),
        message:
          "A matching assertion or other constraint ID makes the existing ID-only Engine diagnostics non-attributable to this relationship.",
      }],
    });
    expect(model.moments.map((entry) => entry.interpretation.status)).toEqual([
      "exact",
      "exact",
    ]);
    expect(model.status).toEqual({
      completeness: "partial",
      consistency: "undetermined",
      resolution: "partially-resolved",
    });
  });

  it("does not claim a colliding Moment offset is consistent from order analysis alone", () => {
    const start = moment("offset-start", {
      specifications: [{
        kind: "exact",
        id: "offset-start-date",
        value: "2020-01-01",
        provenance: authored("start-entry"),
      }],
    });
    const end = moment("offset-end", {
      specifications: [{
        kind: "exact",
        id: "offset-end-date",
        value: "2020-01-02",
        provenance: authored("end-entry"),
      }],
    });
    const sharedId = "ambiguous-offset";
    const order: MomentConstraintDocument = {
      ...momentConstraint(sharedId, "offset-start", "offset-end"),
      offset: {
        kind: "exact",
        expression: { components: [{ unit: "days", value: 2 }] },
        provenance: authored("offset-entry"),
      },
    };
    const boundCollision = moment("bound-collision", {
      specifications: [{
        kind: "bounded",
        id: sharedId,
        range: {
          minimum: {
            kind: "reference",
            reference: { kind: "moment", id: "missing-bound-target" },
            inclusive: true,
          },
        },
        provenance: authored("bound-entry"),
      }],
    });
    const model = buildCanonicalTemporalModel(documents({
      moments: [start, end, boundCollision],
      momentConstraints: [order],
    }));

    expect(model.momentConstraints[0]?.interpretation).toMatchObject({
      state: "unresolved",
      diagnostics: [{
        severity: "unresolved",
        reason: "ambiguous-analysis-identity",
        constraintId: parseEntityId(sharedId),
      }],
    });
  });

  it("does not transfer a contradictory Moment inline offset to a valid Duration relationship", () => {
    const start = moment("cross-start", {
      specifications: [{
        kind: "exact",
        id: "cross-start-date",
        value: "2020-01-01",
        provenance: authored("start-entry"),
      }],
    });
    const end = moment("cross-end", {
      specifications: [{
        kind: "exact",
        id: "cross-end-date",
        value: "2020-01-02",
        provenance: authored("end-entry"),
      }],
    });
    const oneDay = duration("cross-one-day");
    const sharedId = "cross-category";
    const order: MomentConstraintDocument = {
      ...momentConstraint(sharedId, "cross-start", "cross-end"),
      offset: {
        kind: "exact",
        expression: { components: [{ unit: "days", value: 3 }] },
        provenance: authored("offset-entry"),
      },
    };
    const span = durationConstraint(
      sharedId,
      "cross-start",
      "cross-end",
      "cross-one-day",
    );
    const model = buildCanonicalTemporalModel(documents({
      moments: [start, end],
      durations: [oneDay],
      momentConstraints: [order],
      durationConstraints: [span],
    }));

    expect(model.durationConstraints[0]?.interpretation).toMatchObject({
      state: "unresolved",
      diagnostics: [{
        severity: "unresolved",
        reason: "ambiguous-analysis-identity",
        constraintId: parseEntityId(sharedId),
      }],
    });
    expect(model.durationConstraints[0]?.interpretation.diagnostics).not
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ severity: "contradiction" }),
      ]));
  });

  it("does not expose an ID-colliding offset result as authoritative", () => {
    const start = moment("authoritative-offset-start", {
      specifications: [{
        kind: "exact",
        id: "authoritative-offset-start-date",
        value: "2020-01-01",
        provenance: authored("start-entry"),
      }],
    });
    const end = moment("authoritative-offset-end", {
      specifications: [{
        kind: "exact",
        id: "authoritative-offset-end-date",
        value: "2020-01-03",
        provenance: authored("end-entry"),
      }],
    });
    const oneDay = duration("authoritative-offset-day");
    const sharedId = "authoritative-offset";
    const authoredOffset: NonNullable<MomentConstraintDocument["offset"]> = {
      kind: "exact",
      expression: { components: [{ unit: "days", value: 2 }] },
      provenance: authored("offset-entry"),
    };
    const order: MomentConstraintDocument = {
      ...momentConstraint(sharedId, "authoritative-offset-start", "authoritative-offset-end"),
      offset: authoredOffset,
    };
    const contradictorySpan = durationConstraint(
      sharedId,
      "authoritative-offset-start",
      "authoritative-offset-end",
      "authoritative-offset-day",
    );
    const model = buildCanonicalTemporalModel(documents({
      moments: [start, end],
      durations: [oneDay],
      momentConstraints: [order],
      durationConstraints: [contradictorySpan],
    }));
    const relationship = model.momentConstraints[0]!;

    expect(relationship.authored.offset).toEqual(authoredOffset);
    expect(relationship.interpretation).toMatchObject({
      state: "unresolved",
      diagnostics: [{
        severity: "unresolved",
        reason: "ambiguous-analysis-identity",
        constraintId: parseEntityId(sharedId),
      }],
    });
    expect(relationship.interpretation).not.toHaveProperty("offset");
  });

  it("keeps an inline span contradiction separate from its exact authored start date", () => {
    const start = moment("event-start", {
      specifications: [{
        kind: "exact",
        id: "event-start-date",
        value: "2020-01-01",
        provenance: authored("event-invite"),
      }],
      duration: {
        kind: "bounded",
        bounds: {
          minimum: {
            expression: { components: [{ unit: "days", value: 3 }] },
            inclusive: true,
          },
          maximum: {
            expression: { components: [{ unit: "days", value: 2 }] },
            inclusive: true,
          },
        },
        provenance: authored("span-estimate"),
      },
    });
    const model = buildCanonicalTemporalModel(documents({ moments: [start] }));
    const canonical = model.moments[0]!;

    expect(model.status).toEqual({
      completeness: "complete",
      consistency: "contradictory",
      resolution: "partially-resolved",
    });
    expect(canonical.span).toMatchObject({
      kind: "contradiction",
      provenance: {
        kind: "derived",
        inputs: [{ kind: "moment", id: parseEntityId("event-start") }],
        method: "moment-duration",
      },
    });
    expect(canonical.interpretation).toMatchObject({
      status: "exact",
      origin: "specified",
      precision: "unknown",
      diagnostics: [],
    });
    if (canonical.interpretation.status !== "exact") {
      throw new Error("Expected exact interpretation.");
    }
    expect(canonical.interpretation.value.toString()).toBe("2020-01-01");
    expect(canonical.source).toEqual(start);
    expect(canonical.authored.duration).toEqual(start.duration);
    expect(canonical.authored.duration?.provenance).toEqual(
      authored("span-estimate"),
    );
  });

  it("retains an inline span contradiction when unrelated analysis is partial", () => {
    const start = moment("span-start", {
      specifications: [{
        kind: "exact",
        id: "span-start-date",
        value: "2020-01-01",
        provenance: authored("span-start-entry"),
      }],
      duration: {
        kind: "bounded",
        bounds: {
          minimum: {
            expression: { components: [{ unit: "days", value: 3 }] },
            inclusive: true,
          },
          maximum: {
            expression: { components: [{ unit: "days", value: 2 }] },
            inclusive: true,
          },
        },
        provenance: authored("span-range"),
      },
    });
    const model = buildCanonicalTemporalModel(documents({
      moments: [start],
      momentConstraints: [
        momentConstraint("partial-order", "span-start", "missing"),
      ],
    }));

    expect(model.status).toEqual({
      completeness: "partial",
      consistency: "contradictory",
      resolution: "partially-resolved",
    });
    expect(model.moments[0]?.span).toMatchObject({
      kind: "contradiction",
    });
  });

  it("detects an authored specification contradiction independently of propagation", () => {
    const contradictory = moment("authored-contradiction", {
      specifications: [{
        kind: "bounded",
        id: "reversed-authored-range",
        range: {
          minimum: {
            kind: "value",
            value: "2020-02-01",
            inclusive: true,
          },
          maximum: {
            kind: "value",
            value: "2020-01-01",
            inclusive: true,
          },
        },
        provenance: authored("contradictory-entry"),
      }],
    });
    const model = buildCanonicalTemporalModel(documents({
      moments: [contradictory],
      momentConstraints: [
        momentConstraint(
          "unrelated-partial-order",
          "authored-contradiction",
          "missing",
        ),
      ],
    }));

    expect(model.moments[0]?.interpretation.status).toBe("contradiction");
    expect(model.status).toEqual({
      completeness: "partial",
      consistency: "contradictory",
      resolution: "unresolved",
    });
  });

  it("retains an independently proven reference-bound contradiction during partial analysis", () => {
    const subject = moment("bounded-subject", {
      specifications: [
        {
          kind: "exact",
          id: "subject-date",
          value: "2020-01-01",
          provenance: authored("subject-entry"),
        },
        {
          kind: "bounded",
          id: "subject-reference-floor",
          range: {
            minimum: {
              kind: "reference",
              reference: { kind: "moment", id: "reference" },
              inclusive: true,
            },
          },
          provenance: authored("subject-bound"),
        },
      ],
    });
    const reference = moment("reference", {
      specifications: [{
        kind: "exact",
        id: "reference-date",
        value: "2020-01-02",
        provenance: authored("reference-entry"),
      }],
    });
    const model = buildCanonicalTemporalModel(documents({
      moments: [subject, reference],
      momentConstraints: [
        momentConstraint(
          "unrelated-partial-order",
          "reference",
          "missing",
        ),
      ],
    }));
    const referenceRelationship = model.referenceRelationships[0]!;

    expect(model.analysis.exactOrderChecks).toMatchObject({
      kind: "contradiction",
      conflicts: [{
        constraintId: parseEntityId("subject-reference-floor"),
      }],
    });
    expect(referenceRelationship.authoredAssertionId).toBe(
      parseEntityId("subject-reference-floor"),
    );
    expect(referenceRelationship.subject.status).toBe("resolved");
    expect(referenceRelationship.reference.status).toBe("resolved");
    expect(referenceRelationship.interpretation.state).toBe("contradiction");
    expect(model.status).toEqual({
      completeness: "partial",
      consistency: "contradictory",
      resolution: "unresolved",
    });
  });

  it("reports a reference offset contradiction despite an unrelated missing reference", () => {
    const reference = moment("offset-reference", {
      specifications: [{
        kind: "exact",
        id: "reference-date",
        value: "2020-01-01",
        provenance: authored("reference"),
      }],
    });
    const subject = moment("offset-subject", {
      specifications: [
        {
          kind: "exact",
          id: "subject-date",
          value: "2020-01-02",
          provenance: authored("subject"),
        },
        {
          kind: "bounded",
          id: "offset-bound",
          range: {
            minimum: {
              kind: "reference",
              reference: { kind: "moment", id: "offset-reference" },
              inclusive: true,
              offset: {
                kind: "exact",
                expression: { components: [{ unit: "days", value: 3 }] },
                provenance: authored("offset"),
              },
            },
          },
          provenance: authored("bound"),
        },
      ],
    });
    const model = buildCanonicalTemporalModel(documents({
      moments: [subject, reference],
      momentConstraints: [momentConstraint("missing", "offset-subject", "missing")],
    }));

    expect(model.referenceRelationships[0]?.interpretation.state).toBe("contradiction");
    expect(model.status).toMatchObject({
      completeness: "partial",
      consistency: "contradictory",
    });
    const validSubject = structuredClone(subject);
    const exact = validSubject.specifications?.[0];
    if (exact?.kind !== "exact") throw new Error("Expected an exact subject date.");
    exact.value = "2020-01-05";
    const valid = buildCanonicalTemporalModel(documents({
      moments: [validSubject, reference],
    }));
    expect(valid.referenceRelationships[0]?.interpretation.state).toBe("resolved");
    expect(valid.status).toEqual({
      completeness: "complete",
      consistency: "consistent",
      resolution: "resolved",
    });
  });

  it("reports a reference-bound order cycle even when unrelated input is missing", () => {
    const first = moment("cycle-first", {
      specifications: [{
        kind: "bounded",
        id: "first-after-second",
        range: {
          minimum: {
            kind: "reference",
            reference: { kind: "moment", id: "cycle-second" },
            inclusive: false,
          },
        },
        provenance: authored("first"),
      }],
    });
    const second = moment("cycle-second", {
      specifications: [{
        kind: "bounded",
        id: "second-after-first",
        range: {
          minimum: {
            kind: "reference",
            reference: { kind: "moment", id: "cycle-first" },
            inclusive: true,
          },
        },
        provenance: authored("second"),
      }],
    });
    const model = buildCanonicalTemporalModel(documents({
      moments: [first, second],
      momentConstraints: [momentConstraint("missing", "cycle-first", "absent")],
    }));

    expect(model.referenceRelationships.map((entry) => entry.interpretation.state))
      .toEqual(["contradiction", "contradiction"]);
    expect(model.status).toMatchObject({
      completeness: "partial",
      consistency: "contradictory",
    });
  });
});
