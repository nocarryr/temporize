import { Temporal } from "@js-temporal/polyfill";
import { parseEntityId, type EntityReference } from "@temporize/core";
import { describe, expect, it } from "vitest";
import { evaluateCalendarDurationExpressions } from "./calendarDurations.js";
import {
  deriveCalendarDuration,
  deriveIndependentCalendarDurationRange,
} from "./derivedDurations.js";
import type { LiteralRange } from "./ranges.js";

describe("derived calendar durations", () => {
  const start = Object.freeze({
    kind: "moment",
    id: parseEntityId("start"),
  } as const satisfies EntityReference<"moment">);
  const end = Object.freeze({
    kind: "moment",
    id: parseEntityId("end"),
  } as const satisfies EntityReference<"moment">);
  const date = (value: string) => Temporal.PlainDate.from(value);

  it("derives elapsed days over a leap-day and month boundary with provenance", () => {
    const anchor = date("2020-01-31");
    const finish = date("2020-03-01");
    const result = deriveCalendarDuration(start, end, anchor, finish);

    expect(result.kind).toBe("resolved");
    if (result.kind !== "resolved") throw new Error("Expected a duration.");
    expect(result.startMoment).toBe(start);
    expect(result.endMoment).toBe(end);
    expect(result.anchor).toBe(anchor);
    expect(result.end).toBe(finish);
    expect(result.elapsedDays).toBe(30);
    expect(result.expression).toEqual({ components: [{ unit: "days", value: 30 }] });
    expect(result.provenance).toEqual({
      kind: "derived",
      inputs: [start, end],
      method: "elapsed-calendar-days",
    });
    const evaluation = evaluateCalendarDurationExpressions([result.expression], anchor);
    expect(evaluation.kind).toBe("resolved");
    if (evaluation.kind !== "resolved") throw new Error("Expected an evaluation.");
    expect(evaluation.end.equals(finish)).toBe(true);
    expect(start).toEqual({ kind: "moment", id: parseEntityId("start") });
    expect(end).toEqual({ kind: "moment", id: parseEntityId("end") });
    expect(anchor.toString()).toBe("2020-01-31");
    expect(finish.toString()).toBe("2020-03-01");
  });

  describe("deriveIndependentCalendarDurationRange", () => {
    const start = Object.freeze({
      kind: "moment",
      id: parseEntityId("start"),
    } as const satisfies EntityReference<"moment">);
    const end = Object.freeze({
      kind: "moment",
      id: parseEntityId("end"),
    } as const satisfies EntityReference<"moment">);
    const date = (value: string) => Temporal.PlainDate.from(value);
    const range = (
      lower: string,
      upper: string,
      lowerInclusive = true,
      upperInclusive = true,
    ): LiteralRange<Temporal.PlainDate> => Object.freeze({
      lower: Object.freeze({ value: date(lower), inclusive: lowerInclusive }),
      upper: Object.freeze({ value: date(upper), inclusive: upperInclusive }),
    });

    it("uses independent extremes across leap day and preserves inputs and provenance", () => {
      const starts = range("2020-02-27", "2020-02-29", false);
      const ends = range("2020-03-01", "2020-03-04", true, false);
      const result = deriveIndependentCalendarDurationRange(start, end, starts, ends);

      expect(result).toEqual({
        kind: "resolved",
        startMoment: start,
        endMoment: end,
        startRange: starts,
        endRange: ends,
        range: {
          lower: { value: 1, inclusive: true },
          upper: { value: 4, inclusive: true },
        },
        provenance: {
          kind: "derived",
          inputs: [start, end],
          method: "independent-elapsed-calendar-day-range",
        },
      });
      expect(result.startMoment).toBe(start);
      expect(result.endMoment).toBe(end);
      expect(result.startRange).toBe(starts);
      expect(result.endRange).toBe(ends);
      expect(starts.lower?.value.toString()).toBe("2020-02-27");
      expect(ends.upper?.value.toString()).toBe("2020-03-04");
    });

    it.each([
      [true, true, 2, 6],
      [false, true, 2, 5],
      [true, false, 3, 6],
      [false, false, 3, 5],
    ])("normalizes lower inclusive=%s and upper inclusive=%s", (lower, upper, min, max) => {
      const starts = range("2020-03-01", "2020-03-03", lower, upper);
      const ends = range("2020-03-05", "2020-03-07");
      expect(deriveIndependentCalendarDurationRange(start, end, starts, ends)).toMatchObject({
        kind: "resolved",
        range: { lower: { value: min, inclusive: true }, upper: { value: max, inclusive: true } },
      });
    });

    it("derives negative and overlapping signed bounds, including singleton ranges", () => {
      expect(deriveIndependentCalendarDurationRange(
        start, end, range("2020-03-05", "2020-03-07"), range("2020-03-01", "2020-03-02"),
      )).toMatchObject({ kind: "resolved", range: { lower: { value: -6 }, upper: { value: -3 } } });
      expect(deriveIndependentCalendarDurationRange(
        start, end, range("2020-02-29", "2020-02-29"), range("2020-02-28", "2020-03-01"),
      )).toMatchObject({ kind: "resolved", range: { lower: { value: -1 }, upper: { value: 1 } } });
    });

    it("uses ISO days for dates with different calendar representations", () => {
      expect(deriveIndependentCalendarDurationRange(
        start, end, range("2020-02-28[u-ca=hebrew]", "2020-02-29[u-ca=hebrew]"),
        range("2020-03-01", "2020-03-01"),
      )).toMatchObject({ kind: "resolved", range: { lower: { value: 1 }, upper: { value: 2 } } });
    });

    it("handles inclusive and exclusive Temporal limits without overflow", () => {
      const earliest = "-271821-04-19";
      const latest = "+275760-09-13";
      expect(deriveIndependentCalendarDurationRange(
        start, end, range(earliest, earliest), range(latest, latest),
      )).toMatchObject({
        kind: "resolved",
        range: { lower: { value: 200000001 }, upper: { value: 200000001 } },
      });
      expect(deriveIndependentCalendarDurationRange(
        start, end, range(latest, latest), range(earliest, earliest),
      )).toMatchObject({
        kind: "resolved",
        range: { lower: { value: -200000001 }, upper: { value: -200000001 } },
      });
      expect(deriveIndependentCalendarDurationRange(
        start, end, range(earliest, "-271821-04-20", false),
        range("+275760-09-12", latest, true, false),
      )).toMatchObject({
        kind: "resolved",
        range: { lower: { value: 199999999 }, upper: { value: 199999999 } },
      });
      expect(deriveIndependentCalendarDurationRange(
        start, end, range(latest, latest, false), range(earliest, earliest, true, false),
      )).toMatchObject({
        kind: "unresolved", reason: "empty-or-nonrepresentable-range", affected: ["start", "end"],
      });
    });

    it("reports missing and unbounded ranges without inferring dates", () => {
      const bounded = range("2020-01-01", "2020-01-02");
      expect(deriveIndependentCalendarDurationRange(start, end)).toMatchObject({
        kind: "unresolved", reason: "missing-range", affected: ["start", "end"],
        startRange: undefined, endRange: undefined,
      });
      expect(deriveIndependentCalendarDurationRange(start, end, bounded)).toMatchObject({
        kind: "unresolved", reason: "missing-range", affected: ["end"],
      });
      expect(deriveIndependentCalendarDurationRange(start, end, {}, {
        lower: { value: date("2020-01-01"), inclusive: true },
      })).toMatchObject({ kind: "unresolved", reason: "unbounded-range", affected: ["start", "end"] });
    });

    it.each([
      ["2020-01-02", "2020-01-01", true, true],
      ["2020-01-01", "2020-01-01", true, false],
      ["2020-01-01", "2020-01-02", false, false],
    ])("reports an empty discrete range (%s, %s)", (lower, upper, li, ui) => {
      expect(deriveIndependentCalendarDurationRange(
        start, end, range(lower, upper, li, ui), range("2020-01-01", "2020-01-01"),
      )).toMatchObject({
        kind: "unresolved", reason: "empty-or-nonrepresentable-range", affected: ["start"],
      });
    });

    it("rejects a same-Moment pair rather than treating correlated dates as independent", () => {
      const dates = range("2020-01-01", "2020-01-05");
      expect(deriveIndependentCalendarDurationRange(start, start, dates, dates)).toMatchObject({
        kind: "unresolved", reason: "same-moment", affected: ["start", "end"],
        startRange: dates, endRange: dates,
        provenance: { kind: "derived", inputs: [start, start] },
      });
    });
  });
  it.each([
    ["2020-03-01", "2020-01-31", -30],
    ["2020-02-29", "2020-02-29", 0],
  ])("derives signed days from %s to %s", (from, to, days) => {
    const result = deriveCalendarDuration(start, end, date(from), date(to));
    expect(result.kind).toBe("resolved");
    if (result.kind !== "resolved") throw new Error("Expected a duration.");
    expect(result.elapsedDays).toBe(days);
    expect(result.expression.components).toEqual([{ unit: "days", value: days }]);
  });

  it.each([
    [undefined, "2020-03-01", ["start"]],
    ["2020-01-31", undefined, ["end"]],
    [undefined, undefined, ["start", "end"]],
  ])("reports missing endpoints without inferring them", (from, to, missing) => {
    const anchor = from === undefined ? undefined : date(from);
    const finish = to === undefined ? undefined : date(to);
    expect(deriveCalendarDuration(start, end, anchor, finish)).toEqual({
      kind: "unresolved",
      reason: "missing-endpoint",
      missing,
      startMoment: start,
      endMoment: end,
      anchor,
      end: finish,
    });
  });

  it("requires both dates even for the same Moment and rejects inconsistent ones", () => {
    const anchor = date("2020-01-31");
    expect(deriveCalendarDuration(start, start, anchor).kind).toBe("unresolved");
    expect(deriveCalendarDuration(start, start, anchor, anchor)).toMatchObject({
      kind: "resolved",
      elapsedDays: 0,
    });
    expect(() =>
      deriveCalendarDuration(start, start, anchor, date("2020-02-01")),
    ).toThrow("The same Moment cannot have two different exact dates.");
  });

  it("surfaces Temporal errors for incompatible calendars", () => {
    expect(() =>
      deriveCalendarDuration(
        start,
        end,
        date("2020-01-31"),
        date("2020-03-01[u-ca=hebrew]"),
      ),
    ).toThrow(RangeError);
  });
});
