import { Temporal } from "@js-temporal/polyfill";
import {
  parseEntityId,
  type BoundedCalendarDuration,
  type CalendarDurationConstraint,
  type DefinedCalendarDuration,
  type MomentConstraint,
  type MomentEntity,
  type TemporalSpecification,
  type UnresolvedCalendarDuration,
} from "@temporize/core";
import { describe, expect, it } from "vitest";
import { analyzeCalendarMomentModel } from "./index.js";

const id = parseEntityId;
const reference = (name: string) => ({ kind: "moment" as const, id: id(name) });
const authored = { kind: "authored" } as const;
const start: MomentEntity<Temporal.PlainDate> = {
  ...reference("start"),
  name: "Start",
  specifications: [{
    kind: "exact",
    id: id("start-date"),
    value: Temporal.PlainDate.from("2020-01-31"),
    provenance: authored,
  }],
};
const end: MomentEntity<Temporal.PlainDate> = {
  ...reference("end"),
  name: "End",
  specifications: [],
};
const duration: DefinedCalendarDuration = {
  kind: "duration",
  id: id("month"),
  name: "One month",
  expression: { components: [{ unit: "months", value: 1 }] },
  provenance: authored,
};
const calendarConstraint: CalendarDurationConstraint = {
  id: id("calendar"),
  start: reference("start"),
  end: reference("end"),
  duration: { kind: "duration", id: duration.id },
  provenance: authored,
};
const order = (relation: MomentConstraint["relation"]): MomentConstraint => ({
  id: id("order"),
  subject: reference("end"),
  reference: reference("start"),
  relation,
  provenance: authored,
});

