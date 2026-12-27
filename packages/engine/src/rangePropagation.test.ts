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
import {
  extractMomentReferenceConstraints,
  propagateMomentRanges,
} from "./index.js";

const authored: AuthoredProvenance = { kind: "authored" };
const compareNumbers = (left: number, right: number): number => left - right;

const reference = (id: string): EntityReference<"moment"> => ({
  id: parseEntityId(id),
  kind: "moment",
});

const exact = (
  id: string,
  value: number,
): TemporalSpecification<number, "moment"> => ({
  kind: "exact",
  id: parseEntityId(id),
  value,
  provenance: authored,
});

const bounded = (
  id: string,
  minimum?: number,
  maximum?: number,
): TemporalSpecification<number, "moment"> => {
  if (minimum === undefined && maximum === undefined) {
    throw new Error("A bounded specification must have an endpoint.");
  }
  if (minimum !== undefined && maximum === undefined) {
    return {
      kind: "bounded",
      id: parseEntityId(id),
      range: {
        minimum: { kind: "value", value: minimum, inclusive: true },
      },
      provenance: authored,
    };
  }
  if (minimum === undefined && maximum !== undefined) {
    return {
      kind: "bounded",
      id: parseEntityId(id),
      range: {
        maximum: { kind: "value", value: maximum, inclusive: true },
      },
      provenance: authored,
    };
  }
  if (minimum === undefined || maximum === undefined) {
    throw new Error("A bounded specification must have an endpoint.");
  }
  return {
    kind: "bounded",
    id: parseEntityId(id),
    range: {
      minimum: { kind: "value", value: minimum, inclusive: true },
      maximum: { kind: "value", value: maximum, inclusive: true },
    },
    provenance: authored,
  };
};

const moment = (
  id: string,
  specifications: readonly TemporalSpecification<number, "moment">[] = [],
): MomentEntity<number> => ({
  ...reference(id),
  name: id,
  specifications,
});

const momentMap = (...moments: readonly MomentEntity<number>[]) =>
  new Map<EntityId, MomentEntity<number>>(
    moments.map((entity) => [entity.id, entity]),
  );

const constraint = (
  id: string,
  subject: string,
  relation: MomentRelation,
  target: string,
): MomentConstraint => ({
  id: parseEntityId(id),
  subject: reference(subject),
  relation,
  reference: reference(target),
  provenance: authored,
});

