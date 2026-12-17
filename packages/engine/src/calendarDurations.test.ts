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
  evaluateInverseCalendarDurationRangeConstraint,
  type InverseCalendarDurationRangeConstraintEvaluation,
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
