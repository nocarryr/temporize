import { Temporal } from "@js-temporal/polyfill";
import {
  parseEntityId,
  type BoundedCalendarDuration,
  type CalendarDurationConstraint,
  type DefinedCalendarDuration,
  type MomentEntity,
  type TemporalSpecification,
  type UnresolvedCalendarDuration,
} from "@temporize/core";
import { describe, expect, it } from "vitest";
import {
  resolveCalendarDurations,
  resolveCalendarDurationsWithOrderAnchors,
  resolveMomentDuration,
} from "./calendarResolution.js";
import type { CalendarDurationResolutionConstraint } from "./calendarDurations.js";

const id = parseEntityId;
const date = (value: string) => Temporal.PlainDate.from(value);
const authored = { kind: "authored" } as const;
const ref = (value: string) => ({ kind: "moment" as const, id: id(value) });
const exact = (value: string): TemporalSpecification<Temporal.PlainDate, "moment"> => ({
  kind: "exact", id: id(`exact-${value}`), value: date(value), provenance: authored,
});
const moment = (
  name: string,
  specifications: readonly TemporalSpecification<Temporal.PlainDate, "moment">[] = [],
): MomentEntity<Temporal.PlainDate> => ({
  id: id(name), kind: "moment", name, specifications,
});
const duration = (name: string, value: number, unit: "days" | "months" = "days"): DefinedCalendarDuration => ({
  id: id(name), kind: "duration", name,
  expression: { components: [{ unit, value }] }, provenance: authored,
});
const boundedDuration = (
  name: string,
  minimum: number,
  maximum: number,
): BoundedCalendarDuration => ({
  id: id(name), kind: "duration", name,
  bounds: {
    minimum: { expression: { components: [{ unit: "days", value: minimum }] }, inclusive: true },
    maximum: { expression: { components: [{ unit: "days", value: maximum }] }, inclusive: true },
  },
  provenance: authored,
});
const edge = (name: string, start: string, end: string, durationId: string): CalendarDurationConstraint => ({
  id: id(name), start: ref(start), end: ref(end),
  duration: { kind: "duration", id: id(durationId) }, provenance: authored,
});
const byId = <T extends { readonly id: ReturnType<typeof id> }>(items: readonly T[]) =>
  new Map(items.map((item) => [item.id, item]));
const resolve = (
  moments: readonly MomentEntity<Temporal.PlainDate>[],
  durations: readonly (DefinedCalendarDuration | BoundedCalendarDuration | UnresolvedCalendarDuration)[],
  constraints: readonly CalendarDurationResolutionConstraint[],
) => resolveCalendarDurations(byId(moments), byId(durations), constraints);
const resultFor = (result: ReturnType<typeof resolve>, name: string) =>
  result.moments.find((entry) => entry.moment.id === id(name))!;

