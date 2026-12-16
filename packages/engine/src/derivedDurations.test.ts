import { Temporal } from "@js-temporal/polyfill";
import { parseEntityId, type EntityReference } from "@temporize/core";
import { describe, expect, it } from "vitest";
import { evaluateCalendarDurationExpressions } from "./calendarDurations.js";
import { deriveCalendarDuration } from "./derivedDurations.js";

describe("deriveCalendarDuration", () => {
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
