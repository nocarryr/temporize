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
import { analyzeMomentModel } from "./model.js";

const authored: AuthoredProvenance = { kind: "authored" };
const compareNumbers = (left: number, right: number): number => left - right;

const reference = (id: string): EntityReference<"moment"> => ({
  id: parseEntityId(id),
  kind: "moment",
});

const exact = (
  momentId: string,
  value: number,
): TemporalSpecification<number, "moment"> => ({
  kind: "exact",
  id: parseEntityId(`${momentId}-specification`),
  value,
  provenance: authored,
});

const moment = (
  id: string,
  specifications: readonly TemporalSpecification<number, "moment">[],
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

describe("analyzeMomentModel", () => {
  it("combines exact specification and relation checks", () => {
    const moments = momentMap(
      moment("first", [exact("first", 1)]),
      moment("second", [exact("second", 2)]),
    );

    expect(
      analyzeMomentModel(
        moments,
        [constraint("first-before-second", "first", "before", "second")],
        compareNumbers,
      ),
    ).toMatchObject({
      status: "consistent",
      relationConsistency: { kind: "consistent" },
      exactRelationAnalysis: { kind: "consistent" },
      rangePropagation: {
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
      },
      missingReferences: [],
    });
  });

  it("reports contradictions between exact values and authored relations", () => {
    const moments = momentMap(
      moment("first", [exact("first", 2)]),
      moment("second", [exact("second", 1)]),
    );

    expect(
      analyzeMomentModel(
        moments,
        [constraint("first-before-second", "first", "before", "second")],
        compareNumbers,
      ),
    ).toMatchObject({
      status: "contradiction",
      exactRelationAnalysis: {
        kind: "contradiction",
        conflicts: [
          {
            reason: "exact-values-violate-relation",
            constraintId: parseEntityId("first-before-second"),
          },
        ],
      },
    });
  });

  it("detects contradictions propagated across multiple relations", () => {
    const moments = momentMap(
      moment("first", [exact("first", 5)]),
      moment("middle", []),
      moment("last", [exact("last", 4)]),
    );

    const analysis = analyzeMomentModel(
      moments,
      [
        constraint(
          "first-at-or-before-middle",
          "first",
          "atOrBefore",
          "middle",
        ),
        constraint(
          "middle-at-or-before-last",
          "middle",
          "atOrBefore",
          "last",
        ),
      ],
      compareNumbers,
    );
    expect(analysis).toMatchObject({
      status: "contradiction",
      relationConsistency: { kind: "consistent" },
      exactRelationAnalysis: { kind: "unresolved" },
      rangePropagation: { kind: "contradiction" },
    });
    if (analysis.rangePropagation.kind !== "contradiction") {
      throw new Error("The propagated ranges should contradict.");
    }
    expect(analysis.rangePropagation.conflicts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          reason: "empty-propagated-range",
          moment: reference("middle"),
          lower: { value: 5, inclusive: true },
          upper: { value: 4, inclusive: true },
          assertionIds: [
            parseEntityId("first-specification"),
            parseEntityId("last-specification"),
          ],
          constraintIds: [
            parseEntityId("first-at-or-before-middle"),
            parseEntityId("middle-at-or-before-last"),
          ],
        }),
      ]),
    );
  });

  it("retains unresolved relative bounds and reports missing moments", () => {
    const moments = momentMap(
      moment("first", [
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
      ]),
    );

    expect(analyzeMomentModel(moments, [], compareNumbers)).toMatchObject({
      status: "unresolved",
      missingReferences: [reference("missing")],
      rangePropagation: {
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
      },
      specificationAnalyses: [
        {
          analysis: {
            kind: "unresolved",
            reason: "relative-reference",
            knownRange: { upper: { value: 10, inclusive: true } },
            relativeBounds: [
              {
                assertionId: parseEntityId("first-relative-bound"),
                direction: "minimum",
                reference: reference("missing"),
                inclusive: false,
              },
            ],
          },
        },
      ],
    });
  });

  it("combines reference bounds to find a strict cycle", () => {
    const moments = momentMap(
      moment("first", [
        {
          kind: "bounded",
          id: parseEntityId("first-after-second"),
          range: {
            minimum: {
              kind: "reference",
              reference: reference("second"),
              inclusive: false,
            },
          },
          provenance: authored,
        },
      ]),
      moment("second", [
        {
          kind: "bounded",
          id: parseEntityId("second-at-or-after-first"),
          range: {
            minimum: {
              kind: "reference",
              reference: reference("first"),
              inclusive: true,
            },
          },
          provenance: authored,
        },
      ]),
    );

    expect(analyzeMomentModel(moments, [], compareNumbers)).toMatchObject({
      status: "contradiction",
      relationConsistency: {
        kind: "contradiction",
        conflicts: [
          {
            reason: "strict-cycle",
            constraintIds: [
              parseEntityId("first-after-second"),
              parseEntityId("second-at-or-after-first"),
            ],
          },
        ],
      },
    });
  });
});