describe("resolveCalendarDurations", () => {
  const unknown: UnresolvedCalendarDuration = {
    id: id("unknown"), kind: "duration", name: "Unknown",
    unresolved: true, provenance: authored,
  };

  it("resolves a Moment-attached exact duration from its date while retaining unresolved anchors", () => {
    const direct = {
      ...moment("event", [exact("2020-01-01")]),
      duration: { kind: "exact" as const, expression: { components: [{ unit: "days" as const, value: 3 }] }, provenance: authored },
    };
    const result = resolve([direct], [], []);
    expect(result.status).toBe("consistent");
    const resolvedDirect = resultFor(result, "event").duration;
    expect(resolvedDirect?.kind).toBe("exact");
    if (resolvedDirect?.kind !== "exact") throw new Error("Expected an exact duration range.");
    expect(resolvedDirect.range.lower?.value.toString()).toBe("2020-01-04");
    expect(resolvedDirect.range.upper?.value.toString()).toBe("2020-01-04");

    const noAnchor = { ...moment("floating"), duration: direct.duration };
    const unresolved = resolve([noAnchor], [], []);
    expect(unresolved.status).toBe("unresolved");
    expect(resultFor(unresolved, "floating").duration).toMatchObject({ kind: "unresolved", reason: "missing-anchor" });
  });

  it("requires a generated edge matching an offset bound's assertion, reference, and direction", () => {
    const anchor = moment("unprovided-offset-anchor", [{ ...exact("2020-01-01"), id: id("anchor-exact") }]);
    const otherAnchor = moment("other-offset-anchor", [{ ...exact("2020-01-01"), id: id("other-anchor-exact") }]);
    const subject = moment("unprovided-offset-subject", [{
      kind: "bounded", id: id("unprovided-offset-bound"), provenance: authored,
      range: { minimum: { kind: "reference", reference: ref("unprovided-offset-anchor"), inclusive: true,
        offset: { kind: "exact", expression: { components: [{ unit: "days", value: 3 }] }, provenance: authored } } },
    }]);
    const generatedEdge = (
      overrides: Partial<CalendarDurationResolutionConstraint> = {},
    ): CalendarDurationResolutionConstraint => ({
      id: id("unprovided-offset-bound"),
      start: ref("unprovided-offset-anchor"),
      end: ref("unprovided-offset-subject"),
      duration: { kind: "duration", id: id("unprovided-offset-duration") },
      durationSpecification: {
        kind: "bounded",
        bounds: {
          minimum: {
            expression: { components: [{ unit: "days", value: 3 }] },
            inclusive: true,
          },
        },
        provenance: authored,
      },
      provenance: authored,
      ...overrides,
    });
    const mismatches: readonly (readonly CalendarDurationResolutionConstraint[])[] = [
      [],
      [generatedEdge({ id: id("other-offset-bound") })],
      [generatedEdge({ start: ref("other-offset-anchor") })],
      [generatedEdge({
        durationSpecification: {
          kind: "bounded",
          bounds: {
            maximum: {
              expression: { components: [{ unit: "days", value: 3 }] },
              inclusive: true,
            },
          },
          provenance: authored,
        },
      })],
    ];
    for (const constraints of mismatches) {
      const result = resolve([anchor, otherAnchor, subject], [], constraints);
      expect(result.status).toBe("unresolved");
      expect(result.unresolved).toContainEqual({ reason: "relative-bound", momentId: subject.id });
      expect(resultFor(result, "unprovided-offset-subject").bounded).toBeUndefined();
    }

    const matched = resolve([anchor, otherAnchor, subject], [], [generatedEdge()]);
    expect(matched.unresolved).not.toContainEqual({ reason: "relative-bound", momentId: subject.id });
    expect(resultFor(matched, "unprovided-offset-subject").bounded?.range.lower?.value.toString())
      .toBe("2020-01-04");
  });

  it("projects exact calendar durations from bounded Moment positions with Temporal month semantics", () => {
    const position: TemporalSpecification<Temporal.PlainDate, "moment"> = {
      kind: "bounded", id: id("position-range"), provenance: authored,
      range: {
        minimum: { kind: "value", value: date("2020-01-30"), inclusive: true },
        maximum: { kind: "value", value: date("2020-01-31"), inclusive: true },
      },
    };
    const uncertain = {
      ...moment("uncertain", [position]),
      duration: { kind: "exact" as const, expression: { components: [{ unit: "months" as const, value: 1 }] }, provenance: authored },
    };
    const projected = resultFor(resolve([uncertain], [], []), "uncertain").duration;
    expect(projected?.kind).toBe("exact");
    if (projected?.kind !== "exact") throw new Error("Expected an exact duration range.");
    expect(projected.range.lower?.value.toString()).toBe("2020-02-29");
    expect(projected.range.upper?.value.toString()).toBe("2020-02-29");
  });

  it("qualifies the attainable precision of public inline Moment spans", () => {
    const position = (
      name: string,
      minimum: string,
      maximum?: string,
    ): Extract<
      TemporalSpecification<Temporal.PlainDate, "moment">,
      { readonly kind: "bounded" }
    > => ({
      kind: "bounded",
      id: id(name),
      provenance: authored,
      range: {
        minimum: { kind: "value", value: date(minimum), inclusive: true },
        ...(maximum === undefined ? {} : {
          maximum: { kind: "value", value: date(maximum), inclusive: true },
        }),
      },
    });

    const leapHole = {
      ...moment("leap-hole", [position("leap-hole-start", "2019-02-28", "2019-03-01")]),
      duration: {
        kind: "exact" as const,
        expression: { components: [{ unit: "years" as const, value: 1 }] },
        provenance: authored,
      },
    };
    const leapResult = resultFor(resolve([leapHole], [], []), "leap-hole").duration;
    expect(leapResult?.kind).toBe("exact");
    if (leapResult?.kind !== "exact") throw new Error("Expected an exact duration kind.");
    expect(leapResult.range.lower?.value.toString()).toBe("2020-02-28");
    expect(leapResult.range.upper?.value.toString()).toBe("2020-03-01");
    expect(leapResult.precision).toBe("known-inexact");

    const continuousDays = {
      ...moment("continuous-days", [position("continuous-start", "2020-01-01", "2020-01-03")]),
      duration: {
        kind: "exact" as const,
        expression: { components: [{ unit: "days" as const, value: 2 }] },
        provenance: authored,
      },
    };
    const dayResult = resultFor(resolve([continuousDays], [], []), "continuous-days").duration;
    expect(dayResult?.kind).toBe("exact");
    if (dayResult?.kind !== "exact") throw new Error("Expected an exact duration kind.");
    expect(dayResult.precision).toBe("exact");

    const unchecked = {
      ...moment("unchecked", [position("unchecked-start", "2020-01-01")]),
      duration: {
        kind: "exact" as const,
        expression: { components: [{ unit: "years" as const, value: 1 }] },
        provenance: authored,
      },
    };
    const uncheckedResult = resultFor(resolve([unchecked], [], []), "unchecked").duration;
    expect(uncheckedResult?.kind).toBe("exact");
    if (uncheckedResult?.kind !== "exact") throw new Error("Expected an exact duration kind.");
    expect(uncheckedResult.precision).toBe("unknown");

    const unboundedDays = {
      ...moment("unbounded-days", [position("unbounded-start", "2020-01-01")]),
      duration: {
        kind: "exact" as const,
        expression: { components: [{ unit: "days" as const, value: 1 }] },
        provenance: authored,
      },
    };
    const unboundedDayResult = resultFor(resolve([unboundedDays], [], []), "unbounded-days").duration;
    expect(unboundedDayResult?.kind).toBe("exact");
    if (unboundedDayResult?.kind !== "exact") throw new Error("Expected an exact duration kind.");
    expect(unboundedDayResult.precision).toBe("unknown");

    const boundedDays = {
      ...moment("bounded-days", [position("bounded-start", "2020-01-01", "2020-01-03")]),
      duration: {
        kind: "bounded" as const,
        bounds: {
          minimum: {
            expression: { components: [{ unit: "days" as const, value: 1 }] },
            inclusive: false,
          },
          maximum: {
            expression: { components: [{ unit: "weeks" as const, value: 1 }] },
            inclusive: true,
          },
        },
        provenance: authored,
      },
    };
    const boundedDayResult = resultFor(resolve([boundedDays], [], []), "bounded-days").duration;
    expect(boundedDayResult?.kind).toBe("bounded");
    if (boundedDayResult?.kind !== "bounded") throw new Error("Expected a bounded duration kind.");
    expect(boundedDayResult.range.lower?.value.toString()).toBe("2020-01-02");
    expect(boundedDayResult.range.lower?.inclusive).toBe(false);
    expect(boundedDayResult.precision).toBe("exact");

    const narrowed = {
      ...moment("narrowed", [position("narrowed-start", "2020-01-01", "2020-01-03")]),
      duration: {
        kind: "exact" as const,
        expression: { components: [{ unit: "days" as const, value: 2 }] },
        provenance: authored,
      },
    };
    const narrowedResult = resultFor(resolve(
      [moment("anchor", [exact("2020-01-01")]), narrowed],
      [duration("one-day", 1)],
      [edge("anchors-narrowed", "anchor", "narrowed", "one-day")],
    ), "narrowed").duration;
    expect(narrowedResult?.kind).toBe("exact");
    if (narrowedResult?.kind !== "exact") throw new Error("Expected an exact duration kind.");
    expect(narrowedResult.precision).toBe("unknown");

    const callerSuppliedRange = resolveMomentDuration(
      leapHole.duration,
      {
        lower: { value: date("2019-02-28"), inclusive: true },
        upper: { value: date("2019-03-01"), inclusive: true },
      },
      id("caller-supplied"),
    );
    expect(callerSuppliedRange.kind).toBe("exact");
    if (callerSuppliedRange.kind !== "exact") throw new Error("Expected an exact duration kind.");
    expect(callerSuppliedRange.precision).toBe("unknown");
  });

  it("does not claim bounded span precision when an ordered bound overflows at a start", () => {
    const position: TemporalSpecification<Temporal.PlainDate, "moment"> = {
      kind: "bounded", id: id("boundary-position"), provenance: authored,
      range: {
        minimum: { kind: "value", value: date("+275760-09-12"), inclusive: true },
        maximum: { kind: "value", value: date("+275760-09-13"), inclusive: true },
      },
    };
    const bounded = (overflowing: boolean) => ({
      ...moment("boundary", [position]),
      duration: {
        kind: "bounded" as const,
        bounds: {
          minimum: {
            expression: { components: overflowing
              ? [{ unit: "days" as const, value: 1 }, { unit: "days" as const, value: -1 }]
              : [{ unit: "days" as const, value: 0 }] },
            inclusive: true,
          },
          maximum: {
            expression: { components: [{ unit: "days" as const, value: 0 }] },
            inclusive: true,
          },
        },
        provenance: authored,
      },
    });

    expect(resultFor(resolve([bounded(false)], [], []), "boundary").duration)
      .toMatchObject({ kind: "bounded", precision: "exact" });
    expect(resultFor(resolve([bounded(true)], [], []), "boundary").duration)
      .toMatchObject({ kind: "bounded", precision: "unknown" });
  });

  it("normalizes exclusive start endpoints before projecting a duration", () => {
    const position: TemporalSpecification<Temporal.PlainDate, "moment"> = {
      kind: "bounded", id: id("exclusive-position"), provenance: authored,
      range: {
        minimum: { kind: "value", value: date("2020-01-29"), inclusive: false },
        maximum: { kind: "value", value: date("2020-01-31"), inclusive: true },
      },
    };
    const exactMonth = {
      ...moment("exclusive-month", [position]),
      duration: { kind: "exact" as const, expression: { components: [{ unit: "months" as const, value: 1 }] }, provenance: authored },
    };
    const exactResult = resultFor(resolve([exactMonth], [], []), "exclusive-month").duration;
    expect(exactResult?.kind).toBe("exact");
    if (exactResult?.kind !== "exact") throw new Error("Expected a singleton end range.");
    expect(exactResult.range.lower?.value.toString()).toBe("2020-02-29");
    expect(exactResult.range.upper?.value.toString()).toBe("2020-02-29");

    const strictStart: TemporalSpecification<Temporal.PlainDate, "moment"> = {
      kind: "bounded", id: id("strict-start"), provenance: authored,
      range: {
        minimum: { kind: "value", value: date("2020-01-01"), inclusive: false },
        maximum: { kind: "value", value: date("2020-01-03"), inclusive: true },
      },
    };
    const strictDuration = {
      ...moment("strict-duration", [strictStart]),
      duration: {
        kind: "bounded" as const,
        bounds: { minimum: { expression: { components: [{ unit: "days" as const, value: 2 }] }, inclusive: false } },
        provenance: authored,
      },
    };
    const strictResult = resultFor(resolve([strictDuration], [], []), "strict-duration").duration;
    expect(strictResult?.kind).toBe("bounded");
    if (strictResult?.kind !== "bounded") throw new Error("Expected a lower-bounded end range.");
    expect(strictResult.range.lower?.value.toString()).toBe("2020-01-04");
    expect(strictResult.range.lower?.inclusive).toBe(false);
  });

  it("keeps bounded Moment durations distinct and reports contradictory bounds", () => {
    const direct = {
      ...moment("event", [exact("2020-01-01")]),
      duration: {
        kind: "bounded" as const,
        bounds: {
          minimum: { expression: { components: [{ unit: "days" as const, value: 1 }] }, inclusive: true },
          maximum: { expression: { components: [{ unit: "days" as const, value: 6 }] }, inclusive: true },
        },
        provenance: authored,
      },
    };
    const result = resolve([direct], [], []);
    const projected = resultFor(result, "event").duration;
    expect(projected?.kind).toBe("bounded");
    if (projected?.kind !== "bounded") throw new Error("Expected a bounded duration range.");
    expect(projected.range.lower?.value.toString()).toBe("2020-01-02");
    expect(projected.range.upper?.value.toString()).toBe("2020-01-07");

    const conflict = {
      ...direct,
      duration: { ...direct.duration, bounds: {
        minimum: { expression: { components: [{ unit: "days" as const, value: 6 }] }, inclusive: true },
        maximum: { expression: { components: [{ unit: "days" as const, value: 1 }] }, inclusive: true },
      } },
    };
    expect(resolve([conflict], [], []).status).toBe("contradiction");

    const emptyDiscreteBounds = {
      ...direct,
      duration: {
        ...direct.duration,
        bounds: {
          minimum: {
            expression: { components: [{ unit: "days" as const, value: 1 }] },
            inclusive: false,
          },
          maximum: {
            expression: { components: [{ unit: "days" as const, value: 2 }] },
            inclusive: false,
          },
        },
      },
    };
    expect(resultFor(resolve([emptyDiscreteBounds], [], []), "event").duration?.kind)
      .toBe("contradiction");
    const uncertainEmptyBounds: typeof emptyDiscreteBounds = {
      ...emptyDiscreteBounds,
      specifications: [{
        kind: "bounded",
        id: id("uncertain-empty-bounds-start"),
        provenance: authored,
        range: {
          minimum: { kind: "value", value: date("2020-01-01"), inclusive: true },
          maximum: { kind: "value", value: date("2020-01-10"), inclusive: true },
        },
      }],
    };
    expect(resultFor(resolve([uncertainEmptyBounds], [], []), "event").duration?.kind)
      .toBe("contradiction");

    const uncertainStart: TemporalSpecification<Temporal.PlainDate, "moment"> = {
      kind: "bounded", id: id("uncertain-conflicting-duration"), provenance: authored,
      range: {
        minimum: { kind: "value", value: date("2020-01-01"), inclusive: true },
        maximum: { kind: "value", value: date("2020-01-10"), inclusive: true },
      },
    };
    const uncertainConflict = {
      ...direct,
      specifications: [uncertainStart],
      duration: conflict.duration,
    };
    expect(resolve([uncertainConflict], [], []).status).toBe("contradiction");
  });

  it("validates calendar-dependent Moment duration bounds from a common uncertain start", () => {
    const position: TemporalSpecification<Temporal.PlainDate, "moment"> = {
      kind: "bounded", id: id("calendar-duration-start"), provenance: authored,
      range: {
        minimum: { kind: "value", value: date("2020-01-01"), inclusive: true },
        maximum: { kind: "value", value: date("2020-01-10"), inclusive: true },
      },
    };
    const impossible = {
      ...moment("impossible-calendar-duration", [position]),
      duration: {
        kind: "bounded" as const,
        bounds: {
          minimum: { expression: { components: [{ unit: "months" as const, value: 1 }] }, inclusive: true },
          maximum: { expression: { components: [{ unit: "days" as const, value: 27 }] }, inclusive: true },
        },
        provenance: authored,
      },
    };
    const contradiction = resolve([impossible], [], []);
    expect(contradiction.status).toBe("contradiction");
    expect(resultFor(contradiction, "impossible-calendar-duration").duration?.kind)
      .toBe("contradiction");
    expect(contradiction.contradictions).toContainEqual({
      reason: "incompatible-specifications",
      momentId: id("impossible-calendar-duration"),
      message: "Moment duration produces an empty end range.",
    });

    const feasiblePosition: TemporalSpecification<Temporal.PlainDate, "moment"> = {
      kind: "bounded", id: id("calendar-duration-feasible-start"), provenance: authored,
      range: {
        minimum: { kind: "value", value: date("2021-01-01"), inclusive: true },
        maximum: { kind: "value", value: date("2021-03-31"), inclusive: true },
      },
    };
    const feasible = {
      ...moment("feasible-calendar-duration", [feasiblePosition]),
      duration: {
        kind: "bounded" as const,
        bounds: {
          minimum: { expression: { components: [{ unit: "months" as const, value: 1 }] }, inclusive: true },
          maximum: { expression: { components: [{ unit: "days" as const, value: 29 }] }, inclusive: true },
        },
        provenance: authored,
      },
    };
    const projected = resultFor(resolve([feasible], [], []), "feasible-calendar-duration").duration;
    expect(projected?.kind).toBe("bounded");
    if (projected?.kind !== "bounded") throw new Error("Expected a feasible bounded duration range.");
    expect(projected.range.lower?.value.toString()).toBe("2021-02-01");
    expect(projected.range.upper?.value.toString()).toBe("2021-04-29");
  });

  it("preserves partially known and unresolved Moment duration bounds", () => {
    const partial = {
      ...moment("partial", [exact("2020-01-01")]),
      duration: {
        kind: "bounded" as const,
        bounds: { minimum: { expression: { components: [{ unit: "days" as const, value: 4 }] }, inclusive: false } },
        provenance: authored,
      },
    };
    const projectedPartial = resultFor(resolve([partial], [], []), "partial").duration;
    expect(projectedPartial?.kind).toBe("bounded");
    if (projectedPartial?.kind !== "bounded") throw new Error("Expected a partially bounded duration.");
    expect(projectedPartial.range.lower?.value.toString()).toBe("2020-01-05");
    expect(projectedPartial.range.lower?.inclusive).toBe(false);

    const unsupported = {
      ...moment("unsupported", [exact("2020-01-01")]),
      duration: {
        kind: "bounded" as const,
        bounds: {
          minimum: { expression: { components: [{ unit: "days" as const, value: 1 }] }, inclusive: true },
          maximum: { expression: { components: [{ unit: "days" as const, value: 1.5 }] }, inclusive: true },
        },
        provenance: authored,
      },
    };
    const unsupportedResult = resolve([unsupported], [], []);
    expect(unsupportedResult.status).toBe("unresolved");
    expect(resultFor(unsupportedResult, "unsupported").duration)
      .toMatchObject({ kind: "unresolved", reason: "unsupported-evaluation" });

    const unknownDuration = {
      ...moment("known-position", [exact("2020-01-01")]),
      duration: { kind: "unresolved" as const, provenance: authored },
    };
    expect(resultFor(resolve([unknownDuration], [], []), "known-position").duration)
      .toMatchObject({ kind: "unresolved", reason: "unknown-duration" });
  });

  it("propagates a bounded day/week inverse through an exact predecessor", () => {
    const start = moment("a");
    const middle = moment("b");
    const end = moment("c", [exact("2020-03-10")]);
    const bounded = boundedDuration("window", 3, 5);
    const result = resolve([start, middle, end], [duration("one", 1), bounded],
      [edge("ab", "a", "b", "one"), edge("bc", "b", "c", "window")]);
    expect(result.status).toBe("unresolved");
    expect(resultFor(result, "b").bounded?.range.lower?.value.toString()).toBe("2020-03-05");
    expect(resultFor(result, "b").bounded?.range.upper?.value.toString()).toBe("2020-03-07");
    expect(resultFor(result, "a").bounded?.range.lower?.value.toString()).toBe("2020-03-04");
    expect(resultFor(result, "a").bounded?.range.upper?.value.toString()).toBe("2020-03-06");
    expect(resultFor(result, "b").bounded?.provenance[0]?.method)
      .toBe("inverse-bounded-day-week-duration-constraint");
    expect(resultFor(result, "c").moment).toBe(end);
    expect(bounded).toEqual(boundedDuration("window", 3, 5));
  });

  it("derives singleton bounded inverses and preserves unsupported portions", () => {
    const singleton = boundedDuration("window", 3, 3);
    const result = resolve([moment("a"), moment("b", [exact("2020-03-10")]), moment("c")],
      [singleton, unknown], [edge("ab", "a", "b", "window"), edge("ca", "c", "a", "unknown")]);
    expect(result.status).toBe("unresolved");
    expect(resultFor(result, "a").derived?.value.toString()).toBe("2020-03-07");
    expect(resultFor(result, "c").derived).toBeUndefined();
    expect(result.unresolved).toContainEqual({ reason: "unresolved-duration", constraintId: id("ca") });
  });

  it("intersects bounded inverse candidates with authored ranges and competing relationships", () => {
    const lower = {
      kind: "bounded" as const, id: id("lower"), provenance: authored,
      range: { minimum: { kind: "value" as const, value: date("2020-03-06"), inclusive: true } },
    };
    const result = resolve(
      [moment("a", [lower]), moment("b", [exact("2020-03-10")]), moment("c", [exact("2020-03-09")])],
      [boundedDuration("window", 3, 5), duration("two", 2)],
      [edge("ab", "a", "b", "window"), edge("ac", "a", "c", "two")],
    );
    expect(resultFor(result, "a").derived?.value.toString()).toBe("2020-03-07");
    expect(resultFor(result, "a").moment.specifications).toEqual([lower]);
    const conflict = resolve(
      [moment("a", [lower]), moment("b", [exact("2020-03-10")])],
      [boundedDuration("window", 6, 8)], [edge("ab", "a", "b", "window")],
    );
    expect(conflict.status).toBe("contradiction");
    expect(resultFor(conflict, "a").derived).toBeUndefined();
  });

  it("does not derive dates in either direction from an unresolved duration", () => {
    const ab = edge("ab", "a", "b", "unknown");
    const start = moment("a", [exact("2020-01-01")]);
    const end = moment("b", [exact("2020-01-02")]);
    for (const pair of [[start, moment("b")], [moment("a"), end], [start, end], [moment("a"), moment("b")]]) {
      const result = resolve(pair, [unknown], [ab]);
      expect(result.status).toBe("unresolved");
      expect(result.unresolved).toContainEqual({ reason: "unresolved-duration", constraintId: ab.id });
      expect(result.moments.every((entry) => entry.derived === undefined && entry.bounded === undefined)).toBe(true);
      expect(resultFor(result, "a").moment).toBe(pair[0]);
      expect(resultFor(result, "b").moment).toBe(pair[1]);
    }
    expect(unknown).toEqual({
      id: id("unknown"), kind: "duration", name: "Unknown",
      unresolved: true, provenance: authored,
    });
  });

  it("does not use a partial network result as an anchor", () => {
    const result = resolve(
      [moment("a", [exact("2020-01-01")]), moment("b"), moment("c")],
      [unknown, duration("one", 1)],
      [edge("unknown-edge", "a", "b", "unknown"), edge("known-edge", "a", "b", "one"),
        edge("downstream", "b", "c", "one")],
    );
    expect(result.status).toBe("unresolved");
    expect(result.unresolved).toEqual(expect.arrayContaining([
      { reason: "unresolved-duration", constraintId: id("unknown-edge") },
      { reason: "blocked-dependency", constraintId: id("downstream") },
    ]));
    expect(resultFor(result, "b").derived).toBeUndefined();
    expect(resultFor(result, "b").bounded).toBeUndefined();
    expect(resultFor(result, "c").derived).toBeUndefined();
  });

  it("blocks dependent derivations while checking independent incoming contradictions", () => {
    const result = resolve(
      [moment("a", [exact("2020-01-01")]), moment("b", [exact("2020-01-03")]),
        moment("c"), moment("d")],
      [unknown, duration("one", 1)],
      [edge("unknown-edge", "a", "c", "unknown"), edge("ac", "a", "c", "one"),
        edge("bc", "b", "c", "one"), edge("cd", "c", "d", "one")],
    );
    expect(result.status).toBe("contradiction");
    expect(result.unresolved).toContainEqual({ reason: "unresolved-duration", constraintId: id("unknown-edge") });
    expect(result.contradictions).toContainEqual({ reason: "conflicting-candidates", momentId: id("c") });
    expect(resultFor(result, "c").derived).toBeUndefined();
    expect(resultFor(result, "d").derived).toBeUndefined();
  });

  it("retains unresolved duration, missing references and cycle diagnostics together", () => {
    const result = resolve(
      [moment("a", [exact("2020-01-01")]), moment("b", [exact("2020-01-04")])],
      [unknown, duration("one", 1)],
      [edge("ab", "a", "b", "unknown"), edge("ba", "b", "a", "one"),
        edge("missing", "absent", "a", "unknown")],
    );
    expect(result.status).toBe("contradiction");
    expect(result.cycles.kind).toBe("cyclic");
    expect(result.unresolved).toEqual(expect.arrayContaining([
      { reason: "unresolved-duration", constraintId: id("ab") },
      { reason: "unresolved-duration", constraintId: id("missing") },
      { reason: "missing-moment", momentId: id("absent"), constraintId: id("missing") },
      { reason: "blocked-dependency", momentId: id("a") },
    ]));
    expect(result.contradictions).toContainEqual({
      reason: "asserted-date-mismatch", momentId: id("a"), constraintId: id("ba"),
    });
    const cycle = resolve(
      [moment("a"), moment("b")], [unknown, duration("one", 1)],
      [edge("ab", "a", "b", "unknown"), edge("ba", "b", "a", "one")],
    );
    expect(cycle.status).toBe("unresolved");
    expect(cycle.cycles.kind).toBe("cyclic");
    expect(cycle.unresolved).toContainEqual({ reason: "unresolved-duration", constraintId: id("ab") });
    expect(cycle.moments.every((entry) => entry.derived === undefined)).toBe(true);
  });

  it("resolves unordered forward chains without rewriting authored specifications", () => {
    const a = moment("a", [exact("2020-01-31")]);
    const b = moment("b");
    const c = moment("c");
    const month = duration("month", 1, "months");
    const day = duration("day", 1);
    const bc = edge("bc", "b", "c", "day");
    const ab = edge("ab", "a", "b", "month");
    const result = resolve([c, a, b], [day, month], [bc, ab]);
    expect(result.status).toBe("consistent");
    expect(result.moments.map((entry) => entry.moment.id)).toEqual([id("a"), id("b"), id("c")]);
    expect(resultFor(result, "b").derived?.value.toString()).toBe("2020-02-29");
    expect(resultFor(result, "c").derived?.value.toString()).toBe("2020-03-01");
    expect(resultFor(result, "b").moment).toBe(b);
    expect(resultFor(result, "b").derived?.provenance[0]?.inputs).toEqual([
      ab.start, ab.duration, { kind: "constraint", id: ab.id },
    ]);
    expect(resolve([b, c, a], [month, day], [ab, bc])).toEqual(result);
  });

  it("intersects typed order anchors with authored and inverse constraints", () => {
    const root = moment("a");
    const target = moment("b");
    const one = duration("one", 1);
    const ab = edge("ab", "a", "b", "one");
    const anchor = {
      value: date("2020-01-01"),
      provenance: {
        kind: "derived" as const, method: "independent-order-projection",
        inputs: [{ kind: "constraint", id: id("order") }],
      },
    };
    const seeds = new Map([[root.id, anchor]]);
    const result = resolveCalendarDurationsWithOrderAnchors(byId([root, target]), byId([one]), [ab], seeds);
    expect(result.status).toBe("consistent");
    expect(resultFor(result, "a").moment).toBe(root);
    expect(resultFor(result, "a").derived?.provenance).toEqual([anchor.provenance]);
    expect(resultFor(result, "b").derived?.value.toString()).toBe("2020-01-02");
    const incompatibleEnd = moment("b", [exact("2020-01-05")]);
    const conflict = resolveCalendarDurationsWithOrderAnchors(byId([root, incompatibleEnd]), byId([one]), [ab], seeds);
    expect(conflict.status).toBe("contradiction");
    expect(resultFor(conflict, "a").derived).toBeUndefined();
    expect(() => resolveCalendarDurationsWithOrderAnchors(
      byId([root, target, moment("c")]), byId([one]),
      [edge("ca", "c", "a", "one"), ab], seeds,
    )).toThrow("Invalid order-derived calendar anchor");
    expect(() => resolveCalendarDurationsWithOrderAnchors(
      byId([target]), byId([one]), [], seeds,
    )).toThrow("Invalid order-derived calendar anchor");
  });

  it("requires complete, satisfied relative-bound evidence for an order anchor", () => {
    const relative: TemporalSpecification<Temporal.PlainDate, "moment"> = {
      kind: "bounded", id: id("window"), provenance: authored,
      range: {
        minimum: { kind: "reference", reference: ref("lower"), inclusive: false },
        maximum: { kind: "reference", reference: ref("upper"), inclusive: true },
      },
    };
    const root = moment("a", [relative]);
    const lower = moment("lower", [exact("2020-01-01")]);
    const upper = moment("upper", [exact("2020-01-02")]);
    const target = moment("b");
    const one = duration("one", 1);
    const ab = edge("ab", "a", "b", "one");
    const anchor = {
      value: date("2020-01-02"),
      provenance: { kind: "derived" as const, inputs: [{ kind: "assertion", id: relative.id }] },
    };
    const run = (references?: ReadonlyMap<ReturnType<typeof id>, Temporal.PlainDate>) =>
      resolveCalendarDurationsWithOrderAnchors(
        byId([root, lower, upper, target]), byId([one]), [ab],
        new Map([[root.id, {
          ...anchor, ...(references === undefined ? {} : { verifiedRelativeValues: references }),
        }]]),
      );
    expect(() => run()).toThrow("Invalid order-derived calendar anchor");
    expect(() => run(new Map([[lower.id, date("2020-01-01")]])))
      .toThrow("Invalid order-derived calendar anchor");
    expect(() => run(new Map([[lower.id, date("2020-01-02")], [upper.id, date("2020-01-02")]])))
      .toThrow("Invalid order-derived calendar anchor");
    expect(() => run(new Map([[lower.id, date("2020-01-01")], [upper.id, date("2020-01-01")]])))
      .toThrow("Invalid order-derived calendar anchor");
    expect(() => resolveCalendarDurationsWithOrderAnchors(
      byId([root, lower, target]), byId([one]), [ab],
      new Map([[root.id, {
        ...anchor,
        verifiedRelativeValues: new Map([[lower.id, date("2020-01-01")], [upper.id, date("2020-01-02")]]),
      }]]),
    )).toThrow("Invalid order-derived calendar anchor");
    const valid = run(new Map([[lower.id, date("2020-01-01")], [upper.id, date("2020-01-02")]]));
    expect(resultFor(valid, "a").moment).toBe(root);
    expect(resultFor(valid, "a").derived?.value.toString()).toBe("2020-01-02");
    expect(resultFor(valid, "b").derived?.value.toString()).toBe("2020-01-03");
    expect(valid.unresolved).toContainEqual({ reason: "relative-bound", momentId: root.id });
    const conflictingRoot = moment("a", [relative, exact("2020-01-03")]);
    expect(() => resolveCalendarDurationsWithOrderAnchors(
      byId([conflictingRoot, lower, upper, target]), byId([one]), [ab],
      new Map([[root.id, {
        ...anchor,
        verifiedRelativeValues: new Map([[lower.id, date("2020-01-01")], [upper.id, date("2020-01-02")]]),
      }]]),
    )).toThrow("Invalid order-derived calendar anchor");
  });

  it("does not propagate conflicting incoming candidates or asserted mismatches", () => {
    const a = moment("a", [exact("2020-01-01")]);
    const b = moment("b", [exact("2020-01-03")]);
    const c = moment("c");
    const d = moment("d");
    const one = duration("one", 1);
    const edges = [edge("ac", "a", "c", "one"), edge("bc", "b", "c", "one"), edge("cd", "c", "d", "one")];
    const result = resolve([a, b, c, d], [one], edges);
    expect(result.status).toBe("contradiction");
    expect(result.contradictions).toContainEqual({ reason: "conflicting-candidates", momentId: id("c") });
    expect(resultFor(result, "c").derived).toBeUndefined();
    expect(resultFor(result, "d").derived).toBeUndefined();
    const asserted = resolve([a, moment("c", [exact("2020-01-04")]), d], [one], [edges[0]!, edges[2]!]);
    expect(asserted.contradictions).toContainEqual({ reason: "asserted-date-mismatch", momentId: id("c"), constraintId: id("ac") });
    expect(resultFor(asserted, "d").derived).toBeUndefined();
  });

  it("keeps all provenance when incoming candidates agree", () => {
    const result = resolve(
      [moment("a", [exact("2020-01-01")]), moment("b", [exact("2020-01-01")]), moment("c")],
      [duration("one", 1)],
      [edge("bc", "b", "c", "one"), edge("ac", "a", "c", "one")],
    );
    expect(result.status).toBe("consistent");
    const derived = resultFor(result, "c").derived;
    expect(derived?.value.toString()).toBe("2020-01-02");
    expect(derived?.provenance.map((entry) => entry.inputs[2]?.id)).toEqual([id("ac"), id("bc")]);
  });

  it("requires every incoming relationship and reports missing references", () => {
    const a = moment("a", [exact("2020-01-01")]);
    const b = moment("b");
    const one = duration("one", 1);
    const result = resolve([a, b], [one], [
      edge("ab", "a", "b", "one"),
      edge("missing-start", "absent", "b", "one"),
      edge("missing-duration", "a", "b", "absent-duration"),
      edge("missing-end", "a", "absent-end", "one"),
    ]);
    expect(result.status).toBe("unresolved");
    expect(resultFor(result, "b").derived).toBeUndefined();
    expect(result.unresolved).toEqual(expect.arrayContaining([
      { reason: "missing-moment", momentId: id("absent"), constraintId: id("missing-start") },
      { reason: "missing-moment", momentId: id("absent-end"), constraintId: id("missing-end") },
      { reason: "missing-duration", constraintId: id("missing-duration") },
    ]));
    const backwards = resolve([moment("a"), moment("b", [exact("2020-01-02")])], [one], [edge("ab", "a", "b", "one")]);
    expect(resultFor(backwards, "a").derived?.value.toString()).toBe("2020-01-01");
    expect(backwards.status).toBe("consistent");
  });

  it("uses asserted ends to derive root starts and retains ambiguous month starts", () => {
    const ab = edge("ab", "a", "b", "one");
    const result = resolve(
      [moment("a"), moment("b", [exact("2020-01-02")]), moment("c")],
      [duration("one", 1)],
      [ab, edge("ac", "a", "c", "one")],
    );
    expect(result.status).toBe("consistent");
    expect(resultFor(result, "a").derived?.value.toString()).toBe("2020-01-01");
    expect(resultFor(result, "a").derived?.provenance[0]?.inputs).toEqual([
      ab.end, ab.duration, { kind: "constraint", id: ab.id },
    ]);
    expect(resultFor(result, "c").derived?.value.toString()).toBe("2020-01-02");
    const conflict = resolve(
      [moment("a"), moment("b", [exact("2020-01-02")]), moment("c", [exact("2020-01-03")])],
      [duration("one", 1)],
      [ab, edge("ac", "a", "c", "one")],
    );
    expect(conflict.status).toBe("contradiction");
    expect(conflict.contradictions).toContainEqual({
      reason: "conflicting-candidates", momentId: id("a"),
    });
    expect(resultFor(conflict, "a").derived).toBeUndefined();
    const month = resolve(
      [moment("a"), moment("b", [exact("2020-02-29")])],
      [duration("month", 1, "months")],
      [edge("ab", "a", "b", "month")],
    );
    expect(month.status).toBe("unresolved");
    expect(resultFor(month, "a").derived).toBeUndefined();
    expect(resultFor(month, "a").bounded?.range).toEqual({
      lower: { value: date("2020-01-29"), inclusive: true },
      upper: { value: date("2020-01-31"), inclusive: true },
    });
  });

  it("resolves an isolated exact day/week chain backward with directional provenance", () => {
    const a = moment("a");
    const b = moment("b");
    const c = moment("c");
    const d = moment("d", [exact("2020-02-28")]);
    const offset: DefinedCalendarDuration = {
      ...duration("offset", 1),
      expression: { components: [{ unit: "weeks", value: 1 }, { unit: "days", value: -2 }] },
    };
    const ab = edge("ab", "a", "b", "offset");
    const bc = edge("bc", "b", "c", "one");
    const cd = edge("cd", "c", "d", "minus-two");
    const minusTwo = duration("minus-two", -2);
    const result = resolve([c, a, d, b], [duration("one", 1), offset, minusTwo], [bc, cd, ab]);
    expect(result.status).toBe("consistent");
    expect(resultFor(result, "a").derived?.value.toString()).toBe("2020-02-24");
    expect(resultFor(result, "b").derived?.value.toString()).toBe("2020-02-29");
    expect(resultFor(result, "c").derived?.value.toString()).toBe("2020-03-01");
    for (const [name, original, relationship] of [["a", a, ab], ["b", b, bc], ["c", c, cd]] as const) {
      expect(resultFor(result, name).moment).toBe(original);
      expect(resultFor(result, name).derived?.provenance).toEqual([{
        kind: "derived",
        inputs: [relationship.end, relationship.duration, { kind: "constraint", id: relationship.id }],
        method: "inverse-day-week-duration-constraint",
      }]);
    }
    expect(resultFor(result, "d").moment).toBe(d);
    expect(resultFor(result, "d").derived).toBeUndefined();
    expect(resolve([a, b, c, d], [offset, duration("one", 1), minusTwo], [ab, bc, cd])).toEqual(result);
  });

  it("resolves the supplied mixed-unit timeline backward without rewriting assertions", () => {
    const unresolved = (name: string): TemporalSpecification<Temporal.PlainDate, "moment"> => ({
      kind: "unresolved", id: id(`unknown-${name}`), provenance: authored,
    });
    const moments = [
      moment("upload", [exact("2016-02-09")]),
      moment("wake", [unresolved("wake")]),
      moment("hospital", [unresolved("hospital")]),
      moment("release", [unresolved("release")]),
      moment("enter", [unresolved("enter")]),
    ];
    const durations: DefinedCalendarDuration[] = [
      {
        id: id("captivity"), kind: "duration", name: "Captivity",
        expression: { components: [
          { unit: "years", value: 7 }, { unit: "months", value: 3 }, { unit: "days", value: 11 },
        ] },
        provenance: authored,
      },
      duration("hospital-stay", 3),
      { ...duration("story", 7), expression: { components: [{ unit: "weeks", value: 1 }] } },
      duration("walking", 6),
    ];
    const constraints = [
      edge("enter-release", "enter", "release", "captivity"),
      edge("release-hospital", "release", "hospital", "walking"),
      edge("hospital-wake", "hospital", "wake", "hospital-stay"),
      edge("wake-upload", "wake", "upload", "story"),
    ];
    const result = resolve(moments, durations, constraints);
    expect(result.status).toBe("consistent");
    expect(result.moments.map(({ moment: item, derived }) => [
      item.id, derived?.value.toString(),
    ])).toEqual([
      [id("enter"), "2008-10-13"],
      [id("hospital"), "2016-01-30"],
      [id("release"), "2016-01-24"],
      [id("upload"), undefined],
      [id("wake"), "2016-02-02"],
    ]);
    for (const item of result.moments.filter(({ moment: value }) => value.id !== id("upload"))) {
      expect(item.moment.specifications).toEqual(moments.find(({ id: momentId }) =>
        momentId === item.moment.id)?.specifications);
      const sourceConstraint = item.derived?.provenance[0]?.inputs.find(
        (input) => input.kind === "constraint",
      );
      expect(constraints.map(({ id: constraintId }) => constraintId)).toContain(sourceConstraint?.id);
    }
  });

  it("keeps uniquely resolved portions when an exact duration has an ambiguous inverse", () => {
    const month = duration("month", 1, "months");
    const one = duration("one", 1);
    const result = resolve(
      [moment("a"), moment("b"), moment("c", [exact("2021-03-01")])],
      [month, one],
      [edge("ab", "a", "b", "month"), edge("bc", "b", "c", "one")],
    );
    expect(result.status).toBe("unresolved");
    expect(resultFor(result, "b").derived?.value.toString()).toBe("2021-02-28");
    expect(resultFor(result, "a").derived).toBeUndefined();
    expect(resultFor(result, "a").bounded?.range).toEqual({
      lower: { value: date("2021-01-28"), inclusive: true },
      upper: { value: date("2021-01-31"), inclusive: true },
    });
  });

  it("propagates compatible inverse candidates through a join", () => {
    const one = duration("one", 1);
    const result = resolve(
      [
        moment("a"),
        moment("b"),
        moment("c", [exact("2020-01-04")]),
        moment("x"),
      ],
      [one],
      [
        edge("ab", "a", "b", "one"),
        edge("xb", "x", "b", "one"),
        edge("bc", "b", "c", "one"),
      ],
    );
    expect(result.status).toBe("consistent");
    expect(resultFor(result, "a").derived?.value.toString()).toBe("2020-01-02");
    expect(resultFor(result, "x").derived?.value.toString()).toBe("2020-01-02");
    expect(resultFor(result, "b").derived?.value.toString()).toBe("2020-01-03");
  });

  it("resolves backward through explicitly unresolved Moment assertions", () => {
    const unresolved = (name: string): TemporalSpecification<Temporal.PlainDate, "moment"> => ({
      kind: "unresolved", id: id(`unknown-${name}`), provenance: authored,
    });
    const a = moment("a", [unresolved("a")]);
    const b = moment("b", [unresolved("b")]);
    const result = resolve(
      [a, b, moment("c", [exact("2020-01-03")])],
      [duration("one", 1)],
      [edge("ab", "a", "b", "one"), edge("bc", "b", "c", "one")],
    );
    expect(result.status).toBe("consistent");
    expect(resultFor(result, "a").derived?.value.toString()).toBe("2020-01-01");
    expect(resultFor(result, "b").derived?.value.toString()).toBe("2020-01-02");
    expect(resultFor(result, "a").moment.specifications).toEqual(a.specifications);
    expect(resultFor(result, "b").moment.specifications).toEqual(b.specifications);
  });

  it("derives conservative intermediate ranges backward from a finite terminal range", () => {
    const range: TemporalSpecification<Temporal.PlainDate, "moment"> = {
      kind: "bounded", id: id("terminal-range"), provenance: authored,
      range: {
        minimum: { kind: "value", value: date("2020-01-03"), inclusive: true },
        maximum: { kind: "value", value: date("2020-01-05"), inclusive: false },
      },
    };
    const result = resolve(
      [moment("a"), moment("b"), moment("c", [range])],
      [duration("one", 1)],
      [edge("ab", "a", "b", "one"), edge("bc", "b", "c", "one")],
    );
    expect(result.status).toBe("unresolved");
    for (const [name, lower, upper] of [
      ["a", "2020-01-01", "2020-01-03"],
      ["b", "2020-01-02", "2020-01-04"],
    ] as const) {
      const bounded = resultFor(result, name).bounded;
      expect(bounded?.range.lower?.value.toString()).toBe(lower);
      expect(bounded?.range.lower?.inclusive).toBe(true);
      expect(bounded?.range.upper?.value.toString()).toBe(upper);
      expect(bounded?.range.upper?.inclusive).toBe(false);
      expect(bounded?.provenance[0]?.method).toBe("inverse-day-week-duration-range-constraint");
    }
  });

  it("does not partially seed a finite-range chain with no representable inverse", () => {
    const earliest = date("-271821-04-19");
    const range: TemporalSpecification<Temporal.PlainDate, "moment"> = {
      kind: "bounded", id: id("terminal-range"), provenance: authored,
      range: {
        minimum: { kind: "value", value: earliest, inclusive: true },
        maximum: { kind: "value", value: earliest.add({ days: 1 }), inclusive: true },
      },
    };
    const result = resolve(
      [moment("a"), moment("b"), moment("c", [range])],
      [duration("two", 2)],
      [edge("ab", "a", "b", "two"), edge("bc", "b", "c", "two")],
    );
    expect(result.status).toBe("contradiction");
    expect(result.contradictions).toContainEqual({
      reason: "no-inverse-date", momentId: id("b"), constraintId: id("bc"),
    });
    expect(resultFor(result, "a").bounded).toBeUndefined();
    expect(resultFor(result, "b").bounded).toBeUndefined();
  });

  it("intersects authored intermediate bounds during backward chain resolution", () => {
    const literalRange = (name: string, minimum: string, maximum: string):
      TemporalSpecification<Temporal.PlainDate, "moment"> => ({
        kind: "bounded", id: id(name), provenance: authored,
        range: {
          minimum: { kind: "value", value: date(minimum), inclusive: true },
          maximum: { kind: "value", value: date(maximum), inclusive: true },
        },
      });
    const one = duration("one", 1);
    const edges = [edge("ab", "a", "b", "one"), edge("bc", "b", "c", "one")];
    const middle = literalRange("middle", "2020-01-03", "2020-01-05");
    const end = literalRange("end", "2020-01-05", "2020-01-10");
    const result = resolve([moment("a"), moment("b", [middle]), moment("c", [end])], [one], edges);
    expect(result.status).toBe("unresolved");
    expect(resultFor(result, "a").bounded?.range.lower?.value.toString()).toBe("2020-01-03");
    expect(resultFor(result, "a").bounded?.range.upper?.value.toString()).toBe("2020-01-04");
    const impossible = resolve([
      moment("a"), moment("b", [literalRange("middle", "2020-02-01", "2020-02-02")]),
      moment("c", [end]),
    ], [one], edges);
    expect(impossible.status).toBe("contradiction");
    expect(impossible.contradictions).toContainEqual({
      reason: "literal-bound-violation", momentId: id("b"), constraintId: id("bc"),
    });
    expect(resultFor(impossible, "a").bounded).toBeUndefined();
    const impossibleRoot = resolve([
      moment("a", [literalRange("root", "2020-02-01", "2020-02-02")]), moment("b"),
      moment("c", [end]),
    ], [one], edges);
    expect(impossibleRoot.status).toBe("contradiction");
    expect(impossibleRoot.contradictions).toContainEqual({
      reason: "literal-bound-violation", momentId: id("a"), constraintId: id("ab"),
    });
    expect(resultFor(impossibleRoot, "b").bounded?.range).toEqual({
      lower: { value: date("2020-01-04"), inclusive: true },
      upper: { value: date("2020-01-09"), inclusive: true },
    });
  });

  it("matches forward date arithmetic for bounded intermediate inverse chains", () => {
    for (const start of ["2020-02-26", "2021-12-29"]) {
      for (const first of [-3, 0, 4]) {
        for (const second of [-2, 1, 5]) {
          const lower = date(start);
          const upper = lower.add({ days: 7 });
          const middleLower = lower.add({ days: first + 2 });
          const middleUpper = lower.add({ days: first + 5 });
          const bound = (name: string, from: Temporal.PlainDate, to: Temporal.PlainDate):
            TemporalSpecification<Temporal.PlainDate, "moment"> => ({
              kind: "bounded", id: id(name), provenance: authored,
              range: {
                minimum: { kind: "value", value: from, inclusive: true },
                maximum: { kind: "value", value: to, inclusive: true },
              },
            });
          const result = resolve([
            moment("a"),
            moment("b", [bound("middle", middleLower, middleUpper)]),
            moment("c", [bound("end", lower.add({ days: first + second }),
              upper.add({ days: first + second }))]),
          ], [duration("first", first), duration("second", second)],
          [edge("ab", "a", "b", "first"), edge("bc", "b", "c", "second")]);
          const range = resultFor(result, "a").bounded?.range;
          expect(result.status).toBe("unresolved");
          expect(range?.lower?.value.toString()).toBe(lower.add({ days: 2 }).toString());
          expect(range?.upper?.value.toString()).toBe(lower.add({ days: 5 }).toString());
        }
      }
    }
  });

  it("retains a backward-resolved segment when an earlier duration is unresolved", () => {
    const unknown: UnresolvedCalendarDuration = {
      id: id("unknown"), kind: "duration", name: "Unknown",
      unresolved: true, provenance: authored,
    };
    const one = duration("one", 1);
    const result = resolve(
      [moment("a"), moment("b"), moment("c", [exact("2020-01-03")])],
      [unknown, one],
      [edge("ab", "a", "b", "unknown"), edge("bc", "b", "c", "one")],
    );
    expect(result.status).toBe("unresolved");
    expect(resultFor(result, "b").derived?.value.toString()).toBe("2020-01-02");
    expect(resultFor(result, "a").derived).toBeUndefined();
    expect(result.unresolved).toContainEqual({
      reason: "unresolved-duration", constraintId: id("ab"),
    });
  });

  it("keeps a valid inverse suffix when an earlier inverse is impossible", () => {
    const result = resolve(
      [moment("a"), moment("b"), moment("c", [exact("-271821-04-20")])],
      [duration("one", 1)], [edge("ab", "a", "b", "one"), edge("bc", "b", "c", "one")],
    );
    expect(result.status).toBe("contradiction");
    expect(result.contradictions).toContainEqual({
      reason: "no-inverse-date", momentId: id("a"), constraintId: id("ab"),
    });
    expect(resultFor(result, "a").derived).toBeUndefined();
    expect(resultFor(result, "b").derived?.value.toString()).toBe("-271821-04-19");
  });

  it("keeps a valid inverse suffix when an earlier expression is unsupported", () => {
    const result = resolve(
      [moment("a"), moment("b"), moment("c", [exact("2020-01-03")])],
      [duration("bad", 1.5), duration("one", 1)],
      [edge("ab", "a", "b", "bad"), edge("bc", "b", "c", "one")],
    );
    expect(result.status).toBe("unresolved");
    expect(result.unresolved).toContainEqual(expect.objectContaining({
      reason: "unsupported-evaluation", constraintId: id("ab"),
    }));
    expect(resultFor(result, "a").derived).toBeUndefined();
    expect(resultFor(result, "b").derived?.value.toString()).toBe("2020-01-02");
  });

  it("still checks a chain forward when both ends are asserted", () => {
    const result = resolve(
      [moment("a", [exact("2020-01-01")]), moment("b"), moment("c", [exact("2020-01-04")])],
      [duration("one", 1)], [edge("ab", "a", "b", "one"), edge("bc", "b", "c", "one")],
    );
    expect(result.status).toBe("contradiction");
    expect(resultFor(result, "b").derived?.value.toString()).toBe("2020-01-02");
    expect(result.contradictions).toContainEqual({
      reason: "asserted-date-mismatch", momentId: id("c"), constraintId: id("bc"),
    });
  });

  it("uses an authored singleton end range but not a wider range as an inverse anchor", () => {
    const range = (maximum: string): TemporalSpecification<Temporal.PlainDate, "moment"> => ({
      kind: "bounded", id: id("end-range"), provenance: authored,
      range: {
        minimum: { kind: "value", value: date("2020-01-01"), inclusive: false },
        maximum: { kind: "value", value: date(maximum), inclusive: false },
      },
    });
    const relationship = edge("ab", "a", "b", "one");
    const singleton = resolve(
      [moment("a"), moment("b", [range("2020-01-03")])],
      [duration("one", 1)], [relationship],
    );
    expect(singleton.status).toBe("consistent");
    expect(resultFor(singleton, "a").derived?.value.toString()).toBe("2020-01-01");
    expect(resultFor(singleton, "a").derived?.provenance[0]?.inputs)
      .toContainEqual(relationship.end);
    expect(resultFor(singleton, "b").derived).toBeUndefined();

    const wider = resolve(
      [moment("a"), moment("b", [range("2020-01-04")])],
      [duration("one", 1)], [relationship],
    );
    expect(wider.status).toBe("unresolved");
    expect(resultFor(wider, "a").derived).toBeUndefined();
    expect(resultFor(wider, "a").bounded?.range).toEqual({
      lower: { value: date("2019-12-31"), inclusive: false },
      upper: { value: date("2020-01-03"), inclusive: false },
    });
  });

  it("intersects inverse ranges with root bounds and rejects disjoint candidates", () => {
    const range = (name: string, lower: string, upper: string):
      TemporalSpecification<Temporal.PlainDate, "moment"> => ({
        kind: "bounded", id: id(name), provenance: authored,
        range: {
          minimum: { kind: "value", value: date(lower), inclusive: true },
          maximum: { kind: "value", value: date(upper), inclusive: true },
        },
      });
    const one = duration("one", 1);
    const a = moment("a", [range("a-range", "2020-01-02", "2020-01-05")]);
    const b = moment("b", [range("b-range", "2020-01-02", "2020-01-04")]);
    const c = moment("c", [range("c-range", "2020-01-04", "2020-01-05")]);
    const result = resolve([a, b, c], [one], [
      edge("ab", "a", "b", "one"), edge("ac", "a", "c", "one"),
    ]);
    expect(result.status).toBe("consistent");
    expect(resultFor(result, "a").derived?.value.toString()).toBe("2020-01-03");
    expect(resultFor(result, "a").derived?.provenance.map((entry) => entry.inputs[2]?.id))
      .toEqual([id("ab"), id("ac")]);
    const conflict = resolve(
      [moment("a"), b, moment("c", [range("c-range", "2020-01-10", "2020-01-11")])],
      [one], [edge("ab", "a", "b", "one"), edge("ac", "a", "c", "one")],
    );
    expect(conflict.status).toBe("contradiction");
    expect(conflict.contradictions).toContainEqual({
      reason: "conflicting-candidates", momentId: id("a"),
    });
    expect(resultFor(conflict, "a").derived).toBeUndefined();
    expect(resultFor(conflict, "a").bounded).toBeUndefined();
  });

  it("reports when a finite asserted end range has no possible inverse date", () => {
    const earliest = date("-271821-04-19");
    const endRange: TemporalSpecification<Temporal.PlainDate, "moment"> = {
      kind: "bounded", id: id("end-range"), provenance: authored,
      range: {
        minimum: { kind: "value", value: earliest, inclusive: true },
        maximum: { kind: "value", value: earliest.add({ days: 1 }), inclusive: true },
      },
    };
    const result = resolve(
      [moment("a"), moment("b", [endRange])], [duration("two", 2)],
      [edge("ab", "a", "b", "two")],
    );
    expect(result.status).toBe("contradiction");
    expect(result.contradictions).toContainEqual({
      reason: "no-inverse-date", momentId: id("a"), constraintId: id("ab"),
    });

    expect(resultFor(result, "a").derived).toBeUndefined();
    expect(resultFor(result, "a").bounded).toBeUndefined();
  });

  it("reports impossible inverse dates at Temporal limits for exact ends", () => {
    for (const [end, days] of [
      ["-271821-04-19", 1],
      ["+275760-09-13", -1],
    ] as const) {
      const result = resolve(
        [moment("a"), moment("b", [exact(end)])],
        [duration("offset", days)],
        [edge("ab", "a", "b", "offset")],
      );
      expect(result.status).toBe("contradiction");
      expect(result.contradictions).toContainEqual({
        reason: "no-inverse-date", momentId: id("a"), constraintId: id("ab"),
      });
      expect(resultFor(result, "a").derived).toBeUndefined();
    }
  });

  it("does not seed a root from an end already known to contradict another assertion", () => {
    const result = resolve(
      [moment("a"), moment("b", [exact("2020-01-05")]),
        moment("c", [exact("2020-01-01")]), moment("d")],
      [duration("one", 1)],
      [edge("ab", "a", "b", "one"), edge("cb", "c", "b", "one"),
        edge("ad", "a", "d", "one")],
    );
    expect(result.status).toBe("contradiction");
    expect(result.contradictions).toContainEqual({
      reason: "asserted-date-mismatch", momentId: id("b"), constraintId: id("cb"),
    });
    expect(resultFor(result, "a").derived).toBeUndefined();
    expect(resultFor(result, "d").derived).toBeUndefined();
  });

  it("reports cycles separately, blocks downstream, and checks independent assertions", () => {
    const one = duration("one", 1);
    const zero = duration("zero", 0);
    const edges = [
      edge("ab", "a", "b", "one"), edge("ba", "b", "a", "one"),
      edge("bc", "b", "c", "one"), edge("self", "d", "d", "zero"),
    ];
    const result = resolve([moment("a", [exact("2020-01-01")]), moment("b"), moment("c"), moment("d")], [one, zero], edges);
    expect(result.status).toBe("unresolved");
    expect(result.contradictions).toEqual([]);
    expect(result.cycles.kind).toBe("cyclic");
    if (result.cycles.kind !== "cyclic") throw new Error("Expected cycles.");
    expect(result.cycles.cycles.map((cycle) => cycle.entities.map((entity) => entity.id))).toEqual([[id("a"), id("b")], [id("d")]]);
    expect(resultFor(result, "b").derived).toBeUndefined();
    expect(resultFor(result, "c").derived).toBeUndefined();
    const conflict = resolve([moment("a", [exact("2020-01-01")]), moment("b", [exact("2020-01-02")])], [one], edges.slice(0, 2));
    expect(conflict.status).toBe("contradiction");
    expect(conflict.contradictions).toContainEqual({ reason: "asserted-date-mismatch", momentId: id("a"), constraintId: id("ba") });
    expect(conflict.cycles.kind).toBe("cyclic");
    const inverseFromCycle = resolve(
      [moment("root"), moment("a", [exact("2020-01-01")]), moment("b")],
      [one], [edge("root-a", "root", "a", "one"), ...edges.slice(0, 2)],
    );
    expect(inverseFromCycle.status).toBe("unresolved");
    expect(resultFor(inverseFromCycle, "root").derived).toBeUndefined();
  });

  it("checks literal bounds and leaves relative bounds unresolved", () => {
    const lower: TemporalSpecification<Temporal.PlainDate, "moment"> = {
      kind: "bounded", id: id("lower"), provenance: authored,
      range: { minimum: { kind: "value", value: date("2020-01-02"), inclusive: false } },
    };
    const relative: TemporalSpecification<Temporal.PlainDate, "moment"> = {
      kind: "bounded", id: id("relative"), provenance: authored,
      range: { maximum: { kind: "reference", reference: ref("other"), inclusive: true } },
    };
    const one = duration("one", 1);
    const edges = [edge("ab", "a", "b", "one"), edge("bc", "b", "c", "one")];
    const result = resolve([moment("a", [exact("2020-01-01")]), moment("b", [lower]), moment("c")], [one], edges);
    expect(result.contradictions).toContainEqual({ reason: "literal-bound-violation", momentId: id("b"), constraintId: id("ab") });
    expect(resultFor(result, "b").derived).toBeUndefined();
    expect(resultFor(result, "c").derived).toBeUndefined();
    const unknown = resolve([moment("a", [exact("2020-01-01")]), moment("b", [relative]), moment("c")], [one], edges);
    expect(unknown.status).toBe("unresolved");
    expect(unknown.unresolved).toContainEqual({ reason: "relative-bound", momentId: id("b") });
    expect(unknown.unresolved).toContainEqual({ reason: "missing-moment", momentId: id("other") });
    expect(resultFor(unknown, "c").derived).toBeUndefined();
    const empty: TemporalSpecification<Temporal.PlainDate, "moment"> = {
      kind: "bounded", id: id("empty"), provenance: authored,
      range: {
        minimum: { kind: "value", value: date("2020-01-01"), inclusive: false },
        maximum: { kind: "value", value: date("2020-01-02"), inclusive: false },
      },
    };
    expect(resolve([moment("a", [empty])], [], []).contradictions)
      .toContainEqual({ reason: "incompatible-specifications", momentId: id("a") });
  });

  it("reports unrepresentable arithmetic instead of crashing or propagating", () => {
    const result = resolve(
      [moment("a", [exact("+275760-09-13")]), moment("b"), moment("c")],
      [duration("one", 1)],
      [edge("ab", "a", "b", "one"), edge("bc", "b", "c", "one")],
    );
    expect(result.status).toBe("unresolved");
    const issue = result.unresolved.find((item) =>
      item.reason === "unsupported-evaluation" && item.constraintId === id("ab"));
    expect(issue?.message).toBeTruthy();
    expect(resultFor(result, "b").derived).toBeUndefined();
    expect(resultFor(result, "c").derived).toBeUndefined();
  });

  it("propagates bounded results through exact and bounded day durations", () => {
    const ab = edge("ab", "a", "b", "five-to-ten");
    const bc = edge("bc", "b", "c", "two");
    const bd = edge("bd", "b", "d", "two-to-three");
    const result = resolve(
      [moment("a", [exact("2020-01-01")]), moment("b"), moment("c"), moment("d")],
      [boundedDuration("five-to-ten", 5, 10), duration("two", 2), boundedDuration("two-to-three", 2, 3)],
      [ab, bc, bd],
    );
    expect(result.status).toBe("unresolved");
    expect(resultFor(result, "b").bounded?.range).toEqual({
      lower: { value: date("2020-01-06"), inclusive: true },
      upper: { value: date("2020-01-11"), inclusive: true },
    });
    expect(resultFor(result, "b").derived).toBeUndefined();
    expect(resultFor(result, "b").bounded?.provenance[0]?.inputs).toEqual([
      ab.start, ab.duration, { kind: "constraint", id: ab.id },
    ]);
    expect(resultFor(result, "c").derived).toBeUndefined();
    expect(resultFor(result, "c").bounded?.range).toEqual({
      lower: { value: date("2020-01-08"), inclusive: true },
      upper: { value: date("2020-01-13"), inclusive: true },
    });
    expect(resultFor(result, "d").derived).toBeUndefined();
    expect(resultFor(result, "d").bounded?.range).toEqual({
      lower: { value: date("2020-01-08"), inclusive: true },
      upper: { value: date("2020-01-14"), inclusive: true },
    });
    for (const [name, constraint] of [["c", bc], ["d", bd]] as const) {
      expect(resultFor(result, name).bounded?.provenance[0]?.inputs).toEqual([
        constraint.start, constraint.duration, { kind: "constraint", id: constraint.id },
      ]);
    }
  });

  it("propagates exclusive literal endpoints and ordered signed day/week components", () => {
    const range: TemporalSpecification<Temporal.PlainDate, "moment"> = {
      kind: "bounded", id: id("range"), provenance: authored,
      range: {
        minimum: { kind: "value", value: date("2020-01-06"), inclusive: false },
        maximum: { kind: "value", value: date("2020-01-11"), inclusive: true },
      },
    };
    const offset: DefinedCalendarDuration = {
      ...duration("offset", -1),
      expression: { components: [{ unit: "weeks", value: -1 }, { unit: "days", value: 2 }] },
    };
    const bounded: BoundedCalendarDuration = {
      ...boundedDuration("bounded", -2, 3),
      bounds: {
        minimum: { expression: { components: [{ unit: "days", value: -2 }] }, inclusive: true },
        maximum: { expression: { components: [{ unit: "days", value: 3 }] }, inclusive: false },
      },
    };
    const result = resolve(
      [moment("a", [range]), moment("b"), moment("c")], [offset, bounded],
      [edge("ab", "a", "b", "offset"), edge("bc", "b", "c", "bounded")],
    );
    expect(result.status).toBe("unresolved");
    expect(resultFor(result, "b").bounded?.range).toEqual({
      lower: { value: date("2020-01-01"), inclusive: false },
      upper: { value: date("2020-01-06"), inclusive: true },
    });
    expect(resultFor(result, "c").bounded?.range).toEqual({
      lower: { value: date("2019-12-30"), inclusive: false },
      upper: { value: date("2020-01-09"), inclusive: false },
    });
    expect(resultFor(result, "b").derived).toBeUndefined();
    expect(resultFor(result, "c").derived).toBeUndefined();
  });

  it("intersects propagated candidates and literal bounds, preserving provenance", () => {
    const limit: TemporalSpecification<Temporal.PlainDate, "moment"> = {
      kind: "bounded", id: id("limit"), provenance: authored,
      range: { maximum: { kind: "value", value: date("2020-01-11"), inclusive: false } },
    };
    const result = resolve(
      [moment("a", [exact("2020-01-01")]), moment("b"), moment("c", [limit]), moment("d", [exact("2020-01-02")])],
      [boundedDuration("five-to-ten", 5, 10), duration("two", 2)],
      [edge("ab", "a", "b", "five-to-ten"), edge("bc", "b", "c", "two"), edge("dc", "d", "c", "five-to-ten")],
    );
    expect(result.status).toBe("unresolved");
    expect(resultFor(result, "c").bounded?.range).toEqual({
      lower: { value: date("2020-01-08"), inclusive: true },
      upper: { value: date("2020-01-11"), inclusive: false },
    });
    expect(resultFor(result, "c").bounded?.provenance.map((entry) => entry.inputs[2]?.id))
      .toEqual([id("bc"), id("dc")]);
    expect(resultFor(result, "c").derived).toBeUndefined();
  });

  it("does not propagate unsupported, incomplete, or non-finite range inputs", () => {
    const partial: BoundedCalendarDuration = {
      ...boundedDuration("partial", 1, 2),
      bounds: { minimum: { expression: { components: [{ unit: "days", value: 1 }] }, inclusive: true } },
    };
    const year: DefinedCalendarDuration = {
      ...duration("year", 1),
      expression: { components: [{ unit: "years", value: 1 }] },
    };
    const unbounded: TemporalSpecification<Temporal.PlainDate, "moment"> = {
      kind: "bounded", id: id("unbounded"), provenance: authored,
      range: { minimum: { kind: "value", value: date("2020-01-01"), inclusive: true } },
    };
    const bad = duration("bad", 1.5);
    const result = resolve(
      [moment("a", [exact("2020-01-01")]), moment("b"), moment("c"), moment("d"), moment("e"), moment("f"), moment("g", [unbounded]), moment("h"), moment("i")],
      [boundedDuration("five-to-ten", 5, 10), duration("month", 1, "months"), year, partial, bad, duration("one", 1)],
      [
        edge("ab", "a", "b", "five-to-ten"), edge("bc", "b", "c", "month"),
        edge("bd", "b", "d", "year"), edge("be", "b", "e", "partial"),
        edge("bf", "b", "f", "bad"), edge("gh", "g", "h", "one"),
        edge("bi", "b", "i", "one"), edge("missing", "absent", "i", "one"),
      ],
    );
    expect(result.status).toBe("unresolved");
    for (const name of ["c", "d", "f", "h", "i"]) {
      expect(resultFor(result, name).bounded).toBeUndefined();
      expect(resultFor(result, name).derived).toBeUndefined();
    }
    expect(resultFor(result, "e").bounded?.range.lower?.value.toString()).toBe("2020-01-07");
    for (const constraintId of ["bc", "bd", "bf"]) {
      const issue = result.unresolved.find((item) =>
        item.reason === "unsupported-evaluation" && item.constraintId === id(constraintId));
      expect(issue?.message).toBeTruthy();
    }
    expect(result.unresolved).toContainEqual({ reason: "blocked-dependency", constraintId: id("gh") });
    expect(result.unresolved).toContainEqual({ reason: "missing-moment", momentId: id("absent"), constraintId: id("missing") });
  });

  it("does not invent dates when both range and duration endpoints are exclusive", () => {
    const range: TemporalSpecification<Temporal.PlainDate, "moment"> = {
      kind: "bounded", id: id("range"), provenance: authored,
      range: {
        minimum: { kind: "value", value: date("2020-01-01"), inclusive: false },
        maximum: { kind: "value", value: date("2020-01-05"), inclusive: false },
      },
    };
    const bounded: BoundedCalendarDuration = {
      ...boundedDuration("offset", 1, 4),
      bounds: {
        minimum: { expression: { components: [{ unit: "days", value: 1 }] }, inclusive: false },
        maximum: { expression: { components: [{ unit: "days", value: 4 }] }, inclusive: false },
      },
    };
    const result = resolve([moment("a", [range]), moment("b")], [bounded], [edge("ab", "a", "b", "offset")]);
    expect(resultFor(result, "b").bounded?.range).toEqual({
      lower: { value: date("2020-01-03"), inclusive: false },
      upper: { value: date("2020-01-08"), inclusive: false },
    });

    const impossible = resolve(
      [moment("a", [range]), moment("b", [exact("2020-01-03")])],
      [bounded], [edge("ab", "a", "b", "offset")],
    );
    expect(impossible.status).toBe("contradiction");
    expect(impossible.contradictions).toContainEqual({
      reason: "asserted-date-mismatch", momentId: id("b"), constraintId: id("ab"),
    });
  });

  it("retains authored singleton bounds without inventing derived provenance", () => {
    const singleton: TemporalSpecification<Temporal.PlainDate, "moment"> = {
      kind: "bounded",
      id: id("authored-range"),
      provenance: authored,
      range: {
        minimum: { kind: "value", value: date("2020-01-01"), inclusive: false },
        maximum: { kind: "value", value: date("2020-01-03"), inclusive: false },
      },
    };
    const result = resolve(
      [moment("a", [singleton]), moment("b")],
      [duration("one", 1)],
      [edge("ab", "a", "b", "one")],
    );
    expect(resultFor(result, "a").derived).toBeUndefined();
    expect(resultFor(result, "b").derived?.value.toString()).toBe("2020-01-03");
    expect(resultFor(result, "b").derived?.provenance[0]?.inputs)
      .toContainEqual(ref("a"));
  });

  it("does not claim consistency from overlapping correlated ranges", () => {
    const range: TemporalSpecification<Temporal.PlainDate, "moment"> = {
      kind: "bounded",
      id: id("anchor-range"),
      provenance: authored,
      range: {
        minimum: { kind: "value", value: date("2020-01-01"), inclusive: true },
        maximum: { kind: "value", value: date("2020-01-10"), inclusive: true },
      },
    };
    const result = resolve(
      [moment("a", [range]), moment("b"), moment("c"), moment("d")],
      [duration("zero", 0), duration("one", 1), duration("two", 2)],
      [
        edge("ab", "a", "b", "one"),
        edge("ac", "a", "c", "two"),
        edge("bd", "b", "d", "zero"),
        edge("cd", "c", "d", "zero"),
      ],
    );
    expect(result.status).toBe("unresolved");
    expect(result.contradictions).toEqual([]);
    expect(result.unresolved).toContainEqual({
      reason: "range-dependencies-unresolved",
      momentId: id("d"),
    });
    expect(resultFor(result, "d").bounded).toBeDefined();
    const fixedEnd = resolve(
      [moment("a", [range]), moment("b", [exact("2020-01-05")])],
      [duration("one", 1), duration("two", 2)],
      [edge("first", "a", "b", "one"), edge("second", "a", "b", "two")],
    );
    expect(fixedEnd.status).toBe("contradiction");
    expect(fixedEnd.contradictions).toContainEqual({
      reason: "conflicting-candidates",
      momentId: id("a"),
    });
  });

  it("reports range arithmetic overflow and preserves contradiction precedence with missing inputs", () => {
    const nearLimit: TemporalSpecification<Temporal.PlainDate, "moment"> = {
      kind: "bounded", id: id("near-limit"), provenance: authored,
      range: {
        minimum: { kind: "value", value: date("+275760-09-10"), inclusive: true },
        maximum: { kind: "value", value: date("+275760-09-13"), inclusive: true },
      },
    };
    const overflow = resolve(
      [moment("a", [nearLimit]), moment("b")], [duration("one", 1)], [edge("ab", "a", "b", "one")],
    );
    expect(overflow.status).toBe("unresolved");
    expect(overflow.unresolved.find((issue) =>
      issue.reason === "unsupported-evaluation" && issue.constraintId === id("ab"))?.message).toBeTruthy();
    expect(resultFor(overflow, "b").bounded).toBeUndefined();
    const conflict = resolve(
      [moment("a", [exact("2020-01-01")]), moment("b"), moment("c"), moment("d", [exact("2020-02-01")])],
      [boundedDuration("five-to-ten", 5, 10), duration("one", 1)],
      [edge("ab", "a", "b", "five-to-ten"), edge("bc", "b", "c", "one"),
        edge("dc", "d", "c", "one"), edge("missing", "absent", "c", "one")],
    );
    expect(conflict.status).toBe("contradiction");
    expect(conflict.contradictions).toContainEqual({ reason: "conflicting-candidates", momentId: id("c") });
    expect(resultFor(conflict, "c").bounded).toBeUndefined();
  });

  it("intersects incoming bounded ranges and detects empty date-only intersections", () => {
    const bounded = boundedDuration("five-to-ten", 5, 10);
    const intersections = resolve(
      [
        moment("a", [exact("2020-01-01")]),
        moment("b", [exact("2020-01-02")]),
        moment("c"),
      ],
      [bounded],
      [edge("ac", "a", "c", "five-to-ten"), edge("bc", "b", "c", "five-to-ten")],
    );
    expect(intersections.status).toBe("unresolved");
    expect(resultFor(intersections, "c").bounded?.range).toEqual({
      lower: { value: date("2020-01-07"), inclusive: true },
      upper: { value: date("2020-01-11"), inclusive: true },
    });
    expect(resultFor(intersections, "c").bounded?.provenance).toHaveLength(2);
    const contradiction = resolve(
      [
        moment("a", [exact("2020-01-01")]),
        moment("b", [exact("2020-01-10")]),
        moment("c"),
      ],
      [boundedDuration("five-to-six", 5, 6)],
      [edge("ac", "a", "c", "five-to-six"), edge("bc", "b", "c", "five-to-six")],
    );
    expect(contradiction.status).toBe("contradiction");
    expect(contradiction.contradictions).toContainEqual({
      reason: "conflicting-candidates", momentId: id("c"),
    });
    expect(resultFor(contradiction, "c").bounded).toBeUndefined();
    const incompleteConflict = resolve(
      [
        moment("a", [exact("2020-01-01")]),
        moment("b", [exact("2020-01-10")]),
        moment("c"),
      ],
      [boundedDuration("five-to-six", 5, 6)],
      [
        edge("ac", "a", "c", "five-to-six"),
        edge("bc", "b", "c", "five-to-six"),
        edge("missing", "absent", "c", "five-to-six"),
      ],
    );
    expect(incompleteConflict.status).toBe("contradiction");
    expect(incompleteConflict.contradictions).toContainEqual({
      reason: "conflicting-candidates", momentId: id("c"),
    });
  });

  it("continues arithmetic only from a singleton bounded date range", () => {
    const result = resolve(
      [moment("a", [exact("2020-01-01")]), moment("b"), moment("c")],
      [boundedDuration("exact-five", 5, 5), duration("two", 2)],
      [edge("ab", "a", "b", "exact-five"), edge("bc", "b", "c", "two")],
    );
    expect(result.status).toBe("consistent");
    expect(resultFor(result, "b").bounded?.range).toEqual({
      lower: { value: date("2020-01-06"), inclusive: true },
      upper: { value: date("2020-01-06"), inclusive: true },
    });
    expect(resultFor(result, "b").derived?.value.toString()).toBe("2020-01-06");
    expect(resultFor(result, "c").derived?.value.toString()).toBe("2020-01-08");
  });

  it("checks asserted endpoints against bounded incoming ranges", () => {
    const within = resolve(
      [moment("a", [exact("2020-01-01")]), moment("b", [exact("2020-01-08")])],
      [boundedDuration("five-to-ten", 5, 10)],
      [edge("ab", "a", "b", "five-to-ten")],
    );
    expect(within.status).toBe("consistent");
    expect(resultFor(within, "b").bounded?.range).toEqual({
      lower: { value: date("2020-01-08"), inclusive: true },
      upper: { value: date("2020-01-08"), inclusive: true },
    });
    const outside = resolve(
      [moment("a", [exact("2020-01-01")]), moment("b", [exact("2020-01-12")])],
      [boundedDuration("five-to-ten", 5, 10)],
      [edge("ab", "a", "b", "five-to-ten")],
    );
    expect(outside.status).toBe("contradiction");
    expect(outside.contradictions).toContainEqual({
      reason: "asserted-date-mismatch", momentId: id("b"), constraintId: id("ab"),
    });
    expect(resultFor(outside, "b").bounded).toBeUndefined();
  });

  it("keeps missing anchors and bounded-duration cycles unresolved", () => {
    const bounded = boundedDuration("five-to-ten", 5, 10);
    const missing = resolve(
      [moment("b")],
      [bounded],
      [edge("missing", "absent", "b", "five-to-ten")],
    );
    expect(missing.status).toBe("unresolved");
    expect(resultFor(missing, "b").bounded).toBeUndefined();
    const cyclic = resolve(
      [moment("a", [exact("2020-01-01")]), moment("b")],
      [bounded],
      [edge("ab", "a", "b", "five-to-ten"), edge("ba", "b", "a", "five-to-ten")],
    );
    expect(cyclic.status).toBe("unresolved");
    expect(cyclic.cycles.kind).toBe("cyclic");
    expect(resultFor(cyclic, "b").bounded).toBeUndefined();
  });
});