describe("relative order-derived calendar roots", () => {
  const exactMoment = (name: string, value: string): MomentEntity<Temporal.PlainDate> => ({
    ...reference(name), name,
    specifications: [{
      kind: "exact", id: id(`${name}-date`), value: Temporal.PlainDate.from(value), provenance: authored,
    }],
  });
  const lower = exactMoment("lower", "2020-01-30");
  const upper = exactMoment("upper", "2020-02-01");
  const prior = exactMoment("prior", "2020-01-01");
  const loose: MomentEntity<Temporal.PlainDate> = { ...reference("loose"), name: "Loose", specifications: [] };
  const rootBounds: TemporalSpecification<Temporal.PlainDate, "moment"> = {
    kind: "bounded", id: id("root-window"), provenance: authored,
    range: {
      minimum: { kind: "reference", reference: reference("lower"), inclusive: false },
      maximum: { kind: "reference", reference: reference("upper"), inclusive: false },
    },
  };
  const looseBound: TemporalSpecification<Temporal.PlainDate, "moment"> = {
    kind: "bounded", id: id("loose-bound"), provenance: authored,
    range: { minimum: { kind: "reference", reference: reference("loose"), inclusive: true } },
  };
  const root: MomentEntity<Temporal.PlainDate> = {
    ...reference("root"), name: "Root", specifications: [rootBounds, looseBound],
  };
  const next = { ...end, ...reference("next") };
  const last = { ...end, ...reference("last") };
  const oneDay: DefinedCalendarDuration = {
    ...duration, id: id("day"), expression: { components: [{ unit: "days", value: 1 }] },
  };
  const first = { ...calendarConstraint, id: id("root-next"), start: reference("root"), end: reference("next") };
  const second = {
    ...calendarConstraint, id: id("next-last"), start: reference("next"), end: reference("last"),
    duration: { kind: "duration" as const, id: oneDay.id },
  };
  const referenceOrder: MomentConstraint = {
    ...order("at"), id: id("loose-at-prior"), subject: reference("loose"), reference: reference("prior"),
  };
  const all = [lower, upper, prior, loose, root, next, last];
  const calendarDurations = new Map([[duration.id, duration], [oneDay.id, oneDay]]);
  const analyze = (
    items = all,
    edges = [first, second],
    constraints = [referenceOrder],
    durationMap: ReadonlyMap<ReturnType<typeof id>, DefinedCalendarDuration | UnresolvedCalendarDuration> = calendarDurations,
  ) => analyzeCalendarMomentModel(
    new Map(items.map((item) => [item.id, item])), durationMap, edges, constraints,
  );
  const derived = (result: ReturnType<typeof analyze>, name: string) =>
    result.calendar.moments.find((entry) => entry.moment.id === id(name))?.derived;

  it("verifies all relative bounds against order-only singletons and preserves provenance", () => {
    const result = analyze();
    expect(result.status).toBe("consistent");
    const rootResult = result.calendar.moments.find((entry) => entry.moment.id === root.id)!;
    expect(rootResult.moment).toBe(root);
    expect(root.specifications).toEqual([rootBounds, looseBound]);
    expect(rootResult.derived?.value.toString()).toBe("2020-01-31");
    expect(derived(result, "next")?.value.toString()).toBe("2020-02-29");
    expect(derived(result, "last")?.value.toString()).toBe("2020-03-01");
    const provenance = rootResult.derived?.provenance[0];
    expect(provenance?.inputs).toEqual(expect.arrayContaining([
      { kind: "assertion", id: id("lower-date") },
      { kind: "assertion", id: id("upper-date") },
      { kind: "assertion", id: id("prior-date") },
      { kind: "assertion", id: id("root-window") },
      { kind: "assertion", id: id("loose-bound") },
      { kind: "constraint", id: id("root-window") },
      { kind: "constraint", id: id("loose-bound") },
      { kind: "constraint", id: id("loose-at-prior") },
      reference("lower"), reference("upper"), reference("loose"),
    ]));
    expect(derived(result, "last")?.provenance).toEqual(expect.arrayContaining([
      provenance,
      expect.objectContaining({ inputs: [first.start, first.duration, { kind: "constraint", id: first.id }] }),
      expect.objectContaining({ inputs: [second.start, second.duration, { kind: "constraint", id: second.id }] }),
    ]));
    expect(result.exactOrderChecks.kind).toBe("consistent");
    expect(result.exactOrderChecks.checkedConstraintIds).toEqual(
      expect.arrayContaining([id("root-window"), id("loose-bound")]),
    );
  });

  it("does not anchor when even a non-binding reference is unresolved or missing", () => {
    const unresolved = analyze(all, [first, second], []);
    expect(unresolved.status).toBe("unresolved");
    expect(derived(unresolved, "root")).toBeUndefined();
    expect(derived(unresolved, "next")).toBeUndefined();
    expect(unresolved.calendar.unresolved).toContainEqual({ reason: "relative-bound", momentId: root.id });
    expect(unresolved.exactOrderChecks.kind).toBe("unresolved");
    if (unresolved.exactOrderChecks.kind !== "unresolved") throw new Error("Expected unresolved order checks.");
    expect(unresolved.exactOrderChecks.unresolvedConstraintIds).toContain(id("loose-bound"));
    const missing = analyze(all.filter((item) => item !== loose), [first, second], []);
    expect(missing.status).toBe("unresolved");
    expect(derived(missing, "root")).toBeUndefined();
    expect(derived(missing, "next")).toBeUndefined();
    expect(missing.calendar.unresolved).toContainEqual({ reason: "missing-moment", momentId: loose.id });
  });

  it("does not confuse a checked endpoint with another unresolved endpoint sharing its assertion ID", () => {
    const partialRoot: MomentEntity<Temporal.PlainDate> = {
      ...root, specifications: [{
        kind: "bounded", id: id("partial-window"), provenance: authored,
        range: {
          minimum: { kind: "reference", reference: reference("lower"), inclusive: false },
          maximum: { kind: "reference", reference: reference("loose"), inclusive: true },
        },
      }],
    };
    const result = analyze(all.map((item) => item === root ? partialRoot : item), [first, second], [{
      ...order("before"), id: id("root-before-upper"),
      subject: reference("root"), reference: reference("upper"),
    }]);
    expect(result.status).toBe("unresolved");
    expect(derived(result, "root")).toBeUndefined();
    expect(derived(result, "next")).toBeUndefined();
    expect(result.calendar.unresolved).toContainEqual({ reason: "relative-bound", momentId: root.id });
    expect(result.exactOrderChecks.kind).toBe("unresolved");
    if (result.exactOrderChecks.kind !== "unresolved") throw new Error("Expected unresolved order checks.");
    expect(result.exactOrderChecks.checkedConstraintIds).toContain(id("partial-window"));
    expect(result.exactOrderChecks.unresolvedConstraintIds).toContain(id("partial-window"));
  });

  it("does not use a calendar-derived reference singleton as an independent anchor", () => {
    const calendarReference = analyze(all, [first, second, {
      ...first, id: id("prior-loose"), start: reference("prior"), end: reference("loose"),
      duration: { kind: "duration", id: oneDay.id },
    }], []);
    expect(calendarReference.status).toBe("unresolved");
    expect(derived(calendarReference, "loose")?.value.toString()).toBe("2020-01-02");
    expect(derived(calendarReference, "root")).toBeUndefined();
    expect(derived(calendarReference, "next")).toBeUndefined();
  });

  it("uses an authored singleton root once every relative bound is independently verified", () => {
    const fixedRoot: MomentEntity<Temporal.PlainDate> = {
      ...root, specifications: [...root.specifications, {
        kind: "exact", id: id("root-date"),
        value: Temporal.PlainDate.from("2020-01-31"), provenance: authored,
      }],
    };
    const fixed = analyze(all.map((item) => item === root ? fixedRoot : item));
    expect(fixed.status).toBe("consistent");
    expect(derived(fixed, "root")).toBeUndefined();
    expect(derived(fixed, "next")?.value.toString()).toBe("2020-02-29");
    const projection = derived(fixed, "next")?.provenance.find(
      (item) => item.method === "independent-order-projection",
    );
    expect(projection?.inputs).toEqual(expect.arrayContaining([
      { kind: "assertion", id: id("root-date") },
      { kind: "constraint", id: id("root-window") },
      { kind: "constraint", id: id("loose-bound") },
    ]));
    expect(fixedRoot.specifications).toHaveLength(3);
    const unchecked = analyze(all.map((item) => item === root ? fixedRoot : item), [first, second], []);
    expect(unchecked.status).toBe("unresolved");
    expect(derived(unchecked, "next")).toBeUndefined();
  });

  it("rejects competing bounds, calendar cycles and incoming edges", () => {
    const incompatible = { ...prior, specifications: [{
      kind: "exact" as const, id: id("prior-date"),
      value: Temporal.PlainDate.from("2020-02-02"), provenance: authored,
    }] };
    const conflict = analyze(all.map((item) => item === prior ? incompatible : item));
    expect(conflict.status).toBe("contradiction");
    expect(derived(conflict, "root")).toBeUndefined();
    expect(derived(conflict, "next")).toBeUndefined();
    const cycle = analyze(all, [first, second, {
      ...first, id: id("reverse"), start: reference("last"), end: reference("root"),
    }]);
    expect(cycle.status).toBe("unresolved");
    expect(cycle.calendar.cycles.kind).toBe("cyclic");
    expect(derived(cycle, "root")).toBeUndefined();
    expect(derived(cycle, "next")).toBeUndefined();
    const incoming = analyze(all, [first, second, {
      ...first, id: id("incoming"), start: reference("missing"), end: reference("root"),
    }]);
    expect(incoming.status).toBe("unresolved");
    expect(derived(incoming, "root")).toBeUndefined();
    expect(derived(incoming, "next")).toBeUndefined();
  });

  it("retains forward calendar contradictions and unsupported evaluation", () => {
    const fixedLast = exactMoment("last", "2020-03-02");
    const conflict = analyze(all.map((item) => item === last ? fixedLast : item));
    expect(conflict.status).toBe("contradiction");
    expect(conflict.calendar.contradictions).toContainEqual({
      reason: "asserted-date-mismatch", momentId: last.id, constraintId: second.id,
    });
    const bad: DefinedCalendarDuration = {
      ...duration, expression: { components: [{ unit: "days", value: 1.5 }] },
    };
    const unsupported = analyze(all, [first, second], [referenceOrder], new Map([[bad.id, bad], [oneDay.id, oneDay]]));
    expect(unsupported.status).toBe("unresolved");
    expect(unsupported.calendar.unresolved).toEqual(expect.arrayContaining([
      expect.objectContaining({ reason: "unsupported-evaluation", constraintId: first.id }),
    ]));
    expect(derived(unsupported, "next")).toBeUndefined();
    expect(derived(unsupported, "last")).toBeUndefined();
  });
});
const moments = new Map([[start.id, start], [end.id, end]]);
const durations = new Map([[duration.id, duration]]);

