import { parseEntityId } from "@temporize/core";
import type {
  AuthoredProvenance,
  EntityReference,
  TemporalSpecification,
} from "@temporize/core";
import { describe, expect, it } from "vitest";
import { analyzeMomentSpecifications } from "./specifications.js";

const authored: AuthoredProvenance = { kind: "authored" };
const compareNumbers = (left: number, right: number): number => left - right;

const moment = (id: string): EntityReference<"moment"> => ({
  id: parseEntityId(id),
  kind: "moment",
});

const exact = (value: number): TemporalSpecification<number, "moment"> => ({
  kind: "exact",
  value,
  provenance: authored,
});

const bounded = (
  minimum: number,
  maximum: number,
): TemporalSpecification<number, "moment"> => ({
  kind: "bounded",
  range: {
    minimum: { kind: "value", value: minimum, inclusive: true },
    maximum: { kind: "value", value: maximum, inclusive: true },
  },
  provenance: authored,
});

describe("analyzeMomentSpecifications", () => {
  it("intersects exact and bounded authored specifications", () => {
    expect(
      analyzeMomentSpecifications(
        [exact(5), bounded(2, 8)],
        compareNumbers,
      ),
    ).toEqual({
      kind: "feasible",
      range: {
        lower: { value: 5, inclusive: true },
        upper: { value: 5, inclusive: true },
      },
    });
  });

  it("reports incompatible literal specifications as a contradiction", () => {
    expect(
      analyzeMomentSpecifications(
        [bounded(1, 3), bounded(4, 6)],
        compareNumbers,
      ),
    ).toEqual({ kind: "contradiction" });
  });

  it("reports an internally reversed literal range as a contradiction", () => {
    expect(
      analyzeMomentSpecifications(
        [
          {
            kind: "bounded",
            range: {
              minimum: { kind: "value", value: 8, inclusive: true },
              maximum: { kind: "value", value: 5, inclusive: true },
            },
            provenance: authored,
          },
        ],
        compareNumbers,
      ),
    ).toEqual({ kind: "contradiction" });
  });

  it("does not mistake unresolved specifications for an unbounded result", () => {
    expect(
      analyzeMomentSpecifications(
        [{ kind: "unresolved", provenance: authored }],
        compareNumbers,
      ),
    ).toEqual({
      kind: "unresolved",
      reason: "no-literal-specification",
      references: [],
      relativeBounds: [],
    });
    expect(analyzeMomentSpecifications([], compareNumbers)).toEqual({
      kind: "unresolved",
      reason: "no-literal-specification",
      references: [],
      relativeBounds: [],
    });
  });

  it("retains known literal bounds while leaving relative references unresolved", () => {
    const reference = moment("moment-b");
    const repeatedReference = moment("moment-b");
    const specification: TemporalSpecification<number, "moment"> = {
      kind: "bounded",
      range: {
        minimum: {
          kind: "reference",
          reference,
          inclusive: false,
        },
        maximum: { kind: "value", value: 10, inclusive: true },
      },
      provenance: authored,
    };
    const repeatedSpecification: TemporalSpecification<number, "moment"> = {
      kind: "bounded",
      range: {
        minimum: {
          kind: "reference",
          reference: repeatedReference,
          inclusive: false,
        },
        maximum: { kind: "value", value: 12, inclusive: true },
      },
      provenance: authored,
    };

    expect(
      analyzeMomentSpecifications(
        [specification, repeatedSpecification],
        compareNumbers,
      ),
    ).toEqual({
      kind: "unresolved",
      reason: "relative-reference",
      knownRange: {
        upper: { value: 10, inclusive: true },
      },
      references: [reference],
      relativeBounds: [
        {
          direction: "minimum",
          reference,
          inclusive: false,
        },
        {
          direction: "minimum",
          reference: repeatedReference,
          inclusive: false,
        },
      ],
    });
  });

  it("uses available literal assertions alongside unresolved assertions", () => {
    expect(
      analyzeMomentSpecifications(
        [exact(7), { kind: "unresolved", provenance: authored }],
        compareNumbers,
      ),
    ).toEqual({
      kind: "feasible",
      range: {
        lower: { value: 7, inclusive: true },
        upper: { value: 7, inclusive: true },
      },
    });
  });
});
