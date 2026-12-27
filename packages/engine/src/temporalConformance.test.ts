import { Temporal } from "@js-temporal/polyfill";
import {
  parseEntityId,
  type BoundedCalendarDuration,
  type CalendarDurationConstraint,
  type CalendarDurationExpression,
  type DefinedCalendarDuration,
} from "@temporize/core";
import { describe, expect, it } from "vitest";
import {
  evaluateBoundedCalendarDurationConstraint,
  evaluateCalendarDurationConstraint,
  evaluateCalendarDurationExpressions,
  evaluateInverseBoundedCalendarDurationConstraint,
  evaluateInverseCalendarDurationConstraint,
  evaluateInverseCalendarDurationRangeConstraint,
} from "./calendarDurations.js";

type Component = CalendarDurationExpression["components"][number];
type DateRange = {
  readonly lower?: { readonly value: Temporal.PlainDate; readonly inclusive: boolean };
  readonly upper?: { readonly value: Temporal.PlainDate; readonly inclusive: boolean };
};

const authored = { kind: "authored" } as const;
const constraint: CalendarDurationConstraint = {
  id: parseEntityId("conformance-edge"),
  start: { kind: "moment", id: parseEntityId("conformance-start") },
  end: { kind: "moment", id: parseEntityId("conformance-end") },
  duration: { kind: "duration", id: parseEntityId("conformance-duration") },
  provenance: authored,
};

function date(value: string) {
  return Temporal.PlainDate.from(value);
}

function duration(components: readonly Component[]): DefinedCalendarDuration {
  return {
    id: constraint.duration.id,
    kind: "duration",
    name: "Conformance duration",
    provenance: authored,
    expression: { components },
  };
}

function oracleComponent(
  value: Temporal.PlainDate,
  component: Component,
): Temporal.PlainDate {
  return value.add(
    { [component.unit]: component.value },
    { overflow: "constrain" },
  );
}

function oracleShift(
  start: Temporal.PlainDate,
  components: readonly Component[],
): Temporal.PlainDate {
  return components.reduce(oracleComponent, start);
}

function contains(range: DateRange, candidate: Temporal.PlainDate): boolean {
  const aboveLower = range.lower === undefined ||
    Temporal.PlainDate.compare(candidate, range.lower.value) > 0 ||
    (range.lower.inclusive && candidate.equals(range.lower.value));
  const belowUpper = range.upper === undefined ||
    Temporal.PlainDate.compare(candidate, range.upper.value) < 0 ||
    (range.upper.inclusive && candidate.equals(range.upper.value));
  return aboveLower && belowUpper;
}

function oracleBoundedContains(
  start: Temporal.PlainDate,
  end: Temporal.PlainDate,
  bounded: BoundedCalendarDuration,
): boolean {
  const lower = bounded.bounds.minimum;
  const upper = bounded.bounds.maximum;
  const afterLower = lower === undefined ||
    Temporal.PlainDate.compare(
      end,
      oracleShift(start, lower.expression.components),
    ) > 0 ||
    (lower.inclusive &&
      end.equals(oracleShift(start, lower.expression.components)));
  const beforeUpper = upper === undefined ||
    Temporal.PlainDate.compare(
      end,
      oracleShift(start, upper.expression.components),
    ) < 0 ||
    (upper.inclusive &&
      end.equals(oracleShift(start, upper.expression.components)));
  return afterLower && beforeUpper;
}

