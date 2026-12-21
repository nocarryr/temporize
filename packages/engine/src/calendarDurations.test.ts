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
  evaluateInverseBoundedCalendarDurationConstraint,
  evaluateInverseCalendarDurationRangeConstraint,
  type InverseCalendarDurationRangeConstraintEvaluation,
} from "./index.js";

describe("evaluateCalendarDurationExpressions", () => {
  it("inverts bounded day/week expressions with exclusive endpoints and provenance", () => {
    const provenance = { kind: "authored" } as const;
    const constraint: CalendarDurationConstraint = {
      id: parseEntityId("edge"), start: { kind: "moment", id: parseEntityId("start") },
      end: { kind: "moment", id: parseEntityId("end") },
      duration: { kind: "duration", id: parseEntityId("duration") }, provenance,
    };
    const duration: BoundedCalendarDuration = {
      id: constraint.duration.id, kind: "duration", name: "Window", provenance,
      bounds: {
        minimum: { expression: { components: [{ unit: "weeks", value: -1 }, { unit: "days", value: 2 }] }, inclusive: false },
        maximum: { expression: { components: [{ unit: "days", value: 3 }] }, inclusive: false },
      },
    };
    const end = Temporal.PlainDate.from("2020-03-01");
    const result = evaluateInverseBoundedCalendarDurationConstraint(constraint, duration, end);
    expect(result.kind).toBe("derived");
    if (result.kind !== "derived") throw new Error("Expected an inverse range.");
    expect(result.expectedStart?.lower?.value.toString()).toBe("2020-02-28");
    expect(result.expectedStart?.upper?.value.toString()).toBe("2020-03-05");
    expect(result.provenance.inputs).toEqual([constraint.end, constraint.duration, { id: constraint.id, kind: "constraint" }]);
    for (let offset = -5; offset <= 7; offset++) {
      const start = end.add({ days: offset });
      const forward = evaluateBoundedCalendarDurationConstraint(constraint, duration, start, end);
      const expected = offset >= -2 && offset <= 4;
      expect(forward.kind === "consistent").toBe(expected);
    }
    expect(evaluateInverseBoundedCalendarDurationConstraint(constraint, duration).kind).toBe("unresolved");
    const thresholdInverse = evaluateInverseBoundedCalendarDurationConstraint(constraint, {
      ...duration, bounds: { minimum: duration.bounds.minimum! },
    }, end);
    expect(thresholdInverse.kind).toBe("derived");
    if (thresholdInverse.kind !== "derived") throw new Error("Expected an inverse threshold.");
    expect(thresholdInverse.expectedStart.upper?.value.toString()).toBe("2020-03-05");
    const monthThreshold = evaluateInverseBoundedCalendarDurationConstraint(constraint, {
      ...duration,
      bounds: { maximum: { expression: { components: [{ unit: "months", value: -1 }] }, inclusive: true } },
    }, Temporal.PlainDate.from("2020-02-28"));
    expect(monthThreshold.kind).toBe("derived");
    if (monthThreshold.kind !== "derived") throw new Error("Expected an inverse month threshold.");
    expect(monthThreshold.expectedStart.lower?.value.toString()).toBe("2020-03-28");
    expect(evaluateInverseBoundedCalendarDurationConstraint(constraint, {
      ...duration, bounds: { minimum: { expression: { components: [{ unit: "months", value: 1 }] }, inclusive: true },
        maximum: duration.bounds.maximum! },
    }, end).kind).toBe("unresolved");
    const empty = { ...duration, bounds: {
      minimum: { expression: { components: [{ unit: "days" as const, value: 3 }] }, inclusive: false },
      maximum: { expression: { components: [{ unit: "days" as const, value: 4 }] }, inclusive: false },
    } };
    expect(evaluateInverseBoundedCalendarDurationConstraint(constraint, empty, end).kind).toBe("contradiction");
    expect(evaluateInverseBoundedCalendarDurationConstraint(
      { ...constraint, start: constraint.end }, duration, end,
    )).toEqual({ kind: "unresolved", reason: "unsupported-bounds" });
    expect(evaluateInverseBoundedCalendarDurationConstraint(
      constraint, duration, Temporal.PlainDate.from("-271821-04-19"),
    )).toEqual({ kind: "unresolved", reason: "date-limit" });
    const intermediateOverflow = {
      ...duration, bounds: {
        minimum: { expression: { components: [{ unit: "days" as const, value: 2 },
          { unit: "days" as const, value: -2 }] }, inclusive: true },
        maximum: { expression: { components: [{ unit: "days" as const, value: 0 }] }, inclusive: true },
      },
    };
    expect(evaluateInverseBoundedCalendarDurationConstraint(
      constraint, intermediateOverflow, Temporal.PlainDate.from("+275760-09-12"),
    )).toEqual({ kind: "unresolved", reason: "date-limit" });
    expect(() => evaluateInverseBoundedCalendarDurationConstraint(constraint, {
      ...duration, bounds: {
        minimum: { expression: { components: [{ unit: "days", value: 1.5 }] }, inclusive: true },
        maximum: duration.bounds.maximum!,
      },
    }, end)).toThrow(RangeError);
  });

  it("searches a valid interior for one-sided day/week offsets", () => {
    const provenance = { kind: "authored" } as const;
    const constraint: CalendarDurationConstraint = {
      id: parseEntityId("interior-edge"), start: { kind: "moment", id: parseEntityId("start") },
      end: { kind: "moment", id: parseEntityId("end") },
      duration: { kind: "duration", id: parseEntityId("interior-duration") }, provenance,
    };
    const expression: CalendarDurationExpression = {
      components: [{ unit: "days", value: -1 }, { unit: "days", value: 2 }],
    };
    const end = Temporal.PlainDate.from("2020-01-02");
    const cases = [
      { side: "minimum", inclusive: true, endpoint: "upper", expected: "2020-01-01" },
      { side: "minimum", inclusive: false, endpoint: "upper", expected: "2019-12-31" },
      { side: "maximum", inclusive: true, endpoint: "lower", expected: "2020-01-01" },
      { side: "maximum", inclusive: false, endpoint: "lower", expected: "2020-01-02" },
    ] as const;
    for (const test of cases) {
      const result = evaluateInverseBoundedCalendarDurationConstraint(constraint, {
        id: constraint.duration.id,
        kind: "duration",
        name: "Interior offset",
        provenance,
        bounds: test.side === "minimum"
          ? { minimum: { expression, inclusive: test.inclusive } }
          : { maximum: { expression, inclusive: test.inclusive } },
      }, end);
      expect(result.kind).toBe("derived");
      if (result.kind !== "derived") throw new Error(`Expected a derived ${test.side}.`);
      expect(result.expectedStart[test.endpoint]?.value.toString()).toBe(test.expected);
      expect(result.expectedStart.lower?.value.toString()).toBe(
        test.side === "minimum" ? "-271821-04-20" : test.expected,
      );
      expect(result.expectedStart.lower?.inclusive).toBe(true);
      expect(result.expectedStart.upper?.value.toString()).toBe(
        test.side === "minimum" ? test.expected : "+275760-09-12",
      );
      expect(result.expectedStart.upper?.inclusive).toBe(true);
    }

    const noValidDate = evaluateInverseBoundedCalendarDurationConstraint(constraint, {
      id: constraint.duration.id,
      kind: "duration",
      name: "No valid offset",
      provenance,
      bounds: {
        minimum: {
          expression: {
            components: [
              { unit: "days", value: -100_000_000 },
              { unit: "days", value: 300_000_000 },
            ],
          },
          inclusive: true,
        },
      },
    }, end);
    expect(noValidDate).toEqual({ kind: "unresolved", reason: "date-limit" });

    const noSatisfiedInequality = evaluateInverseBoundedCalendarDurationConstraint(constraint, {
      id: constraint.duration.id,
      kind: "duration",
      name: "Unsatisfied threshold",
      provenance,
      bounds: {
        minimum: {
          expression: { components: [{ unit: "days", value: 1 }] },
          inclusive: true,
        },
      },
    }, Temporal.PlainDate.from("-271821-04-19"));
    expect(noSatisfiedInequality.kind).toBe("contradiction");
  });

  it("refines mixed-component evaluable domains before one-sided thresholds", () => {
    const provenance = { kind: "authored" } as const;
    const constraint: CalendarDurationConstraint = {
      id: parseEntityId("mixed-domain-edge"), start: { kind: "moment", id: parseEntityId("start") },
      end: { kind: "moment", id: parseEntityId("end") },
      duration: { kind: "duration", id: parseEntityId("mixed-domain-duration") }, provenance,
    };
    const inverse = (
      expression: CalendarDurationExpression,
      side: "minimum" | "maximum",
      inclusive: boolean,
      end: Temporal.PlainDate,
    ) => evaluateInverseBoundedCalendarDurationConstraint(constraint, {
      id: constraint.duration.id,
      kind: "duration",
      name: "Mixed domain",
      provenance,
      bounds: side === "minimum"
        ? { minimum: { expression, inclusive } }
        : { maximum: { expression, inclusive } },
    }, end);
    const expectEndpoint = (
      expression: CalendarDurationExpression,
      side: "minimum" | "maximum",
      inclusive: boolean,
      endpoint: "lower" | "upper",
      expected: string,
      end = Temporal.PlainDate.from("2020-03-01"),
    ) => {
      const result = inverse(expression, side, inclusive, end);
      expect(result.kind).toBe("derived");
      if (result.kind !== "derived") throw new Error(`Expected a derived ${side}.`);
      expect(result.expectedStart[endpoint]?.value.toString()).toBe(expected);
    };
    const boundaries = [
      { side: "minimum", inclusive: true, endpoint: "upper", expected: "2020-02-03" },
      { side: "minimum", inclusive: false, endpoint: "upper", expected: "2020-02-02" },
      { side: "maximum", inclusive: true, endpoint: "lower", expected: "2020-02-03" },
      { side: "maximum", inclusive: false, endpoint: "lower", expected: "2020-02-04" },
    ] as const;
    const expressions: CalendarDurationExpression[] = [
      { components: [{ unit: "days", value: -2 }, { unit: "months", value: 1 }] },
      { components: [{ unit: "months", value: 1 }, { unit: "days", value: -2 }] },
    ];
    for (const expression of expressions) {
      for (const boundary of boundaries) {
        expectEndpoint(
          expression,
          boundary.side,
          boundary.inclusive,
          boundary.endpoint,
          boundary.expected,
        );
      }
    }

    const skewed: CalendarDurationExpression = {
      components: [{ unit: "days", value: -120_000_000 }, { unit: "months", value: 2_000_000 }],
    };
    expectEndpoint(skewed, "minimum", true, "upper", "+163902-05-05");
    expectEndpoint(skewed, "maximum", true, "lower", "+163902-05-05");

    const mixedSigns: CalendarDurationExpression = {
      components: [
        { unit: "weeks", value: 2 },
        { unit: "months", value: -1 },
        { unit: "days", value: -3 },
      ],
    };
    expectEndpoint(mixedSigns, "minimum", true, "upper", "2020-03-21");
    expectEndpoint(mixedSigns, "maximum", true, "lower", "2020-03-21");

    const empty: CalendarDurationExpression = {
      components: [{ unit: "days", value: -300_000_000 }, { unit: "months", value: 1 }],
    };
    expect(inverse(empty, "minimum", true, Temporal.PlainDate.from("2020-03-01")))
      .toEqual({ kind: "unresolved", reason: "date-limit" });
    expect(inverse(empty, "maximum", true, Temporal.PlainDate.from("2020-03-01")))
      .toEqual({ kind: "unresolved", reason: "date-limit" });

    expect(inverse(
      expressions[0]!,
      "minimum",
      true,
      Temporal.PlainDate.from("-271821-04-19"),
    ).kind).toBe("contradiction");
    expect(inverse(
      expressions[0]!,
      "maximum",
      false,
      Temporal.PlainDate.from("+275760-09-13"),
    ).kind).toBe("contradiction");
  });

  it("cross-checks bounded inverses against forward evaluation for signed ranges", () => {
    const provenance = { kind: "authored" } as const;
    const constraint: CalendarDurationConstraint = {
      id: parseEntityId("bounded-edge"), start: { kind: "moment", id: parseEntityId("start") },
      end: { kind: "moment", id: parseEntityId("end") },
      duration: { kind: "duration", id: parseEntityId("window") }, provenance,
    };
    const end = Temporal.PlainDate.from("2020-03-01");
    for (const minimum of [-5, -1, 0, 2]) {
      for (const maximum of [-2, 0, 2, 5]) {
        for (const minInclusive of [false, true]) {
          for (const maxInclusive of [false, true]) {
            const duration: BoundedCalendarDuration = {
              id: constraint.duration.id, kind: "duration", name: "Window", provenance,
              bounds: {
                minimum: { expression: { components: [{ unit: "days", value: minimum }] }, inclusive: minInclusive },
                maximum: { expression: { components: [{ unit: "days", value: maximum }] }, inclusive: maxInclusive },
              },
            };
            const inverse = evaluateInverseBoundedCalendarDurationConstraint(constraint, duration, end);
            expect(inverse.kind).not.toBe("unresolved");
            let matches = 0;
            for (let offset = -8; offset <= 8; offset++) {
              const start = end.add({ days: offset });
              const forward = evaluateBoundedCalendarDurationConstraint(constraint, duration, start, end);
              const inRange = inverse.kind === "derived" && inverse.expectedStart !== undefined &&
                Temporal.PlainDate.compare(start, inverse.expectedStart.lower!.value) >= 0 &&
                Temporal.PlainDate.compare(start, inverse.expectedStart.upper!.value) <= 0;
              expect(inRange).toBe(forward.kind === "consistent");
              if (inRange) matches++;
            }
            expect(inverse.kind === "contradiction").toBe(matches === 0);
          }
        }
      }
    }
  });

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
      if (result.kind !== "derived") throw new Error("Expected an anchored result.");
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
      if (signed.kind !== "derived") throw new Error("Expected an anchored result.");
      expect(signed.expectedStart.toString()).toBe("2020-03-14");
    });

    it("inverts unique month and year dates, retaining ambiguous month-end preimages", () => {
      expect(evaluateInverseCalendarDurationConstraint(constraint, duration)).toEqual({
        kind: "unresolved",
        reason: "missing-end",
      });
      const month = evaluateInverseCalendarDurationConstraint(constraint, {
        ...duration,
        expression: { components: [{ unit: "months", value: 1 }] },
      }, end);
      expect(month.kind).toBe("derived");
      if (month.kind !== "derived") throw new Error("Expected a unique inverse month date.");
      expect(month.expectedStart.toString()).toBe("2020-02-09");

      const ambiguous = evaluateInverseCalendarDurationConstraint(constraint, {
        ...duration,
        expression: { components: [{ unit: "months", value: 1 }] },
      }, Temporal.PlainDate.from("2021-02-28"));
      expect(ambiguous.kind).toBe("unresolved");
      if (ambiguous.kind !== "unresolved") throw new Error("Expected an ambiguous inverse date.");
      expect(ambiguous.reason).toBe("ambiguous-start");
      expect(ambiguous.possibleStarts?.lower?.value.toString()).toBe("2021-01-28");
      expect(ambiguous.possibleStarts?.upper?.value.toString()).toBe("2021-01-31");
      expect(evaluateInverseCalendarDurationConstraint(
        constraint,
        {
          ...duration,
          expression: { components: [{ unit: "months", value: 1 }] },
        },
        Temporal.PlainDate.from("2021-02-28"),
        Temporal.PlainDate.from("2021-01-30"),
      ).kind).toBe("consistent");

      const year = evaluateInverseCalendarDurationConstraint(constraint, {
        ...duration,
        expression: { components: [{ unit: "years", value: 1 }] },
      }, Temporal.PlainDate.from("2020-03-09"));
      expect(year.kind).toBe("derived");
      if (year.kind !== "derived") throw new Error("Expected a unique inverse year date.");
      expect(year.expectedStart.toString()).toBe("2019-03-09");

      const mixed = evaluateInverseCalendarDurationConstraint(constraint, {
        ...duration,
        expression: { components: [{ unit: "weeks", value: 1 }, { unit: "days", value: -2 }] },
      }, Temporal.PlainDate.from("2020-02-29"));
      expect(mixed.kind).toBe("derived");
      if (mixed.kind !== "derived") throw new Error("Expected an exact mixed-component inverse.");
      expect(mixed.expectedStart.toString()).toBe("2020-02-24");
    });

    it("translates a finite exclusive end range backwards and preserves provenance", () => {
      const endRange = {
        lower: { value: Temporal.PlainDate.from("2020-03-09"), inclusive: false },
        upper: { value: Temporal.PlainDate.from("2020-03-12"), inclusive: false },
      } as const;
      const result: InverseCalendarDurationRangeConstraintEvaluation =
        evaluateInverseCalendarDurationRangeConstraint(
          constraint,
          duration,
          endRange,
        );

      expect(result.kind).toBe("derived");
      if (result.kind === "unresolved" || result.kind === "contradiction") {
        throw new Error("Expected an inverse date range.");
      }
      expect(result.expectedStart.lower?.value.toString()).toBe("2020-02-29");
      expect(result.expectedStart.lower?.inclusive).toBe(false);
      expect(result.expectedStart.upper?.value.toString()).toBe("2020-03-03");
      expect(result.expectedStart.upper?.inclusive).toBe(false);
      expect(result.provenance.inputs).toEqual([
        constraint.end,
        constraint.duration,
        { kind: "constraint", id: constraint.id },
      ]);
      expect(result.provenance.method).toBe("inverse-day-week-duration-range-constraint");
      expect(evaluateInverseCalendarDurationRangeConstraint(
        constraint,
        duration,
        endRange,
        Temporal.PlainDate.from("2020-03-01"),
      ).kind).toBe("consistent");
      expect(evaluateInverseCalendarDurationRangeConstraint(
        constraint,
        duration,
        endRange,
        Temporal.PlainDate.from("2020-03-03"),
      ).kind).toBe("contradiction");
    });

    it("clips day inversions at Temporal limits and reports empty overflow", () => {
      const oneDayDuration = {
        ...duration,
        expression: { components: [{ unit: "days", value: 1 }] } as const,
      };
      const earliest = Temporal.PlainDate.from("-271821-04-19");
      const clipped = evaluateInverseCalendarDurationRangeConstraint(
        constraint,
        oneDayDuration,
        {
          lower: { value: earliest, inclusive: false },
          upper: {
            value: earliest.add({ days: 2 }),
            inclusive: true,
          },
        },
      );
      expect(clipped.kind).toBe("derived");
      if (clipped.kind === "unresolved" || clipped.kind === "contradiction") {
        throw new Error("Expected a clipped inverse date range.");
      }
      expect(clipped.expectedStart.lower?.value.toString()).toBe(earliest.toString());
      expect(clipped.expectedStart.lower?.inclusive).toBe(true);
      expect(clipped.expectedStart.upper?.value.toString()).toBe("-271821-04-20");

      expect(evaluateInverseCalendarDurationRangeConstraint(
        constraint,
        oneDayDuration,
        {
          lower: { value: earliest, inclusive: true },
          upper: { value: earliest, inclusive: true },
        },
      ).kind).toBe("contradiction");

      const latest = Temporal.PlainDate.from("+275760-09-13");
      expect(evaluateInverseCalendarDurationRangeConstraint(
        constraint,
        {
          ...oneDayDuration,
          expression: { components: [{ unit: "days", value: -1 }] } as const,
        },
        {
          lower: { value: latest, inclusive: true },
          upper: { value: latest, inclusive: true },
        },
      ).kind).toBe("contradiction");
    });

    it("rejects ranges with no whole date before and after clipping", () => {
      expect(evaluateInverseCalendarDurationRangeConstraint(
        constraint,
        duration,
        {
          lower: { value: end, inclusive: false },
          upper: { value: end.add({ days: 1 }), inclusive: false },
        },
      ).kind).toBe("contradiction");

      const earliest = Temporal.PlainDate.from("-271821-04-19");
      expect(evaluateInverseCalendarDurationRangeConstraint(
        constraint,
        {
          ...duration,
          expression: { components: [{ unit: "days", value: 1 }] } as const,
        },
        {
          lower: { value: earliest, inclusive: true },
          upper: { value: earliest.add({ days: 1 }), inclusive: false },
        },
      ).kind).toBe("contradiction");
    });

    it("clips each reversed step in order for mixed-sign day/week components", () => {
      const latest = Temporal.PlainDate.from("+275760-09-13");
      const mixedDuration = {
        ...duration,
        expression: {
          components: [
            { unit: "days", value: 2 },
            { unit: "weeks", value: -1 },
          ],
        },
      } as const;
      const result = evaluateInverseCalendarDurationRangeConstraint(
        constraint,
        mixedDuration,
        {
          lower: { value: latest.subtract({ days: 12 }), inclusive: true },
          upper: { value: latest, inclusive: true },
        },
      );

      expect(result.kind).toBe("derived");
      if (result.kind === "unresolved" || result.kind === "contradiction") {
        throw new Error("Expected a clipped mixed-sign inverse range.");
      }
      expect(result.expectedStart.lower?.value.toString())
        .toBe(latest.subtract({ days: 7 }).toString());
      expect(result.expectedStart.upper?.value.toString())
        .toBe(latest.subtract({ days: 2 }).toString());
    });

    it("matches forward evaluation across calendar units, date limits and exclusive endpoints", () => {
      const bases = [
        Temporal.PlainDate.from("-271821-04-19"),
        Temporal.PlainDate.from("2020-01-01"),
        Temporal.PlainDate.from("+275760-09-01"),
      ];
      const expressions: CalendarDurationExpression[] = [
        { components: [{ unit: "days", value: 2 }] },
        { components: [{ unit: "weeks", value: -1 }] },
        { components: [{ unit: "days", value: 2 }, { unit: "weeks", value: -1 }] },
        { components: [{ unit: "months", value: 1 }] },
        { components: [{ unit: "months", value: -1 }] },
        { components: [{ unit: "years", value: 1 }] },
        { components: [{ unit: "years", value: -1 }] },
        { components: [
          { unit: "years", value: 1 },
          { unit: "months", value: 3 },
          { unit: "days", value: 11 },
        ] },
      ];
      for (const base of bases) {
        for (const expression of expressions) {
          for (const inclusive of [false, true]) {
            const lower = base.add({ days: 1 });
            const upper = base.add({ days: 10 });
            const inverse = evaluateInverseCalendarDurationRangeConstraint(
              constraint, { ...duration, expression },
              { lower: { value: lower, inclusive }, upper: { value: upper, inclusive } },
            );
            expect(inverse.kind).not.toBe("unresolved");
            for (let offset = 0; offset <= 12; offset += 1) {
              const start = base.add({ days: offset });
              let expected = false;
              try {
                const forward = evaluateCalendarDurationExpressions([expression], start);
                if (forward.kind !== "resolved") throw new Error("Missing anchor.");
                const afterLower = Temporal.PlainDate.compare(forward.end, lower);
                const beforeUpper = Temporal.PlainDate.compare(forward.end, upper);
                expected = (inclusive ? afterLower >= 0 : afterLower > 0) &&
                  (inclusive ? beforeUpper <= 0 : beforeUpper < 0);
              } catch (error) {
                if (!(error instanceof RangeError)) throw error;
              }
              const range = inverse.kind === "derived" ? inverse.expectedStart : undefined;
              const actual = range !== undefined && range.lower !== undefined && range.upper !== undefined &&
                (Temporal.PlainDate.compare(start, range.lower.value) > 0 ||
                  (range.lower.inclusive && start.equals(range.lower.value))) &&
                (Temporal.PlainDate.compare(start, range.upper.value) < 0 ||
                  (range.upper.inclusive && start.equals(range.upper.value)));
              expect(actual).toBe(expected);
            }
          }
        }
      }
    });

    it("cross-checks generated exact inverses around month ends and date limits", () => {
      const bases = [
        "-271821-04-19", "2019-01-28", "2020-02-26", "2021-03-28",
        "+275760-09-08",
      ].map((value) => Temporal.PlainDate.from(value));
      const expressions: CalendarDurationExpression[] = [
        { components: [{ unit: "days", value: 2 }, { unit: "weeks", value: -1 }] },
        { components: [{ unit: "weeks", value: 1 }, { unit: "days", value: -2 }] },
        { components: [{ unit: "months", value: 1 }] },
        { components: [{ unit: "months", value: -1 }] },
        { components: [{ unit: "years", value: 1 }, { unit: "months", value: -1 }] },
        { components: [{ unit: "months", value: 1 }, { unit: "days", value: -2 }] },
      ];
      for (const base of bases) {
        for (const expression of expressions) {
          for (let offset = 0; offset < 4; offset++) {
            const start = base.add({ days: offset });
            let end: Temporal.PlainDate;
            try {
              const forward = evaluateCalendarDurationExpressions([expression], start);
              if (forward.kind !== "resolved") throw new Error("Missing anchor.");
              end = forward.end;
            } catch (error) {
              if (!(error instanceof RangeError)) throw error;
              continue;
            }
            const inverse = evaluateInverseCalendarDurationRangeConstraint(constraint, { ...duration, expression }, {
              lower: { value: end, inclusive: true }, upper: { value: end, inclusive: true },
            });
            expect(inverse.kind).toBe("derived");
            if (inverse.kind !== "derived") throw new Error("Expected an inverse range.");
            const lower = inverse.expectedStart.lower;
            const upper = inverse.expectedStart.upper;
            if (!lower || !upper) throw new Error("Expected finite inverse bounds.");
            for (let delta = -4; delta <= 4; delta++) {
              let candidate: Temporal.PlainDate;
              try {
                candidate = start.add({ days: delta });
              } catch (error) {
                if (!(error instanceof RangeError)) throw error;
                continue;
              }
              let matches = false;
              try {
                const forward = evaluateCalendarDurationExpressions([expression], candidate);
                matches = forward.kind === "resolved" && forward.end.equals(end);
              } catch (error) {
                if (!(error instanceof RangeError)) throw error;
              }
              const inRange = (Temporal.PlainDate.compare(candidate, lower.value) > 0 ||
                (lower.inclusive && candidate.equals(lower.value))) &&
                (Temporal.PlainDate.compare(candidate, upper.value) < 0 ||
                (upper.inclusive && candidate.equals(upper.value)));
              expect(inRange, `${start.toString()} ${JSON.stringify(expression)} candidate ${candidate.toString()}`).toBe(matches);
            }
          }
        }
      }
    });

    it("requires finite end ranges and inverts month/year ranges", () => {
      expect(evaluateInverseCalendarDurationRangeConstraint(
        constraint,
        duration,
        { lower: { value: end, inclusive: true } },
      )).toEqual({
        kind: "unresolved",
        reason: "non-finite-end-range",
      });
      const yearly = evaluateInverseCalendarDurationRangeConstraint(
        constraint,
        ({
          ...duration,
          expression: { components: [{ unit: "years", value: 1 }] },
        } as const),
        {
          lower: { value: end, inclusive: true },
          upper: { value: end, inclusive: true },
        },
      );
      expect(yearly.kind).toBe("derived");
      if (yearly.kind !== "derived") throw new Error("Expected an inverse year range.");
      expect(yearly.expectedStart.lower?.value.toString()).toBe("2019-03-09");
      expect(yearly.expectedStart.upper?.value.toString()).toBe("2019-03-09");
      expect(() => evaluateInverseCalendarDurationRangeConstraint(
        constraint,
        {
          ...duration,
          expression: { components: [{ unit: "days", value: 1.5 }] } as const,
        },
        {
          lower: { value: end, inclusive: true },
          upper: { value: end.add({ days: 2 }), inclusive: true },
        },
      )).toThrow(RangeError);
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
