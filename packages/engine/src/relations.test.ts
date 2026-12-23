import { parseEntityId } from "@temporize/core";
import type {
  EntityReference,
  MomentEntity,
  MomentConstraint,
  MomentRelation,
  TemporalSpecification,
} from "@temporize/core";
import { describe, expect, it } from "vitest";
import {
  checkMomentConstraints,
  deriveMomentReferenceConstraints,
  extractMomentReferenceConstraints,
} from "./relations.js";

const moment = (name: string): EntityReference<"moment"> => ({
  id: parseEntityId(name),
  kind: "moment",
});

const constraint = (
  id: string,
  subject: EntityReference<"moment">,
  relation: MomentRelation,
  reference: EntityReference<"moment">,
): MomentConstraint => ({
  id: parseEntityId(id),
  subject,
  relation,
  reference,
  provenance: { kind: "authored" },
});

describe("checkMomentConstraints", () => {
  it("normalizes before and after in opposite directions", () => {
    const first = moment("first");
    const second = moment("second");

    expect(
      checkMomentConstraints([
        constraint("first-before-second", first, "before", second),
        constraint("first-after-second", first, "after", second),
      ]),
    ).toEqual({
      kind: "contradiction",
      conflicts: [
        {
          reason: "strict-cycle",
          moments: [first, second, first],
          constraintIds: [
            parseEntityId("first-before-second"),
            parseEntityId("first-after-second"),
          ],
        },
      ],
    });
  });

  it("extracts inclusive and exclusive reference bounds as moment constraints", () => {
    const subject = moment("subject");
    const lower = moment("lower");
    const upper = moment("upper");
    const specification: TemporalSpecification<number, "moment"> = {
      kind: "bounded",
      id: parseEntityId("bounded-specification"),
      range: {
        minimum: {
          kind: "reference",
          reference: lower,
          inclusive: true,
        },
        maximum: {
          kind: "reference",
          reference: upper,
          inclusive: false,
        },
      },
      provenance: { kind: "authored", source: "test" },
    };
    const entity: MomentEntity<number> = {
      ...subject,
      name: "Subject",
      specifications: [specification],
    };

    expect(extractMomentReferenceConstraints(entity)).toEqual([
      {
        id: specification.id,
        subject,
        relation: "atOrAfter",
        reference: lower,
        provenance: specification.provenance,
      },
      {
        id: specification.id,
        subject,
        relation: "before",
        reference: upper,
        provenance: specification.provenance,
      },
    ]);
  });

  it("detects contradictions between both relative bounds of one specification", () => {
    const subject = moment("a");
    const reference = moment("b");
    const specification: TemporalSpecification<number, "moment"> = {
      kind: "bounded",
      id: parseEntityId("same-reference-bounds"),
      range: {
        minimum: {
          kind: "reference",
          reference,
          inclusive: true,
        },
        maximum: {
          kind: "reference",
          reference,
          inclusive: false,
        },
      },
      provenance: { kind: "authored" },
    };
    const entity: MomentEntity<number> = {
      ...subject,
      name: "Subject",
      specifications: [specification],
    };

    expect(
      checkMomentConstraints(extractMomentReferenceConstraints(entity)),
    ).toEqual({
      kind: "contradiction",
      conflicts: [
        {
          reason: "strict-cycle",
          moments: [subject, reference, subject],
          constraintIds: [specification.id],
        },
      ],
    });
  });

  it("retains each derived order's authored bound side and offset", () => {
    const subject = moment("subject");
    const reference = moment("reference");
    const provenance = { kind: "authored" as const, source: "notes" };
    const offset = {
      kind: "exact" as const,
      expression: { components: [{ unit: "days" as const, value: 3 }] },
      provenance,
    };
    const minimum = { kind: "reference" as const, reference, inclusive: true, offset };
    const maximum = { kind: "reference" as const, reference, inclusive: false };
    const assertionId = parseEntityId("assertion");
    const entity: MomentEntity<number> = {
      ...subject,
      name: "Subject",
      specifications: [{ kind: "bounded", id: assertionId, provenance, range: { minimum, maximum } }],
    };

    expect(deriveMomentReferenceConstraints(entity)).toEqual([
      {
        constraint: { id: assertionId, subject, relation: "atOrAfter", reference, provenance },
        source: { moment: subject, assertionId, side: "minimum", endpoint: minimum },
      },
      {
        constraint: { id: assertionId, subject, relation: "before", reference, provenance },
        source: { moment: subject, assertionId, side: "maximum", endpoint: maximum },
      },
    ]);
  });

  it("identifies a strict cycle", () => {
    const a = moment("a");
    const b = moment("b");
    const c = moment("c");
    const constraints = [
      constraint("c-before-a", c, "before", a),
      constraint("a-before-b", a, "before", b),
      constraint("b-before-c", b, "before", c),
    ];

    const expected = {
      kind: "contradiction",
      conflicts: [
        {
          reason: "strict-cycle",
          moments: [a, b, c, a],
          constraintIds: [
            parseEntityId("a-before-b"),
            parseEntityId("b-before-c"),
            parseEntityId("c-before-a"),
          ],
        },
      ],
    } satisfies ReturnType<typeof checkMomentConstraints>;

    expect(checkMomentConstraints(constraints)).toEqual(expected);
    expect(checkMomentConstraints([...constraints].reverse())).toEqual(expected);
  });

  it("allows an equality-only cycle", () => {
    const a = moment("a");
    const b = moment("b");
    const c = moment("c");

    expect(
      checkMomentConstraints([
        constraint("a-at-b", a, "at", b),
        constraint("b-at-c", b, "at", c),
        constraint("c-at-a", c, "at", a),
      ]),
    ).toEqual({ kind: "consistent" });
  });

  it("allows a cycle made entirely of non-strict ordering constraints", () => {
    const a = moment("a");
    const b = moment("b");

    expect(
      checkMomentConstraints([
        constraint("a-at-or-before-b", a, "atOrBefore", b),
        constraint("b-at-or-before-a", b, "atOrBefore", a),
      ]),
    ).toEqual({ kind: "consistent" });
  });

  it("rejects a cycle that combines strict and non-strict ordering", () => {
    const a = moment("a");
    const b = moment("b");

    expect(
      checkMomentConstraints([
        constraint("a-before-b", a, "before", b),
        constraint("b-at-or-before-a", b, "atOrBefore", a),
      ]),
    ).toEqual({
      kind: "contradiction",
      conflicts: [
        {
          reason: "strict-cycle",
          moments: [a, b, a],
          constraintIds: [
            parseEntityId("a-before-b"),
            parseEntityId("b-at-or-before-a"),
          ],
        },
      ],
    });
  });

  it("rejects a strict edge inside an equality group", () => {
    const a = moment("a");
    const b = moment("b");
    const c = moment("c");

    expect(
      checkMomentConstraints([
        constraint("a-at-b", a, "at", b),
        constraint("b-at-c", b, "at", c),
        constraint("c-before-a", c, "before", a),
      ]),
    ).toEqual({
      kind: "contradiction",
      conflicts: [
        {
          reason: "strict-cycle",
          moments: [c, a, b, c],
          constraintIds: [
            parseEntityId("c-before-a"),
            parseEntityId("a-at-b"),
            parseEntityId("b-at-c"),
          ],
        },
      ],
    });
  });

  it("rejects a strict self-relation", () => {
    const a = moment("a");

    expect(
      checkMomentConstraints([constraint("a-after-a", a, "after", a)]),
    ).toEqual({
      kind: "contradiction",
      conflicts: [
        {
          reason: "strict-cycle",
          moments: [a, a],
          constraintIds: [parseEntityId("a-after-a")],
        },
      ],
    });
  });

  it("does not include unrelated constraints in conflict details", () => {
    const a = moment("a");
    const b = moment("b");
    const c = moment("c");
    const unrelatedA = moment("unrelated-a");
    const unrelatedB = moment("unrelated-b");

    const result = checkMomentConstraints([
      constraint("a-before-b", a, "before", b),
      constraint("b-before-c", b, "before", c),
      constraint("c-before-a", c, "before", a),
      constraint("unrelated", unrelatedA, "before", unrelatedB),
    ]);

    expect(result).toEqual({
      kind: "contradiction",
      conflicts: [
        {
          reason: "strict-cycle",
          moments: [a, b, c, a],
          constraintIds: [
            parseEntityId("a-before-b"),
            parseEntityId("b-before-c"),
            parseEntityId("c-before-a"),
          ],
        },
      ],
    });
    expect(
      result.kind === "contradiction" &&
        result.conflicts.some((conflict) =>
          conflict.constraintIds.includes(parseEntityId("unrelated")),
        ),
    ).toBe(false);
  });
});
