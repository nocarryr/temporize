import { Temporal } from "@js-temporal/polyfill";
import {
  parseEntityId,
  type BoundedCalendarDuration,
  type CalendarDurationConstraint,
  type DefinedCalendarDuration,
  type MomentConstraint,
  type MomentEntity,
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
const moments = new Map([[start.id, start], [end.id, end]]);
const durations = new Map([[duration.id, duration]]);

describe("analyzeCalendarMomentModel", () => {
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
    expect(withCalendarDependency.status).toBe("unresolved");
    expect(withCalendarDependency.calendar.unresolved).toContainEqual({
      reason: "missing-anchor", momentId: middle.id,
    });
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
});
