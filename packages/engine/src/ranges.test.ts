import { describe, expect, it } from "vitest";
import { intersectRanges } from "./ranges.js";
import type { LiteralRange, RangeEndpoint } from "./ranges.js";

const compareNumbers = (left: number, right: number): number => left - right;
const endpoint = (
  value: number,
  inclusive = true,
): RangeEndpoint<number> => ({ value, inclusive });
const range = (
  lower?: RangeEndpoint<number>,
  upper?: RangeEndpoint<number>,
): LiteralRange<number> => ({
  ...(lower === undefined ? {} : { lower }),
  ...(upper === undefined ? {} : { upper }),
});

describe("intersectRanges", () => {
  it("preserves a feasible exact value", () => {
    expect(
      intersectRanges(
        [
          range(endpoint(4), endpoint(4)),
          range(endpoint(2), endpoint(6)),
        ],
        compareNumbers,
      ),
    ).toEqual({
      kind: "feasible",
      range: range(endpoint(4), endpoint(4)),
    });
  });

  it("identifies incompatible exact values as a contradiction", () => {
    expect(
      intersectRanges(
        [
          range(endpoint(4), endpoint(4)),
          range(endpoint(5), endpoint(5)),
        ],
        compareNumbers,
      ),
    ).toEqual({ kind: "contradiction" });
  });

  it("takes the strongest lower and upper bounds of overlapping ranges", () => {
    expect(
      intersectRanges(
        [
          range(endpoint(1), endpoint(8)),
          range(endpoint(3), endpoint(6)),
          range(endpoint(2), endpoint(7)),
        ],
        compareNumbers,
      ),
    ).toEqual({
      kind: "feasible",
      range: range(endpoint(3), endpoint(6)),
    });
  });

  it("keeps a single point when touching boundaries are both closed", () => {
    expect(
      intersectRanges(
        [
          range(undefined, endpoint(5)),
          range(endpoint(5), undefined),
        ],
        compareNumbers,
      ),
    ).toEqual({
      kind: "feasible",
      range: range(endpoint(5), endpoint(5)),
    });
  });

  it.each([
    [endpoint(5), endpoint(5, false)],
    [endpoint(5, false), endpoint(5)],
    [endpoint(5, false), endpoint(5, false)],
  ])(
    "rejects touching boundaries when either boundary is open",
    (lower, upper) => {
      expect(intersectRanges([range(undefined, upper), range(lower)], compareNumbers))
        .toEqual({ kind: "contradiction" });
    },
  );

  it("preserves unbounded endpoints and an entirely unbounded range", () => {
    expect(
      intersectRanges(
        [
          range(endpoint(2), undefined),
          range(undefined, endpoint(8)),
          range(),
        ],
        compareNumbers,
      ),
    ).toEqual({
      kind: "feasible",
      range: range(endpoint(2), endpoint(8)),
    });

    expect(intersectRanges([range()], compareNumbers)).toEqual({
      kind: "feasible",
      range: range(),
    });
  });

  it("returns the universal range for an empty input collection", () => {
    expect(intersectRanges([], compareNumbers)).toEqual({
      kind: "feasible",
      range: {},
    });
  });
});