describe("propagateMomentRanges", () => {
  it("turns exact authored values into singleton ranges", () => {
    const result = propagateMomentRanges(
      momentMap(
        moment("first", [exact("first-exact", 1)]),
        moment("second", [exact("second-exact", 2)]),
      ),
      [],
      compareNumbers,
    );

    expect(result).toMatchObject({
      kind: "consistent",
      momentRanges: [
        {
          moment: reference("first"),
          range: {
            lower: { value: 1, inclusive: true },
            upper: { value: 1, inclusive: true },
          },
        },
        {
          moment: reference("second"),
          range: {
            lower: { value: 2, inclusive: true },
            upper: { value: 2, inclusive: true },
          },
        },
      ],
      missingReferences: [],
    });
  });

  it("retains unresolved relative bounds at missing references", () => {
    const first = moment("first", [
      {
        kind: "bounded",
        id: parseEntityId("first-relative-bound"),
        range: {
          minimum: {
            kind: "reference",
            reference: reference("missing"),
            inclusive: false,
          },
          maximum: { kind: "value", value: 10, inclusive: true },
        },
        provenance: authored,
      },
    ]);

    const result = propagateMomentRanges(
      momentMap(first),
      extractMomentReferenceConstraints(first),
      compareNumbers,
    );

    expect(result).toMatchObject({
      kind: "unresolved",
      momentRanges: [
        {
          kind: "feasible",
          moment: reference("first"),
          range: { upper: { value: 10, inclusive: true } },
        },
        {
          kind: "unresolved",
          moment: reference("missing"),
          range: { upper: { value: 10, inclusive: false } },
        },
      ],
      missingReferences: [reference("missing")],
    });
  });

  it("propagates lower and upper bounds across multiple ordering edges", () => {
    const result = propagateMomentRanges(
      momentMap(
        moment("a", [bounded("a-minimum", 2)]),
        moment("b"),
        moment("c", [bounded("c-maximum", undefined, 8)]),
      ),
      [
        constraint("a-before-b", "a", "atOrBefore", "b"),
        constraint("b-before-c", "b", "atOrBefore", "c"),
      ],
      compareNumbers,
    );

    expect(result).toEqual({
      kind: "consistent",
      momentRanges: ["a", "b", "c"].map((id) => ({
        kind: "feasible",
        moment: reference(id),
        range: {
          lower: { value: 2, inclusive: true },
          upper: { value: 8, inclusive: true },
        },
        assertionIds: [
          parseEntityId("a-minimum"),
          parseEntityId("c-maximum"),
        ],
        constraintIds: [
          parseEntityId("a-before-b"),
          parseEntityId("b-before-c"),
        ],
      })),
      missingReferences: [],
    });
  });

  it("makes endpoints propagated through strict constraints exclusive", () => {
    const result = propagateMomentRanges(
      momentMap(
        moment("a", [bounded("a-minimum", 2)]),
        moment("b", [bounded("b-maximum", undefined, 10)]),
      ),
      [constraint("a-before-b", "a", "before", "b")],
      compareNumbers,
    );

    expect(result).toMatchObject({
      kind: "consistent",
      momentRanges: [
        {
          moment: reference("a"),
          range: {
            lower: { value: 2, inclusive: true },
            upper: { value: 10, inclusive: false },
          },
        },
        {
          moment: reference("b"),
          range: {
            lower: { value: 2, inclusive: false },
            upper: { value: 10, inclusive: true },
          },
        },
      ],
    });
  });

  it("reports a contradiction through relative bounds with all causes", () => {
    const a = moment("a", [exact("a-exact", 5)]);
    const b = moment("b", [
      {
        kind: "bounded",
        id: parseEntityId("b-after-a"),
        range: {
          minimum: {
            kind: "reference",
            reference: reference("a"),
            inclusive: true,
          },
        },
        provenance: authored,
      },
    ]);
    const c = moment("c", [
      {
        kind: "bounded",
        id: parseEntityId("c-after-b-up-to-four"),
        range: {
          minimum: {
            kind: "reference",
            reference: reference("b"),
            inclusive: true,
          },
          maximum: { kind: "value", value: 4, inclusive: true },
        },
        provenance: authored,
      },
    ]);
    const result = propagateMomentRanges(
      momentMap(a, b, c),
      [
        ...extractMomentReferenceConstraints(b),
        ...extractMomentReferenceConstraints(c),
      ],
      compareNumbers,
    );

    expect(result.kind).toBe("contradiction");
    if (result.kind !== "contradiction") {
      throw new Error("The propagated ranges should contradict.");
    }
    expect(result.conflicts).toEqual(
      expect.arrayContaining([
        {
          reason: "empty-propagated-range",
          moment: reference("a"),
          lower: { value: 5, inclusive: true },
          upper: { value: 4, inclusive: true },
          assertionIds: [
            parseEntityId("a-exact"),
            parseEntityId("c-after-b-up-to-four"),
          ],
          constraintIds: [
            parseEntityId("b-after-a"),
            parseEntityId("c-after-b-up-to-four"),
          ],
        },
      ]),
    );
  });

  it("reports contradictions at missing referenced moments", () => {
    const result = propagateMomentRanges(
      momentMap(
        moment("a", [exact("a-exact", 5)]),
        moment("b", [exact("b-exact", 4)]),
      ),
      [
        constraint("a-before-missing", "a", "atOrBefore", "missing"),
        constraint("missing-before-b", "missing", "atOrBefore", "b"),
      ],
      compareNumbers,
    );

    expect(result.kind).toBe("contradiction");
    expect(result.missingReferences).toEqual([reference("missing")]);
    if (result.kind !== "contradiction") {
      throw new Error("The missing referenced moment should be contradictory.");
    }
    expect(result.conflicts).toEqual(
      expect.arrayContaining([
        {
          reason: "empty-propagated-range",
          moment: reference("missing"),
          lower: { value: 5, inclusive: true },
          upper: { value: 4, inclusive: true },
          assertionIds: [
            parseEntityId("a-exact"),
            parseEntityId("b-exact"),
          ],
          constraintIds: [
            parseEntityId("a-before-missing"),
            parseEntityId("missing-before-b"),
          ],
        },
      ]),
    );
  });

  it("propagates derived bounds and retains their separate provenance", () => {
    const result = propagateMomentRanges(
      momentMap(moment("a"), moment("b", [bounded("b-maximum", undefined, 4)])),
      [constraint("a-before-b", "a", "atOrBefore", "b")],
      compareNumbers,
      new Map([[
        parseEntityId("a"),
        {
          range: { lower: { value: 5, inclusive: true } },
          constraintIds: [parseEntityId("duration-a")],
        },
      ]]),
    );
    expect(result.kind).toBe("contradiction");
    if (result.kind !== "contradiction") throw new Error("Expected conflict.");
    expect(result.conflicts).toContainEqual({
      reason: "empty-propagated-range",
      moment: reference("b"),
      lower: { value: 5, inclusive: true },
      upper: { value: 4, inclusive: true },
      assertionIds: [parseEntityId("b-maximum")],
      constraintIds: [parseEntityId("a-before-b"), parseEntityId("duration-a")],
      derivedFrom: [reference("a")],
    });
    expect(() => propagateMomentRanges(
      momentMap(moment("a")),
      [],
      compareNumbers,
      new Map([[
        parseEntityId("missing"),
        { range: { lower: { value: 5, inclusive: true } }, constraintIds: [] },
      ]]),
    )).toThrow("Derived range references missing Moment missing.");
  });
});