describe("Temporal calendar-duration semantic conformance", () => {
  it("evaluates ordered calendar components exactly as sequential Temporal arithmetic", () => {
    const componentOrders = [
      [
        { unit: "months", value: 1 },
        { unit: "days", value: -2 },
        { unit: "weeks", value: 1 },
      ],
      [
        { unit: "years", value: 1 },
        { unit: "months", value: -1 },
        { unit: "days", value: 3 },
      ],
      [
        { unit: "days", value: 3 },
        { unit: "months", value: -1 },
        { unit: "years", value: 1 },
      ],
      [
        { unit: "weeks", value: -1 },
        { unit: "months", value: 2 },
        { unit: "days", value: -3 },
      ],
    ] as const satisfies readonly (readonly Component[])[];
    const starts = [
      date("2019-01-28"),
      date("2020-01-31"),
      date("2020-02-29"),
      date("2021-03-31"),
      date("2024-12-31"),
    ];

    for (const start of starts) {
      for (const components of componentOrders) {
        const expectedEnd = oracleShift(start, components);
        const expression = { components } as const;
        const evaluation = evaluateCalendarDurationExpressions(
          [expression],
          start,
        );
        expect(evaluation.kind).toBe("resolved");
        if (evaluation.kind !== "resolved") throw new Error("Expected resolution.");
        expect(evaluation.end.equals(expectedEnd)).toBe(true);

        const constraintResult = evaluateCalendarDurationConstraint(
          constraint,
          duration(components),
          start,
          expectedEnd,
        );
        expect(constraintResult.kind).toBe("consistent");
      }
    }
  });

  it("distinguishes order-sensitive sequential expressions", () => {
    const start = date("2020-01-31");
    const orders = [
      [
        { unit: "months", value: 1 },
        { unit: "months", value: -1 },
      ],
      [
        { unit: "months", value: -1 },
        { unit: "months", value: 1 },
      ],
    ] as const satisfies readonly (readonly Component[])[];

    const actual = orders.map((components) => {
      const result = evaluateCalendarDurationExpressions(
        [{ components }],
        start,
      );
      if (result.kind !== "resolved") throw new Error("Expected resolution.");
      return result.end.toString();
    });
    const expected = orders.map((components) =>
      oracleShift(start, components).toString());

    expect(actual).toEqual(expected);
    expect(actual).toEqual(["2020-01-29", "2020-01-31"]);
  });

  it("finds every finite exact preimage, including leap-day clamping and non-injectivity", () => {
    const cases = [
      {
        components: [{ unit: "months", value: 1 }],
        end: date("2020-02-29"),
        candidates: ["2020-01-26", "2020-01-27", "2020-01-28", "2020-01-29",
          "2020-01-30", "2020-01-31", "2020-02-01"],
      },
      {
        components: [{ unit: "months", value: 1 }],
        end: date("2021-02-28"),
        candidates: ["2021-01-25", "2021-01-26", "2021-01-27", "2021-01-28",
          "2021-01-29", "2021-01-30", "2021-01-31", "2021-02-01"],
      },
      {
        components: [{ unit: "years", value: -1 }],
        end: date("2019-02-28"),
        candidates: ["2020-02-26", "2020-02-27", "2020-02-28", "2020-02-29",
          "2020-03-01", "2020-03-02"],
      },
    ] as const;

    for (const test of cases) {
      const calendarDuration = duration(test.components);
      const inverse = evaluateInverseCalendarDurationRangeConstraint(
        constraint,
        calendarDuration,
        {
          lower: { value: test.end, inclusive: true },
          upper: { value: test.end, inclusive: true },
        },
      );
      expect(inverse.kind).toBe("derived");
      if (inverse.kind !== "derived") throw new Error("Expected an inverse range.");

      for (const value of test.candidates) {
        const candidate = date(value);
        const isPreimage = oracleShift(candidate, test.components).equals(test.end);
        expect(
          contains(inverse.expectedStart, candidate),
          `${value} through ${JSON.stringify(test.components)} to ${test.end.toString()}`,
        ).toBe(isPreimage);
      }
    }
  });

  it("rejects unreachable exact dates without inventing starts", () => {
    const cases = [
      {
        expression: [{ unit: "years", value: 1 }] as const,
        end: date("2020-02-29"),
      },
      {
        expression: [{ unit: "days", value: 1 }] as const,
        end: date("-271821-04-19"),
      },
    ];

    for (const test of cases) {
      const inverse = evaluateInverseCalendarDurationRangeConstraint(
        constraint,
        duration(test.expression),
        {
          lower: { value: test.end, inclusive: true },
          upper: { value: test.end, inclusive: true },
        },
      );
      expect(inverse.kind).toBe("contradiction");
    }
  });

  it("reports ambiguity semantically but accepts an asserted valid preimage", () => {
    const calendarDuration = duration([{ unit: "months", value: 1 }]);
    const end = date("2020-02-29");
    const preimages = [date("2020-01-29"), date("2020-01-30"), date("2020-01-31")];

    const ambiguous = evaluateInverseCalendarDurationConstraint(
      constraint,
      calendarDuration,
      end,
    );
    expect(ambiguous.kind).toBe("unresolved");
    if (ambiguous.kind !== "unresolved") throw new Error("Expected ambiguity.");
    expect(ambiguous.reason).toBe("ambiguous-start");
    for (const start of preimages) {
      expect(ambiguous.possibleStarts).toBeDefined();
      expect(contains(ambiguous.possibleStarts!, start)).toBe(true);
      expect(evaluateInverseCalendarDurationConstraint(
        constraint,
        calendarDuration,
        end,
        start,
      ).kind).toBe("consistent");
    }
  });

  it("conforms to forward membership for finite exclusive and inclusive end ranges", () => {
    const expressions = [
      [{ unit: "days", value: 2 }, { unit: "weeks", value: -1 }],
      [{ unit: "months", value: 1 }, { unit: "days", value: -1 }],
      [{ unit: "years", value: 1 }, { unit: "months", value: -1 }],
    ] as const satisfies readonly (readonly Component[])[];
    const candidates = Array.from({ length: 17 }, (_, offset) =>
      date("2020-01-20").add({ days: offset }));

    for (const components of expressions) {
      const anchor = date("2020-01-25");
      const lower = oracleShift(anchor, components).subtract({ days: 2 });
      const upper = lower.add({ days: 4 });
      for (const lowerInclusive of [false, true]) {
        for (const upperInclusive of [false, true]) {
          const endRange = {
            lower: { value: lower, inclusive: lowerInclusive },
            upper: { value: upper, inclusive: upperInclusive },
          };
          const inverse = evaluateInverseCalendarDurationRangeConstraint(
            constraint,
            duration(components),
            endRange,
          );

          for (const candidate of candidates) {
            const expected = contains(endRange, oracleShift(candidate, components));
            const included = inverse.kind === "contradiction"
              ? false
              : inverse.kind === "unresolved"
                ? false
                : contains(inverse.expectedStart, candidate);
            expect(included, `${candidate.toString()} ${JSON.stringify(components)}`).toBe(expected);
          }
        }
      }
    }
  });

  it("makes bounded forward and inverse checks agree for all endpoint exclusivity combinations", () => {
    const minimumExpression = {
      components: [
        { unit: "weeks", value: -1 },
        { unit: "days", value: 2 },
      ] as const,
    };
    const maximumExpression = {
      components: [{ unit: "days", value: 3 }] as const,
    };
    const targetEnd = date("2020-03-01");
    const candidates = Array.from({ length: 13 }, (_, offset) =>
      targetEnd.add({ days: offset - 6 }));

    for (const minimumInclusive of [false, true]) {
      for (const maximumInclusive of [false, true]) {
        const bounded: BoundedCalendarDuration = {
          id: constraint.duration.id,
          kind: "duration",
          name: "Bounded conformance duration",
          provenance: authored,
          bounds: {
            minimum: { expression: minimumExpression, inclusive: minimumInclusive },
            maximum: { expression: maximumExpression, inclusive: maximumInclusive },
          },
        };
        const inverse = evaluateInverseBoundedCalendarDurationConstraint(
          constraint,
          bounded,
          targetEnd,
        );
        expect(inverse.kind).toBe("derived");
        if (inverse.kind !== "derived") throw new Error("Expected bounded inverse.");

        for (const candidate of candidates) {
          const expected = oracleBoundedContains(candidate, targetEnd, bounded);
          const forward = evaluateBoundedCalendarDurationConstraint(
            constraint,
            bounded,
            candidate,
            targetEnd,
          );
          expect(forward.kind === "consistent").toBe(expected);
          expect(contains(inverse.expectedStart, candidate)).toBe(expected);
        }
      }
    }
  });

  it("preserves day/week semantics under a simultaneous date translation", () => {
    const components = [
      { unit: "weeks", value: -2 },
      { unit: "days", value: 5 },
      { unit: "days", value: -1 },
    ] as const;
    const baseStart = date("2019-11-10");
    const translation = { days: 811 };
    const baseEnd = oracleShift(baseStart, components);
    const translatedStart = baseStart.add(translation);
    const translatedEnd = baseEnd.add(translation);

    const first = evaluateCalendarDurationConstraint(
      constraint,
      duration(components),
      baseStart,
      baseEnd,
    );
    const translated = evaluateCalendarDurationConstraint(
      constraint,
      duration(components),
      translatedStart,
      translatedEnd,
    );
    expect(first.kind).toBe("consistent");
    expect(translated.kind).toBe("consistent");

    const inverse = evaluateInverseCalendarDurationRangeConstraint(
      constraint,
      duration(components),
      {
        lower: { value: translatedEnd, inclusive: true },
        upper: { value: translatedEnd, inclusive: true },
      },
    );
    expect(inverse.kind).toBe("derived");
    if (inverse.kind !== "derived") throw new Error("Expected exact inverse.");
    expect(contains(inverse.expectedStart, translatedStart)).toBe(true);
  });
});
