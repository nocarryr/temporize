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
