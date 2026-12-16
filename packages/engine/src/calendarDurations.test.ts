import { Temporal } from "@js-temporal/polyfill";
import {
  parseEntityId,
  type BoundedCalendarDuration,
  type CalendarDurationBounds,
  type CalendarDurationConstraint,
  type CalendarDurationExpression,
  type DefinedCalendarDuration,
} from "@temporize/core";
import { describe, expect, it } from "vitest";
import {
  evaluateBoundedCalendarDurationConstraint,
  evaluateCalendarDurationBounds,
  evaluateCalendarDurationConstraint,
  evaluateCalendarDurationExpressions,
  evaluateInverseCalendarDurationConstraint,
} from "./index.js";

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

  describe("evaluateCalendarDurationBounds", () => {
    const bounds = {
      minimum: {
        expression: { components: [{ unit: "days", value: 5 }] },
        inclusive: true,
      },
      maximum: {
        expression: { components: [{ unit: "days", value: 10 }] },
        inclusive: true,
      },
    } as const satisfies CalendarDurationBounds;

    it("preserves authored bounds until an anchor is available", () => {
      expect(evaluateCalendarDurationBounds(bounds)).toEqual({
        kind: "unresolved",
        reason: "missing-anchor",
        bounds,
      });
    });

    it("derives an inclusive date range from a real anchor", () => {
      const result = evaluateCalendarDurationBounds(
        bounds,
        Temporal.PlainDate.from("2020-02-25"),
      );
      expect(result.kind).toBe("resolved");
      if (result.kind === "unresolved") throw new Error("Expected anchored bounds.");
      expect(result.range.lower?.value.toString()).toBe("2020-03-01");
      expect(result.range.upper?.value.toString()).toBe("2020-03-06");
      expect(result.range.lower?.inclusive).toBe(true);
      expect(result.minimum?.steps[0]?.component).toEqual({ unit: "days", value: 5 });
      expect(result.bounds).toBe(bounds);
    });

    it("evaluates mixed units at the anchor before comparing bounds", () => {
      const mixed = {
        minimum: {
          expression: { components: [{ unit: "months", value: 1 }] },
          inclusive: true,
        },
        maximum: {
          expression: { components: [{ unit: "days", value: 30 }] },
          inclusive: true,
        },
      } as const satisfies CalendarDurationBounds;
      expect(evaluateCalendarDurationBounds(mixed, Temporal.PlainDate.from("2021-01-31")).kind)
        .toBe("resolved");
      expect(evaluateCalendarDurationBounds(mixed, Temporal.PlainDate.from("2021-03-01")).kind)
        .toBe("contradiction");
    });

    it("detects empty date ranges including adjacent exclusive endpoints", () => {
      const exclusive = {
        ...bounds,
        minimum: { ...bounds.minimum, inclusive: false },
        maximum: {
          expression: { components: [{ unit: "days", value: 6 }] },
          inclusive: false,
        },
      } as const satisfies CalendarDurationBounds;
      const result = evaluateCalendarDurationBounds(
        exclusive,
        Temporal.PlainDate.from("2020-01-01"),
      );
      expect(result.kind).toBe("contradiction");
      if (result.kind === "unresolved") throw new Error("Expected anchored bounds.");
      expect(result.range.lower?.inclusive).toBe(false);
      expect(result.range.upper?.inclusive).toBe(false);
    });

    it("supports one-sided and negative duration bounds", () => {
      const result = evaluateCalendarDurationBounds(
        { maximum: {
          expression: { components: [{ unit: "days", value: -2 }] },
          inclusive: false,
        } },
        Temporal.PlainDate.from("2020-01-01"),
      );
      expect(result.kind).toBe("resolved");
      if (result.kind === "unresolved") throw new Error("Expected anchored bounds.");
      expect(result.range.lower).toBeUndefined();
      expect(result.range.upper?.value.toString()).toBe("2019-12-30");
      expect(result.range.upper?.inclusive).toBe(false);
    });

    it("detects one-sided exclusive bounds at Temporal's date limits", () => {
      const exclusiveZero = {
        expression: { components: [{ unit: "days", value: 0 }] },
        inclusive: false,
      } as const;
      expect(evaluateCalendarDurationBounds(
        { minimum: exclusiveZero },
        Temporal.PlainDate.from("+275760-09-13"),
      ).kind).toBe("contradiction");
      expect(evaluateCalendarDurationBounds(
        { maximum: exclusiveZero },
        Temporal.PlainDate.from("-271821-04-19"),
      ).kind).toBe("contradiction");
    });
  });

  describe("evaluateBoundedCalendarDurationConstraint", () => {
    const duration: BoundedCalendarDuration = {
      id: parseEntityId("bounded-duration"),
      kind: "duration",
      name: "Five to ten days",
      bounds: {
        minimum: {
          expression: { components: [{ unit: "days", value: 5 }] },
          inclusive: true,
        },
        maximum: {
          expression: { components: [{ unit: "days", value: 10 }] },
          inclusive: false,
        },
      },
      provenance: { kind: "authored" },
    };
    const constraint: CalendarDurationConstraint = {
      id: parseEntityId("bounded-constraint"),
      start: { kind: "moment", id: parseEntityId("start") },
      end: { kind: "moment", id: parseEntityId("end") },
      duration: { kind: "duration", id: duration.id },
      provenance: { kind: "authored" },
    };
    const anchor = Temporal.PlainDate.from("2020-02-25");

    it("derives a range and checks an asserted endpoint without replacing it", () => {
      const derived = evaluateBoundedCalendarDurationConstraint(
        constraint, duration, anchor,
      );
      expect(derived.kind).toBe("derived");
      if (derived.kind === "unresolved") throw new Error("Expected anchored bounds.");
      expect(derived.provenance.inputs).toEqual([
        constraint.start,
        constraint.duration,
        { kind: "constraint", id: constraint.id },
      ]);
      expect(evaluateBoundedCalendarDurationConstraint(
        constraint, duration, anchor, Temporal.PlainDate.from("2020-03-01"),
      ).kind).toBe("consistent");
      expect(evaluateBoundedCalendarDurationConstraint(
        constraint, duration, anchor, Temporal.PlainDate.from("2020-03-06"),
      ).kind).toBe("contradiction");
    });

    it("retains missing anchors and checks self-references and duration IDs", () => {
      expect(evaluateBoundedCalendarDurationConstraint(
        constraint, duration, undefined, anchor,
      )).toEqual({ kind: "unresolved", reason: "missing-anchor" });
      expect(evaluateBoundedCalendarDurationConstraint(
        { ...constraint, end: constraint.start }, duration, anchor,
      ).kind).toBe("contradiction");
      expect(() => evaluateBoundedCalendarDurationConstraint(
        constraint, { ...duration, id: parseEntityId("other") }, anchor,
      )).toThrow("Duration does not match the constraint reference.");
      expect(evaluateBoundedCalendarDurationConstraint(constraint, {
        ...duration,
        bounds: {
          ...duration.bounds,
          maximum: {
            expression: { components: [{ unit: "days", value: 1 }] },
            inclusive: true,
          },
        },
      }, anchor).kind).toBe("contradiction");
    });
  });

  describe("evaluateCalendarDurationConstraint", () => {
    const duration: DefinedCalendarDuration = {
      id: parseEntityId("duration-1"),
      kind: "duration",
      name: "One month and one day",
      expression: {
        components: [
          { unit: "months", value: 1 },
          { unit: "days", value: 1 },
        ],
      },
      provenance: { kind: "authored" },
    };
    const constraint: CalendarDurationConstraint = {
      id: parseEntityId("constraint-1"),
      start: { kind: "moment", id: parseEntityId("start") },
      end: { kind: "moment", id: parseEntityId("end") },
      duration: { kind: "duration", id: duration.id },
      provenance: { kind: "authored" },
    };

    it("remains unresolved without a real start date", () => {
      expect(
        evaluateCalendarDurationConstraint(
          constraint,
          duration,
          undefined,
          Temporal.PlainDate.from("2020-03-01"),
        ),
      ).toEqual({ kind: "unresolved", reason: "missing-anchor" });
    });

    it("derives an end with ordered calendar arithmetic and provenance", () => {
      const result = evaluateCalendarDurationConstraint(
        constraint,
        duration,
        Temporal.PlainDate.from("2020-01-30"),
      );
      expect(result.kind).toBe("derived");
      if (result.kind === "unresolved") {
        throw new Error("The anchored constraint should derive an end.");
      }
      expect(result.expectedEnd.toString()).toBe("2020-03-01");
      expect(result.evaluation.steps).toHaveLength(2);
      expect(result.provenance.inputs).toEqual([
        constraint.start,
        constraint.duration,
        { kind: "constraint", id: constraint.id },
      ]);
    });

    it("distinguishes a matching end date from a contradiction", () => {
      const anchor = Temporal.PlainDate.from("2020-01-30");
      expect(
        evaluateCalendarDurationConstraint(
          constraint,
          duration,
          anchor,
          Temporal.PlainDate.from("2020-03-01"),
        ).kind,
      ).toBe("consistent");
      expect(
        evaluateCalendarDurationConstraint(
          constraint,
          duration,
          anchor,
          Temporal.PlainDate.from("2020-02-29"),
        ).kind,
      ).toBe("contradiction");
    });

    it("rejects a duration that does not match the typed reference", () => {
      expect(() =>
        evaluateCalendarDurationConstraint(constraint, {
          ...duration,
          id: parseEntityId("other-duration"),
        }),
      ).toThrow("Duration does not match the constraint reference.");
    });

    it("checks a relationship from a Moment to itself against the anchor", () => {
      const selfConstraint = { ...constraint, end: constraint.start };
      const anchor = Temporal.PlainDate.from("2020-01-30");
      expect(
        evaluateCalendarDurationConstraint(selfConstraint, duration, anchor).kind,
      ).toBe("contradiction");
      expect(() =>
        evaluateCalendarDurationConstraint(
          selfConstraint,
          duration,
          anchor,
          Temporal.PlainDate.from("2020-03-01"),
        ),
      ).toThrow("The same Moment cannot have two different exact dates.");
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

  describe("evaluateInverseCalendarDurationConstraint", () => {
    const duration: DefinedCalendarDuration = {
      id: parseEntityId("fixed-duration"),
      kind: "duration",
      name: "One week and two days",
      expression: {
        components: [{ unit: "weeks", value: 1 }, { unit: "days", value: 2 }],
      },
      provenance: { kind: "authored" },
    };
    const constraint: CalendarDurationConstraint = {
      id: parseEntityId("fixed-constraint"),
      start: { kind: "moment", id: parseEntityId("start") },
      end: { kind: "moment", id: parseEntityId("end") },
      duration: { kind: "duration", id: duration.id },
      provenance: { kind: "authored" },
    };
    const end = Temporal.PlainDate.from("2020-03-09");

    it("derives and verifies a start without changing the authored expression", () => {
      const result = evaluateInverseCalendarDurationConstraint(constraint, duration, end);
      expect(result.kind).toBe("derived");
      if (result.kind === "unresolved") throw new Error("Expected an anchored result.");
      expect(result.expectedStart.toString()).toBe("2020-02-29");
      expect(result.evaluation.end.toString()).toBe("2020-03-09");
      expect(result.provenance.inputs).toEqual([
        constraint.end,
        constraint.duration,
        { kind: "constraint", id: constraint.id },
      ]);
      expect(duration.expression.components).toEqual([
        { unit: "weeks", value: 1 },
        { unit: "days", value: 2 },
      ]);
      expect(evaluateInverseCalendarDurationConstraint(
        constraint, duration, end, Temporal.PlainDate.from("2020-02-29"),
      ).kind).toBe("consistent");
      expect(evaluateInverseCalendarDurationConstraint(
        constraint, duration, end, Temporal.PlainDate.from("2020-03-01"),
      ).kind).toBe("contradiction");
      const signed = evaluateInverseCalendarDurationConstraint(constraint, {
        ...duration,
        expression: { components: [{ unit: "weeks", value: -1 }, { unit: "days", value: 2 }] },
      }, end);
      expect(signed.kind).toBe("derived");
      if (signed.kind === "unresolved") throw new Error("Expected an anchored result.");
      expect(signed.expectedStart.toString()).toBe("2020-03-14");
    });

    it("leaves missing ends and month/year expressions unresolved", () => {
      expect(evaluateInverseCalendarDurationConstraint(constraint, duration)).toEqual({
        kind: "unresolved",
        reason: "missing-end",
      });
      expect(evaluateInverseCalendarDurationConstraint(constraint, {
        ...duration,
        expression: { components: [{ unit: "months", value: 1 }] },
      }, end)).toEqual({
        kind: "unresolved",
        reason: "non-invertible-expression",
      });
    });

    it("checks self-relations and surfaces invalid calendar arithmetic", () => {
      expect(evaluateInverseCalendarDurationConstraint(
        { ...constraint, start: constraint.end }, duration, end,
      ).kind).toBe("contradiction");
      expect(() => evaluateInverseCalendarDurationConstraint(
        constraint,
        { ...duration, expression: { components: [{ unit: "days", value: 1.5 }] } },
        end,
      )).toThrow(RangeError);
    });
  });
});