describe("analyzeCalendarMomentModel", () => {
  it("treats an exact minimum offset as a threshold, not an exact separation", () => {
    const anchor: MomentEntity<Temporal.PlainDate> = {
      ...reference("bound-anchor"), name: "Anchor",
      specifications: [{ kind: "exact", id: id("bound-anchor-date"),
        value: Temporal.PlainDate.from("2020-01-01"), provenance: authored }],
    };
    const subject: MomentEntity<Temporal.PlainDate> = {
      ...reference("bound-subject"), name: "Subject",
      specifications: [{ kind: "bounded", id: id("bound-minimum"), provenance: authored,
        range: { minimum: { kind: "reference", reference: reference("bound-anchor"), inclusive: true,
          offset: { kind: "exact", expression: { components: [{ unit: "days", value: 3 }] }, provenance: authored } } } }],
    };
    const result = analyzeCalendarMomentModel(
      new Map([[anchor.id, anchor], [subject.id, subject]]), new Map(), [], [],
    );
    expect(result.calendar.moments.find((entry) => entry.moment.id === subject.id)?.bounded?.range.lower?.value.toString())
      .toBe("2020-01-04");
  });

  it("reverses a maximum offset while retaining an inequality", () => {
    const anchor: MomentEntity<Temporal.PlainDate> = {
      ...reference("upper-anchor"), name: "Anchor",
      specifications: [{ kind: "exact", id: id("upper-anchor-date"),
        value: Temporal.PlainDate.from("2020-02-01"), provenance: authored }],
    };
    const subject: MomentEntity<Temporal.PlainDate> = {
      ...reference("upper-subject"), name: "Subject",
      specifications: [{ kind: "bounded", id: id("bound-maximum"), provenance: authored,
        range: { maximum: { kind: "reference", reference: reference("upper-anchor"), inclusive: true,
          offset: { kind: "exact", expression: { components: [{ unit: "days", value: 3 }] }, provenance: authored } } } }],
    };
    const result = analyzeCalendarMomentModel(
      new Map([[anchor.id, anchor], [subject.id, subject]]), new Map(), [], [],
    );
    expect(result.calendar.moments.find((entry) => entry.moment.id === subject.id)?.bounded?.range.upper?.value.toString())
      .toBe("2020-01-29");
  });

  it("anchors a maximum month offset at the referenced Moment", () => {
    const anchor: MomentEntity<Temporal.PlainDate> = {
      ...reference("month-anchor"), name: "Anchor",
      specifications: [{ kind: "exact", id: id("month-anchor-date"),
        value: Temporal.PlainDate.from("2021-02-28"), provenance: authored }],
    };
    const subject: MomentEntity<Temporal.PlainDate> = {
      ...reference("month-subject"), name: "Subject",
      specifications: [{ kind: "bounded", id: id("month-maximum"), provenance: authored,
        range: { maximum: { kind: "reference", reference: reference("month-anchor"), inclusive: true,
          offset: { kind: "exact", expression: { components: [{ unit: "months", value: 1 }] }, provenance: authored } } } }],
    };
    const result = analyzeCalendarMomentModel(
      new Map([[anchor.id, anchor], [subject.id, subject]]), new Map(), [], [],
    );
    expect(result.calendar.moments.find((entry) => entry.moment.id === subject.id)?.bounded?.range.upper?.value.toString())
      .toBe("2021-01-28");
  });

  it("intersects an offset minimum with an offset-free maximum reference bound", () => {
    const lower: MomentEntity<Temporal.PlainDate> = {
      ...reference("lower-anchor"), name: "Lower",
      specifications: [{ kind: "exact", id: id("lower-date"), value: Temporal.PlainDate.from("2020-01-01"), provenance: authored }],
    };
    const upper: MomentEntity<Temporal.PlainDate> = {
      ...reference("upper-anchor-free"), name: "Upper",
      specifications: [{ kind: "exact", id: id("upper-date-free"), value: Temporal.PlainDate.from("2020-01-10"), provenance: authored }],
    };
    const subject: MomentEntity<Temporal.PlainDate> = {
      ...reference("combined-subject"), name: "Subject",
      specifications: [{ kind: "bounded", id: id("combined-bound"), provenance: authored,
        range: {
          minimum: { kind: "reference", reference: reference("lower-anchor"), inclusive: true,
            offset: { kind: "exact", expression: { components: [{ unit: "days", value: 3 }] }, provenance: authored } },
          maximum: { kind: "reference", reference: reference("upper-anchor-free"), inclusive: true },
        } }],
    };
    const result = analyzeCalendarMomentModel(
      new Map([[lower.id, lower], [upper.id, upper], [subject.id, subject]]), new Map(), [], [],
    );
    const range = result.orderRangePropagation.momentRanges.find((entry) => entry.moment.id === subject.id);
    expect(range?.kind).toBe("feasible");
    if (range?.kind !== "feasible") throw new Error("Expected a projected bounded range.");
    expect(range.range.lower?.value.toString()).toBe("2020-01-04");
    expect(range.range.upper?.value.toString()).toBe("2020-01-10");
  });

  it("reports unresolved durations without hiding independent order contradictions", () => {
    const unknown: UnresolvedCalendarDuration = {
      kind: "duration", id: duration.id, name: "Unknown", unresolved: true, provenance: authored,
    };
    const exactEnd: MomentEntity<Temporal.PlainDate> = {
      ...end,
      specifications: [{
        kind: "exact", id: id("end-date"),
        value: Temporal.PlainDate.from("2020-02-01"), provenance: authored,
      }],
    };
    const analyze = (endMoment: MomentEntity<Temporal.PlainDate>, relation: MomentConstraint["relation"]) =>
      analyzeCalendarMomentModel(
        new Map([[start.id, start], [endMoment.id, endMoment]]),
        new Map([[unknown.id, unknown]]), [calendarConstraint], [order(relation)],
      );
    const unresolved = analyze(end, "after");
    expect(unresolved.status).toBe("unresolved");
    expect(unresolved.calendar.unresolved).toContainEqual({
      reason: "unresolved-duration", constraintId: calendarConstraint.id,
    });
    expect(unresolved.calendar.moments.find((entry) => entry.moment.id === end.id)?.derived).toBeUndefined();
    const contradiction = analyze(exactEnd, "before");
    expect(contradiction.status).toBe("contradiction");
    expect(contradiction.calendar.status).toBe("unresolved");
    expect(contradiction.exactOrderChecks.kind).toBe("contradiction");
  });

  it("checks ordering against a derived date without rewriting the Moment", () => {
    const result = analyzeCalendarMomentModel(
      moments, durations, [calendarConstraint], [order("after")],
    );
    expect(result.status).toBe("consistent");
    expect(result.exactOrderChecks).toMatchObject({
      kind: "consistent",
      checkedConstraintIds: [id("order")],
    });
    expect(result.calendar.moments.find((item) => item.moment.id === end.id)
      ?.derived?.value.toString()).toBe("2020-02-29");
    expect(end.specifications).toEqual([]);
  });

  it("reports contradictions between derived calendar dates and ordering", () => {
    const result = analyzeCalendarMomentModel(
      moments, durations, [calendarConstraint], [order("before")],
    );
    expect(result.status).toBe("contradiction");
    expect(result.exactOrderChecks).toMatchObject({
      kind: "contradiction",
      conflicts: [{ constraintId: id("order"), reason: "exact-values-violate-relation" }],
    });
  });

  it("rejects an ordering interval containing no whole calendar date", () => {
    const middle: MomentEntity<Temporal.PlainDate> = {
      ...reference("middle"), name: "Middle", specifications: [],
    };
    const last: MomentEntity<Temporal.PlainDate> = {
      ...reference("last"), name: "Last",
      specifications: [{
        kind: "exact", id: id("last-date"),
        value: Temporal.PlainDate.from("2020-02-01"), provenance: authored,
      }],
    };
    const constraints: MomentConstraint[] = [{
      ...order("after"), id: id("middle-after-start"),
      subject: reference("middle"), reference: reference("start"),
    }, {
      ...order("before"), id: id("middle-before-last"),
      subject: reference("middle"), reference: reference("last"),
    }];
    const analyze = (lastMoment: MomentEntity<Temporal.PlainDate>) =>
      analyzeCalendarMomentModel(
        new Map([[start.id, start], [middle.id, middle], [lastMoment.id, lastMoment]]),
        new Map(), [], constraints,
      );
    const result = analyze(last);
    expect(result.status).toBe("contradiction");
    expect(result.orderRangePropagation).toMatchObject({
      kind: "contradiction",
      conflicts: [{
        moment: reference("middle"),
        constraintIds: [id("middle-after-start"), id("middle-before-last")],
      }],
    });
    const possible = analyze({
      ...last,
      specifications: [{
        kind: "exact", id: id("last-date"),
        value: Temporal.PlainDate.from("2020-02-02"), provenance: authored,
      }],
    });
    expect(possible.orderRangePropagation.kind).toBe("consistent");
    expect(possible.status).toBe("consistent");
    expect(possible.exactOrderChecks).toMatchObject({
      kind: "consistent",
      checkedConstraintIds: [id("middle-after-start"), id("middle-before-last")],
    });
    const withCalendarDependency = analyzeCalendarMomentModel(
      new Map([[start.id, start], [middle.id, middle], [last.id, {
        ...last,
        specifications: [{
          kind: "exact", id: id("last-date"),
          value: Temporal.PlainDate.from("2020-02-02"), provenance: authored,
        }],
      }], [end.id, end]]),
      durations, [{ ...calendarConstraint, start: reference("middle") }], constraints,
    );
    expect(withCalendarDependency.exactOrderChecks.kind).toBe("consistent");
    expect(withCalendarDependency.status).toBe("consistent");
    expect(withCalendarDependency.calendar.moments.find((item) => item.moment.id === end.id)
      ?.derived?.value.toString()).toBe("2020-03-01");
  });

  it("does not claim consistency when a date cannot be derived", () => {
    const result = analyzeCalendarMomentModel(
      moments, new Map(), [calendarConstraint], [order("after")],
    );
    expect(result.status).toBe("unresolved");
    expect(result.exactOrderChecks).toMatchObject({
      kind: "unresolved",
      unresolvedConstraintIds: [id("order")],
    });
  });

  it("keeps a dependency cycle distinct from an ordering contradiction", () => {
    const reverse = {
      ...calendarConstraint,
      id: id("reverse"),
      start: reference("end"),
      end: reference("start"),
    };
    const result = analyzeCalendarMomentModel(
      moments, durations, [calendarConstraint, reverse], [order("after")],
    );
    expect(result.status).toBe("unresolved");
    expect(result.calendar.cycles.kind).toBe("cyclic");
    expect(result.orderConsistency.kind).toBe("consistent");
  });

  it("reports a proven contradiction even when another region is unresolved", () => {
    const unknown: MomentEntity<Temporal.PlainDate> = {
      ...reference("unknown"),
      name: "Unknown",
      specifications: [],
    };
    const result = analyzeCalendarMomentModel(
      new Map([...moments, [unknown.id, unknown]]),
      durations,
      [calendarConstraint],
      [order("before"), {
        ...order("after"),
        id: id("unresolved-order"),
        subject: reference("unknown"),
      }],
    );
    expect(result.status).toBe("contradiction");
    expect(result.calendar.status).toBe("unresolved");
    expect(result.exactOrderChecks).toMatchObject({
      kind: "contradiction",
      unresolvedConstraintIds: [id("unresolved-order")],
      conflicts: [{ constraintId: id("order") }],
    });
  });

  it("checks relative bounds when both asserted Moments are exact", () => {
    const exactEnd: MomentEntity<Temporal.PlainDate> = {
      ...end,
      specifications: [{
        kind: "exact",
        id: id("end-date"),
        value: Temporal.PlainDate.from("2020-02-01"),
        provenance: authored,
      }, {
        kind: "bounded",
        id: id("end-after-start"),
        range: {
          minimum: { kind: "reference", reference: reference("start"), inclusive: false },
        },
        provenance: authored,
      }],
    };
    const result = analyzeCalendarMomentModel(
      new Map([[start.id, start], [exactEnd.id, exactEnd]]), durations, [], [],
    );
    expect(result.status).toBe("consistent");
    expect(result.exactOrderChecks).toMatchObject({
      kind: "consistent",
      checkedConstraintIds: [id("end-after-start")],
    });
    const conflict = analyzeCalendarMomentModel(
      new Map([[start.id, start], [exactEnd.id, {
        ...exactEnd,
        specifications: [
          {
            kind: "exact",
            id: id("end-date"),
            value: Temporal.PlainDate.from("2020-01-30"),
            provenance: authored,
          },
          exactEnd.specifications[1]!,
        ],
      }]]),
      durations, [], [],
    );
    expect(conflict.status).toBe("contradiction");
    const partiallyKnown: MomentEntity<Temporal.PlainDate> = {
      ...exactEnd,
      specifications: [exactEnd.specifications[0]!, {
        kind: "bounded",
        id: id("two-relative-bounds"),
        range: {
          minimum: { kind: "reference", reference: reference("start"), inclusive: true },
          maximum: { kind: "reference", reference: reference("missing"), inclusive: true },
        },
        provenance: authored,
      }],
    };
    const partial = analyzeCalendarMomentModel(
      new Map([[start.id, start], [partiallyKnown.id, partiallyKnown]]), durations, [], [],
    );
    expect(partial.status).toBe("unresolved");
    expect(partial.exactOrderChecks).toMatchObject({
      kind: "unresolved",
      checkedConstraintIds: [id("two-relative-bounds")],
      unresolvedConstraintIds: [id("two-relative-bounds")],
    });
  });

  it("checks relative bounds against an authored single-date open range", () => {
    const boundedEnd: MomentEntity<Temporal.PlainDate> = {
      ...end,
      specifications: [{
        kind: "bounded",
        id: id("end-range"),
        range: {
          minimum: { kind: "value", value: Temporal.PlainDate.from("2020-01-31"), inclusive: false },
          maximum: { kind: "value", value: Temporal.PlainDate.from("2020-02-02"), inclusive: false },
        },
        provenance: authored,
      }, {
        kind: "bounded",
        id: id("relative"),
        range: {
          minimum: { kind: "reference", reference: reference("start"), inclusive: false },
        },
        provenance: authored,
      }],
    };
    const result = analyzeCalendarMomentModel(
      new Map([[start.id, start], [boundedEnd.id, boundedEnd]]), durations, [], [],
    );
    expect(result.status).toBe("consistent");
    expect(result.exactOrderChecks).toMatchObject({
      kind: "consistent",
      checkedConstraintIds: [id("relative")],
    });
    expect(result.calendar.moments.find((item) => item.moment.id === end.id)?.derived)
      .toBeUndefined();
    const conflict = analyzeCalendarMomentModel(
      new Map([[start.id, start], [boundedEnd.id, boundedEnd]]),
      durations, [], [order("before")],
    );
    expect(conflict.exactOrderChecks).toMatchObject({
      kind: "contradiction",
      conflicts: [{ constraintId: id("order") }],
    });
    const wider: MomentEntity<Temporal.PlainDate> = {
      ...boundedEnd,
      specifications: [{
        kind: "bounded",
        id: id("wider-range"),
        range: {
          minimum: { kind: "value", value: Temporal.PlainDate.from("2020-01-31"), inclusive: false },
          maximum: { kind: "value", value: Temporal.PlainDate.from("2020-02-03"), inclusive: false },
        },
        provenance: authored,
      }, boundedEnd.specifications[1]!],
    };
    const unresolved = analyzeCalendarMomentModel(
      new Map([[start.id, start], [wider.id, wider]]), durations, [], [],
    );
    expect(unresolved.status).toBe("unresolved");
    expect(unresolved.exactOrderChecks.kind).toBe("unresolved");
  });

  it("preserves bounded results without treating them as exact ordering values", () => {
    const bounded: BoundedCalendarDuration = {
      kind: "duration",
      id: duration.id,
      name: "Five to ten days",
      bounds: {
        minimum: {
          expression: { components: [{ unit: "days", value: 5 }] },
          inclusive: true,
        },
        maximum: {
          expression: { components: [{ unit: "days", value: 10 }] },
          inclusive: true,
        },
      },
      provenance: authored,
    };
    const result = analyzeCalendarMomentModel(
      moments, new Map([[bounded.id, bounded]]), [calendarConstraint], [order("after")],
    );
    expect(result.status).toBe("unresolved");
    const resolvedEnd = result.calendar.moments.find((item) => item.moment.id === end.id);
    expect(resolvedEnd?.bounded?.range.lower?.value.toString()).toBe("2020-02-05");
    expect(resolvedEnd?.bounded?.range.upper?.value.toString()).toBe("2020-02-10");
    expect(resolvedEnd?.derived).toBeUndefined();
    expect(result.exactOrderChecks.kind).toBe("unresolved");
    const conflict = analyzeCalendarMomentModel(
      moments, new Map([[bounded.id, bounded]]), [calendarConstraint], [order("before")],
    );
    expect(conflict.status).toBe("contradiction");
    const propagation = conflict.orderRangePropagation;
    expect(propagation.kind).toBe("contradiction");
    if (propagation.kind !== "contradiction") throw new Error("Expected conflict.");
    const conflictAtEnd = propagation.conflicts.find((item) => item.moment.id === end.id);
    expect(conflictAtEnd?.derivedFrom).toEqual([reference("end")]);
    expect(conflictAtEnd?.constraintIds).toEqual([id("calendar"), id("order")]);
  });

  it("uses an independent strict order window to anchor a forward month and day chain", () => {
    const root: MomentEntity<Temporal.PlainDate> = {
      ...reference("root"), name: "Root", specifications: [{
        kind: "unresolved", id: id("root-unknown"), provenance: authored,
      }],
    };
    const before: MomentEntity<Temporal.PlainDate> = {
      ...reference("before"), name: "Before", specifications: [{
        kind: "exact", id: id("before-date"),
        value: Temporal.PlainDate.from("2020-01-30"), provenance: authored,
      }],
    };
    const after: MomentEntity<Temporal.PlainDate> = {
      ...reference("after"), name: "After", specifications: [{
        kind: "exact", id: id("after-date"),
        value: Temporal.PlainDate.from("2020-02-01"), provenance: authored,
      }],
    };
    const middle = { ...end, ...reference("middle") };
    const last = { ...end, ...reference("last") };
    const day: DefinedCalendarDuration = {
      ...duration, id: id("day"), expression: { components: [{ unit: "days", value: 1 }] },
    };
    const first = { ...calendarConstraint, id: id("first"), start: reference("root"), end: reference("middle") };
    const second = {
      ...calendarConstraint, id: id("second"), start: reference("middle"), end: reference("last"),
      duration: { kind: "duration" as const, id: day.id },
    };
    const orders: MomentConstraint[] = [{
      ...order("after"), id: id("root-after"), subject: reference("root"), reference: reference("before"),
    }, {
      ...order("before"), id: id("root-before"), subject: reference("root"), reference: reference("after"),
    }];
    const modelMoments = new Map([before, root, after, middle, last].map((item) => [item.id, item]));
    const modelDurations = new Map([[duration.id, duration], [day.id, day]]);
    const result = analyzeCalendarMomentModel(modelMoments, modelDurations, [first, second], orders);
    const entry = (name: string) => result.calendar.moments.find((item) => item.moment.id === id(name))!;
    expect(result.status).toBe("consistent");
    expect(entry("root").moment).toBe(root);
    expect(root.specifications).toEqual([{ kind: "unresolved", id: id("root-unknown"), provenance: authored }]);
    expect(entry("root").derived?.value.toString()).toBe("2020-01-31");
    const projection = {
      kind: "derived",
      method: "independent-order-projection",
      inputs: [
        { kind: "assertion", id: id("after-date") },
        { kind: "assertion", id: id("before-date") },
        { kind: "constraint", id: id("root-after") },
        { kind: "constraint", id: id("root-before") },
      ],
    };
    expect(entry("root").derived?.provenance).toEqual([projection]);
    expect(entry("middle").derived?.value.toString()).toBe("2020-02-29");
    expect(entry("last").derived?.value.toString()).toBe("2020-03-01");
    expect(entry("last").derived?.provenance).toEqual(expect.arrayContaining([
      projection,
      expect.objectContaining({ inputs: [first.start, first.duration, { kind: "constraint", id: first.id }] }),
      expect.objectContaining({ inputs: [second.start, second.duration, { kind: "constraint", id: second.id }] }),
    ]));
    const conflict = analyzeCalendarMomentModel(modelMoments, modelDurations, [first, second], [
      ...orders, { ...order("before"), id: id("last-before-root"),
        subject: reference("last"), reference: reference("root") },
    ]);
    expect(conflict.status).toBe("contradiction");
    expect(conflict.exactOrderChecks.kind).toBe("contradiction");
  });

  it.each([
    ["2020-01-31", "months", 1],
    ["2020-02-29", "years", 1],
    ["2021-12-31", "weeks", -2],
    ["2024-02-29", "days", -30],
  ] as const)("matches forward calendar arithmetic from the ordered root %s", (value, unit, count) => {
    const anchor = Temporal.PlainDate.from(value);
    const root: MomentEntity<Temporal.PlainDate> = {
      ...reference("root"), name: "Root", specifications: [],
    };
    const bound = (name: string, date: Temporal.PlainDate): MomentEntity<Temporal.PlainDate> => ({
      ...reference(name), name,
      specifications: [{ kind: "exact", id: id(`${name}-date`), value: date, provenance: authored }],
    });
    const before = bound("before", anchor.subtract({ days: 1 }));
    const after = bound("after", anchor.add({ days: 1 }));
    const expression: DefinedCalendarDuration = {
      ...duration, expression: { components: [{ unit, value: count }] },
    };
    const result = analyzeCalendarMomentModel(
      new Map([before, root, after, end].map((moment) => [moment.id, moment])),
      new Map([[expression.id, expression]]),
      [{ ...calendarConstraint, start: reference("root") }],
      [{
        ...order("after"), id: id("root-after"), subject: reference("root"), reference: reference("before"),
      }, {
        ...order("before"), id: id("root-before"), subject: reference("root"), reference: reference("after"),
      }],
    );
    expect(result.status).toBe("consistent");
    expect(result.calendar.moments.find((entry) => entry.moment.id === end.id)
      ?.derived?.value.toString()).toBe(anchor.add({ [unit]: count }).toString());
    expect(root.specifications).toEqual([]);
  });

  it("does not use projected anchors with inconsistent or missing order inputs or calendar cycles", () => {
    const root: MomentEntity<Temporal.PlainDate> = { ...reference("root"), name: "Root", specifications: [] };
    const lower = { ...start, id: id("lower") };
    const upper: MomentEntity<Temporal.PlainDate> = {
      ...start, id: id("upper"), specifications: [{
        kind: "exact", id: id("upper-date"), value: Temporal.PlainDate.from("2020-02-02"), provenance: authored,
      }],
    };
    const rootEdge = { ...calendarConstraint, start: reference("root") };
    const orders: MomentConstraint[] = [{
      ...order("after"), id: id("lower-order"), subject: reference("root"), reference: reference("lower"),
    }, {
      ...order("before"), id: id("upper-order"), subject: reference("root"), reference: reference("upper"),
    }];
    const modelMoments = new Map([lower, root, upper, end].map((item) => [item.id, item]));
    const cases = [
      { edges: [rootEdge], constraints: [...orders, { ...orders[0]!, id: id("missing-order"), reference: reference("missing") }] },
      { edges: [rootEdge], constraints: [...orders, { ...orders[0]!, id: id("contrary"), relation: "before" as const }] },
      { edges: [rootEdge, { ...rootEdge, id: id("reverse"), start: reference("end"), end: reference("root") }], constraints: orders },
    ];
    for (const test of cases) {
      const result = analyzeCalendarMomentModel(modelMoments, durations, test.edges, test.constraints);
      expect(result.status).not.toBe("consistent");
      expect(result.calendar.moments.find((item) => item.moment.id === end.id)?.derived).toBeUndefined();
      expect(result.calendar.moments.find((item) => item.moment.id === root.id)?.derived).toBeUndefined();
    }
    const relativeRoot: MomentEntity<Temporal.PlainDate> = {
      ...root, specifications: [{
        kind: "bounded", id: id("relative-root"), provenance: authored,
        range: { minimum: { kind: "reference", reference: reference("lower"), inclusive: false } },
      }],
    };
    const relative = analyzeCalendarMomentModel(
      new Map([lower, relativeRoot, upper, end].map((item) => [item.id, item])),
      durations, [rootEdge], orders,
    );
    expect(relative.status).toBe("consistent");
    expect(relative.calendar.moments.find((item) => item.moment.id === end.id)
      ?.derived?.value.toString()).toBe("2020-03-01");

    const conflictingRoot: MomentEntity<Temporal.PlainDate> = {
      ...root, specifications: [
        { kind: "exact", id: id("root-a"), value: Temporal.PlainDate.from("2020-02-01"), provenance: authored },
        { kind: "exact", id: id("root-b"), value: Temporal.PlainDate.from("2020-02-02"), provenance: authored },
      ],
    };
    const conflicting = analyzeCalendarMomentModel(
      new Map([lower, conflictingRoot, upper, end].map((item) => [item.id, item])),
      durations, [rootEdge], orders,
    );
    expect(conflicting.status).toBe("contradiction");
    expect(conflicting.calendar.moments.find((item) => item.moment.id === root.id)?.derived).toBeUndefined();

    const unknown: UnresolvedCalendarDuration = {
      kind: "duration", id: id("unknown-duration"), name: "Unknown", unresolved: true, provenance: authored,
    };
    const incomplete = analyzeCalendarMomentModel(modelMoments, new Map<typeof duration.id, DefinedCalendarDuration | UnresolvedCalendarDuration>([
      [duration.id, duration], [unknown.id, unknown],
    ] as const), [
      rootEdge, { ...rootEdge, id: id("unknown-edge"), duration: { kind: "duration", id: unknown.id } },
    ], orders);
    expect(incomplete.status).toBe("unresolved");
    expect(incomplete.calendar.unresolved).toContainEqual({ reason: "unresolved-duration", constraintId: id("unknown-edge") });
    expect(incomplete.calendar.moments.find((item) => item.moment.id === end.id)?.derived).toBeUndefined();

    const missing = analyzeCalendarMomentModel(modelMoments, durations, [
      rootEdge, { ...rootEdge, id: id("missing-edge"), start: reference("absent") },
    ], orders);
    expect(missing.status).toBe("unresolved");
    expect(missing.calendar.unresolved).toContainEqual({
      reason: "missing-moment", momentId: id("absent"), constraintId: id("missing-edge"),
    });
    expect(missing.calendar.moments.find((item) => item.moment.id === end.id)?.derived).toBeUndefined();
  });

  it("does not feed calendar-derived order projections back as anchors", () => {
    const root: MomentEntity<Temporal.PlainDate> = { ...reference("root"), name: "Root", specifications: [] };
    const projected: MomentEntity<Temporal.PlainDate> = { ...reference("projected"), name: "Projected", specifications: [] };
    const modelMoments = new Map([start, root, projected, end].map((item) => [item.id, item]));
    const edges = [
      { ...calendarConstraint, id: id("known-to-projected"), end: reference("projected") },
      { ...calendarConstraint, id: id("root-to-end"), start: reference("root") },
    ];
    const result = analyzeCalendarMomentModel(modelMoments, durations, edges, [{
      ...order("at"), subject: reference("root"), reference: reference("projected"),
    }]);
    expect(result.status).toBe("unresolved");
    expect(result.calendar.moments.find((item) => item.moment.id === projected.id)
      ?.derived?.value.toString()).toBe("2020-02-29");
    expect(result.calendar.moments.find((item) => item.moment.id === root.id)?.derived).toBeUndefined();
    expect(result.calendar.moments.find((item) => item.moment.id === end.id)?.derived).toBeUndefined();
    expect(result.calendar.unresolved).toContainEqual({ reason: "missing-anchor", momentId: root.id });
  });

  it("retains relative assertion constraint IDs in independent root provenance", () => {
    const root: MomentEntity<Temporal.PlainDate> = { ...reference("root"), name: "Root", specifications: [] };
    const lower: MomentEntity<Temporal.PlainDate> = {
      ...start, id: id("lower"), specifications: [start.specifications[0]!, {
        kind: "bounded", id: id("lower-before-root"), provenance: authored,
        range: { maximum: { kind: "reference", reference: reference("root"), inclusive: false } },
      }],
    };
    const upper: MomentEntity<Temporal.PlainDate> = {
      ...start, id: id("upper"), specifications: [{
        kind: "exact", id: id("upper-date"), value: Temporal.PlainDate.from("2020-02-02"), provenance: authored,
      }],
    };
    const result = analyzeCalendarMomentModel(
      new Map([lower, root, upper, end].map((item) => [item.id, item])),
      durations, [{ ...calendarConstraint, start: reference("root") }],
      [{ ...order("before"), id: id("root-before-upper"), subject: reference("root"), reference: reference("upper") }],
    );
    expect(result.status).toBe("consistent");
    const derived = result.calendar.moments.find((item) => item.moment.id === root.id)?.derived;
    expect(derived?.value.toString()).toBe("2020-02-01");
    expect(derived?.provenance[0]?.inputs).toEqual(expect.arrayContaining([
      { kind: "assertion", id: id("start-date") },
      { kind: "assertion", id: id("upper-date") },
      { kind: "constraint", id: id("lower-before-root") },
      { kind: "constraint", id: id("root-before-upper") },
    ]));
  });

  it("resolves an inline Moment duration from a position established by order constraints", () => {
    const anchor = start;
    const event: MomentEntity<Temporal.PlainDate> = {
      ...reference("event"), name: "Event", specifications: [],
      duration: {
        kind: "exact", expression: { components: [{ unit: "days", value: 2 }] }, provenance: authored,
      },
    };
    const constraint: MomentConstraint = {
      id: id("event-at-anchor"), subject: reference("event"), relation: "at",
      reference: reference("start"), provenance: authored,
    };
    const result = analyzeCalendarMomentModel(
      new Map([anchor, event].map((item) => [item.id, item])),
      new Map(), [], [constraint],
    );
    expect(result.status).toBe("consistent");
    const projected = result.calendar.moments.find((item) => item.moment.id === event.id)?.duration;
    expect(projected?.kind).toBe("exact");
    if (projected?.kind !== "exact") throw new Error("Expected an exact duration range.");
    expect(projected.range.lower?.value.toString()).toBe("2020-02-02");
    expect(projected.range.upper?.value.toString()).toBe("2020-02-02");
  });

  it("clears a superseded duration overflow after order constraints narrow its start", () => {
    const position: TemporalSpecification<Temporal.PlainDate, "moment"> = {
      kind: "bounded", id: id("near-date-limit"), provenance: authored,
      range: {
        minimum: { kind: "value", value: Temporal.PlainDate.from("+275760-09-11"), inclusive: true },
        maximum: { kind: "value", value: Temporal.PlainDate.from("+275760-09-13"), inclusive: true },
      },
    };
    const event: MomentEntity<Temporal.PlainDate> = {
      ...reference("near-limit-event"), name: "Event", specifications: [position],
      duration: { kind: "exact", expression: { components: [{ unit: "days", value: 2 }] }, provenance: authored },
    };
    const anchor: MomentEntity<Temporal.PlainDate> = {
      ...reference("near-limit-anchor"), name: "Anchor",
      specifications: [{ kind: "exact", id: id("near-limit-date"), value: Temporal.PlainDate.from("+275760-09-11"), provenance: authored }],
    };
    const result = analyzeCalendarMomentModel(
      new Map([[event.id, event], [anchor.id, anchor]]), new Map(), [], [{
        id: id("event-at-limit-anchor"), subject: reference("near-limit-event"), relation: "at",
        reference: reference("near-limit-anchor"), provenance: authored,
      }],
    );
    expect(result.calendar.status).toBe("consistent");
    const projected = result.calendar.moments.find((item) => item.moment.id === event.id)?.duration;
    expect(projected?.kind).toBe("exact");
    if (projected?.kind !== "exact") throw new Error("Expected the narrowed Moment duration.");
    expect(projected.range.lower?.value.toString()).toBe("+275760-09-13");
    expect(result.calendar.unresolved).not.toContainEqual(expect.objectContaining({
      reason: "unsupported-evaluation", momentId: event.id,
    }));
  });

  it("resolves exact and bounded Moment offsets bidirectionally without a Duration entity", () => {
    const a = reference("offset-a");
    const b = reference("offset-b");
    const offset = (kind: "exact" | "bounded", units: "days" | "weeks", values: number[]): NonNullable<MomentConstraint["offset"]> => kind === "exact"
      ? { kind, expression: { components: [{ unit: units, value: values[0]! }] }, provenance: authored }
      : { kind, bounds: {
          minimum: { expression: { components: [{ unit: units, value: values[0]! }] }, inclusive: true },
          maximum: { expression: { components: [{ unit: units, value: values[1]! }] }, inclusive: true },
        }, provenance: authored };
    const before = (subject: MomentEntity<Temporal.PlainDate>, referenceMoment: MomentEntity<Temporal.PlainDate>, relation: MomentConstraint["relation"], value: NonNullable<MomentConstraint["offset"]>) => analyzeCalendarMomentModel(
      new Map([subject, referenceMoment].map((item) => [item.id, item])),
      new Map(), [], [{ id: id(`offset-${relation}-${subject.id}`), subject: { ...reference(subject.id), kind: "moment" }, relation, reference: { ...reference(referenceMoment.id), kind: "moment" }, offset: value, provenance: authored }],
    );
    const unspecified = (name: string): MomentEntity<Temporal.PlainDate> => ({ ...reference(name), name, specifications: [] });
    const exact = (name: string, value: string): MomentEntity<Temporal.PlainDate> => ({
      ...reference(name), name, specifications: [{ kind: "exact", id: id(`${name}-date`), value: Temporal.PlainDate.from(value), provenance: authored }],
    });

    const earlierFromLater = before(unspecified("offset-b"), exact("offset-a", "2020-03-01"), "before", offset("exact", "weeks", [3]));
    expect(earlierFromLater.status).toBe("consistent");
    expect(earlierFromLater.calendar.moments.find((item) => item.moment.id === b.id)?.derived?.value.toString()).toBe("2020-02-09");

    const laterFromEarlier = before(exact("offset-b", "2020-02-09"), unspecified("offset-a"), "before", offset("exact", "weeks", [3]));
    expect(laterFromEarlier.calendar.moments.find((item) => item.moment.id === a.id)?.derived?.value.toString()).toBe("2020-03-01");

    const boundedEarlier = before(unspecified("offset-b"), exact("offset-a", "2020-03-01"), "before", offset("bounded", "days", [1, 6]));
    expect(boundedEarlier.calendar.moments.find((item) => item.moment.id === b.id)?.bounded?.range).toEqual({
      lower: { value: Temporal.PlainDate.from("2020-02-24"), inclusive: true },
      upper: { value: Temporal.PlainDate.from("2020-02-29"), inclusive: true },
    });

    const unresolved = before(unspecified("offset-b"), unspecified("offset-a"), "before", offset("exact", "days", [1]));
    expect(unresolved.status).toBe("unresolved");
    expect(unresolved.calendar.moments.every((item) => item.derived === undefined)).toBe(true);
  });
});
