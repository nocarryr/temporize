import { Temporal } from "@js-temporal/polyfill";
import {
  parseEntityId,
  type BoundedCalendarDuration,
  type CalendarDurationConstraint,
  type DefinedCalendarDuration,
  type MomentEntity,
  type TemporalSpecification,
} from "@temporize/core";
import { describe, expect, it } from "vitest";
import { resolveCalendarDurations } from "./calendarResolution.js";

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
  durations: readonly (DefinedCalendarDuration | BoundedCalendarDuration)[],
  constraints: readonly CalendarDurationConstraint[],
) => resolveCalendarDurations(byId(moments), byId(durations), constraints);
const resultFor = (result: ReturnType<typeof resolve>, name: string) =>
  result.moments.find((entry) => entry.moment.id === id(name))!;

describe("resolveCalendarDurations", () => {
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
    expect(resultFor(backwards, "a").derived).toBeUndefined();
    expect(backwards.status).toBe("unresolved");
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

  it("retains anchored bounded results and does not invent downstream dates", () => {
    const result = resolve(
      [moment("a", [exact("2020-01-01")]), moment("b"), moment("c")],
      [boundedDuration("five-to-ten", 5, 10), duration("one", 1)],
      [edge("ab", "a", "b", "five-to-ten"), edge("bc", "b", "c", "one")],
    );
    expect(result.status).toBe("unresolved");
    expect(resultFor(result, "b").bounded?.range).toEqual({
      lower: { value: date("2020-01-06"), inclusive: true },
      upper: { value: date("2020-01-11"), inclusive: true },
    });
    expect(resultFor(result, "b").derived).toBeUndefined();
    expect(resultFor(result, "b").bounded?.provenance[0]?.inputs[2]?.id).toBe(id("ab"));
    expect(resultFor(result, "c").derived).toBeUndefined();
    expect(result.unresolved).toContainEqual({ reason: "blocked-dependency", constraintId: id("bc") });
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
    expect(intersections.status).toBe("consistent");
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
