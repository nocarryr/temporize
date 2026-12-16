import { parseEntityId } from "@temporize/core";
import type {
  AuthoredProvenance,
  EntityId,
  EntityReference,
  MomentConstraint,
  MomentEntity,
  MomentRelation,
  TemporalSpecification,
} from "@temporize/core";
import { describe, expect, it } from "vitest";
import { checkExactMomentConstraintValues } from "./exactRelations.js";

const authored: AuthoredProvenance = { kind: "authored" };
const compareNumbers = (left: number, right: number): number => left - right;

const moment = (
  id: string,
  specification: TemporalSpecification<number, "moment">,
): MomentEntity<number> => ({
  id: parseEntityId(id),
  kind: "moment",
  name: id,
  specifications: [specification],
});

const exact = (
  id: string,
  value: number,
): TemporalSpecification<number, "moment"> => ({
  kind: "exact",
  id: parseEntityId(`${id}-assertion`),
  value,
  provenance: authored,
});

const singleton = (
  id: string,
  value: number,
): TemporalSpecification<number, "moment"> => ({
  kind: "bounded",
  id: parseEntityId(`${id}-singleton`),
  range: {
    minimum: { kind: "value", value, inclusive: true },
    maximum: { kind: "value", value, inclusive: true },
  },
  provenance: authored,
});

const reference = (id: string): EntityReference<"moment"> => ({
  id: parseEntityId(id),
  kind: "moment",
});

const constraint = (
  id: string,
  subject: EntityReference<"moment">,
  relation: MomentRelation,
  target: EntityReference<"moment">,
): MomentConstraint => ({
  id: parseEntityId(id),
  subject,
  relation,
  reference: target,
  provenance: authored,
});

const momentMap = (...moments: readonly MomentEntity<number>[]) =>
  new Map<EntityId, MomentEntity<number>>(
    moments.map((entity) => [entity.id, entity]),
  );

describe("checkExactMomentConstraintValues", () => {
  it("accepts an exact relation satisfied by both moments", () => {
    const first = moment("first", singleton("first", 1));
    const second = moment("second", exact("second", 2));
    const relation = constraint(
      "first-before-second",
      reference("first"),
      "before",
      reference("second"),
    );

    expect(
      checkExactMomentConstraintValues(
        momentMap(first, second),
        [relation],
        compareNumbers,
      ),
    ).toEqual({
      kind: "consistent",
      checkedConstraintIds: [relation.id],
    });
  });

  it("reports exact values that contradict an at relation", () => {
    const first = moment("first", exact("first", 1));
    const second = moment("second", exact("second", 2));
    const relation = constraint(
      "first-at-second",
      reference("first"),
      "at",
      reference("second"),
    );

    expect(
      checkExactMomentConstraintValues(
        momentMap(first, second),
        [relation],
        compareNumbers,
      ),
    ).toEqual({
      kind: "contradiction",
      conflicts: [
        {
          reason: "exact-values-violate-relation",
          constraintId: relation.id,
          subject: relation.subject,
          relation: "at",
          reference: relation.reference,
          subjectValue: 1,
          referenceValue: 2,
        },
      ],
      checkedConstraintIds: [relation.id],
      unresolvedConstraintIds: [],
    });
  });

  it("allows equality at inclusive ordering boundaries", () => {
    const first = moment("first", exact("first", 2));
    const second = moment("second", exact("second", 2));
    const constraints = [
      constraint(
        "first-at-or-before-second",
        reference("first"),
        "atOrBefore",
        reference("second"),
      ),
      constraint(
        "first-at-or-after-second",
        reference("first"),
        "atOrAfter",
        reference("second"),
      ),
    ];

    expect(
      checkExactMomentConstraintValues(
        momentMap(first, second),
        constraints,
        compareNumbers,
      ),
    ).toEqual({
      kind: "consistent",
      checkedConstraintIds: constraints.map((item) => item.id).sort(),
    });
  });

  it("leaves constraints unresolved when either moment lacks an exact value", () => {
    const first = moment("first", exact("first", 1));
    const second = moment("second", {
      kind: "unresolved",
      id: parseEntityId("second-unresolved"),
      provenance: authored,
    });
    const relation = constraint(
      "first-before-second",
      reference("first"),
      "before",
      reference("second"),
    );

    expect(
      checkExactMomentConstraintValues(
        momentMap(first, second),
        [relation],
        compareNumbers,
      ),
    ).toEqual({
      kind: "unresolved",
      checkedConstraintIds: [],
      unresolvedConstraintIds: [relation.id],
    });
  });

  it("checks known exact values even when other relative bounds are unresolved", () => {
    const first = {
      ...moment("first", exact("first", 3)),
      specifications: [
        exact("first", 3),
        {
          kind: "bounded",
          id: parseEntityId("first-after-missing"),
          range: {
            minimum: {
              kind: "reference",
              reference: reference("missing"),
              inclusive: false,
            },
          },
          provenance: authored,
        },
      ],
    } satisfies MomentEntity<number>;
    const second = moment("second", exact("second", 2));
    const relation = constraint(
      "first-before-second",
      reference("first"),
      "before",
      reference("second"),
    );
    const unresolved = constraint(
      "first-after-missing",
      reference("first"),
      "after",
      reference("missing"),
    );

    expect(checkExactMomentConstraintValues(
      momentMap(first, second),
      [relation, unresolved],
      compareNumbers,
    )).toMatchObject({
      kind: "contradiction",
      checkedConstraintIds: [relation.id],
      unresolvedConstraintIds: [unresolved.id],
      conflicts: [{ constraintId: relation.id, subjectValue: 3, referenceValue: 2 }],
    });
  });
});
