import { Temporal } from "@js-temporal/polyfill";
import type { CalendarDurationExpression } from "@temporize/core";
import { describe, expect, it } from "vitest";
import { evaluateCalendarDurationExpressions } from "./index.js";

describe("evaluateCalendarDurationExpressions", () => {
  it("retains expressions as unresolved when no anchor is available", () => {
    const expressions = [
      { components: [{ unit: "months", value: 1 }] },
    ] as const satisfies readonly CalendarDurationExpression[];

    expect(evaluateCalendarDurationExpressions(expressions)).toEqual({
      kind: "unresolved",
      reason: "missing-anchor",
      expressions,
    });
  });

  it("applies expressions sequentially at a month end", () => {
    const expressions = [
      { components: [{ unit: "months", value: 1 }] },
      { components: [{ unit: "months", value: 1 }] },
    ] as const satisfies readonly CalendarDurationExpression[];

    const result = evaluateCalendarDurationExpressions(
      expressions,
      Temporal.PlainDate.from("2021-01-31"),
    );

    expect(result.kind).toBe("resolved");
    if (result.kind !== "resolved") {
      throw new Error("The anchored duration should resolve.");
    }
    expect(result.expressions).toEqual(expressions);
    expect(
      result.steps.map((step) => [step.start.toString(), step.end.toString()]),
    ).toEqual([
      ["2021-01-31", "2021-02-28"],
      ["2021-02-28", "2021-03-28"],
    ]);
    expect(result.end.toString()).toBe("2021-03-28");
  });

  it("preserves component order and derives elapsed calendar days", () => {
    const expression = {
      components: [
        { unit: "months", value: 1 },
        { unit: "days", value: 1 },
      ],
    } as const satisfies CalendarDurationExpression;

    const result = evaluateCalendarDurationExpressions(
      [expression],
      Temporal.PlainDate.from("2020-01-30"),
    );
    const reversedResult = evaluateCalendarDurationExpressions(
      [{ components: [...expression.components].reverse() }],
      Temporal.PlainDate.from("2020-01-30"),
    );

    expect(result.kind).toBe("resolved");
    if (result.kind !== "resolved") {
      throw new Error("The anchored duration should resolve.");
    }
    expect(result.expressions).toEqual([expression]);
    expect(
      result.steps.map((step) => [
        step.component,
        step.start.toString(),
        step.end.toString(),
      ]),
    ).toEqual([
      [{ unit: "months", value: 1 }, "2020-01-30", "2020-02-29"],
      [{ unit: "days", value: 1 }, "2020-02-29", "2020-03-01"],
    ]);
    expect(result.end.toString()).toBe("2020-03-01");
    expect(result.elapsedDays).toBe(31);
    expect(reversedResult.kind).toBe("resolved");
    if (reversedResult.kind !== "resolved") {
      throw new Error("The reversed anchored duration should resolve.");
    }
    expect(reversedResult.end.toString()).toBe("2020-02-29");
  });

  it("surfaces invalid Temporal duration components", () => {
    const expression = {
      components: [{ unit: "months", value: 1.5 }],
    } as const satisfies CalendarDurationExpression;

    expect(() =>
      evaluateCalendarDurationExpressions(
        [expression],
        Temporal.PlainDate.from("2021-01-31"),
      ),
    ).toThrow(RangeError);
  });
});
