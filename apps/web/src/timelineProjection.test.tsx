import { buildCanonicalTemporalModel } from "@temporize/engine";
import { describe, expect, it } from "vitest";
import type { Doc } from "../../../convex/_generated/dataModel";
import { projectTimeline } from "./timelineProjection";

const scope = { ownerId: "owner", projectId: "project", timelineId: "timeline" };
const moment = (id: string, value?: string) => ({
  ...scope,
  _id: id,
  entityId: id,
  name: id.toUpperCase(),
  ...(value === undefined
    ? { specifications: [] }
    : { assertionId: `assertion-${id}`, date: value }),
}) as Doc<"moments">;
const duration = {
  ...scope,
  _id: "duration",
  entityId: "duration",
  name: "One day",
  components: [{ unit: "days", value: 1 }],
  provenance: { kind: "authored" },
} as Doc<"durations">;
const durationEdge = (id: string, start: string, end: string) => ({
  ...scope,
  _id: id,
  constraintId: id,
  startEntityId: start,
  endEntityId: end,
  durationEntityId: "duration",
  provenance: { kind: "authored" },
}) as Doc<"durationConstraints">;

describe("canonical timeline presentation", () => {
  it.each([
    {
      name: "finite",
      range: {
        minimum: { kind: "value", value: "2020-01-02", inclusive: false },
        maximum: { kind: "value", value: "2020-01-07", inclusive: true },
      },
      expected:
        "Calculated bounds: after 2020-01-02; on or before 2020-01-07 " +
        "(dates within these bounds may not all be attainable)",
    },
    {
      name: "unbounded",
      range: {
        maximum: { kind: "value", value: "2020-01-07", inclusive: false },
      },
      expected:
        "Calculated bounds: before 2020-01-07 " +
        "(dates within these bounds may not all be attainable)",
    },
  ])("projects $name calculated bounds for a bounded Moment", ({ range, expected }) => {
    const bounded = {
      ...moment("bounded"),
      specifications: [{
        id: "bounded-date",
        kind: "bounded",
        range,
        provenance: { kind: "authored" },
      }],
    } as Doc<"moments">;
    const model = buildCanonicalTemporalModel({
      moments: [bounded],
      momentConstraints: [],
      durations: [],
      durationConstraints: [],
    });

    expect(projectTimeline(model).get("bounded")).toEqual({
      state: "specified",
      range: expected,
    });
  });

  it.each([
    {
      name: "finite",
      bounds: {
        minimum: {
          expression: { components: [{ unit: "days", value: 1 }] },
          inclusive: true,
        },
        maximum: {
          expression: { components: [{ unit: "days", value: 3 }] },
          inclusive: false,
        },
      },
      expected:
        "Calculated bounds: on or after 2020-01-02; before 2020-01-04 " +
        "(dates within these bounds may not all be attainable)",
    },
    {
      name: "unbounded",
      bounds: {
        minimum: {
          expression: { components: [{ unit: "days", value: 1 }] },
          inclusive: false,
        },
      },
      expected:
        "Calculated bounds: after 2020-01-02 " +
        "(dates within these bounds may not all be attainable)",
    },
  ])("projects $name calculated bounds for an inline span", ({ bounds, expected }) => {
    const event = {
      ...moment("event", "2020-01-01"),
      specifications: [{
        id: "event-date",
        kind: "exact",
        value: "2020-01-01",
        provenance: { kind: "authored" },
      }],
      duration: {
        kind: "bounded",
        bounds,
        provenance: { kind: "authored" },
      },
    } as Doc<"moments">;
    const model = buildCanonicalTemporalModel({
      moments: [event],
      momentConstraints: [],
      durations: [],
      durationConstraints: [],
    });

    expect(projectTimeline(model).get("event")).toEqual({
      state: "specified",
      date: "2020-01-01",
      durationEnd: {
        kind: "bounded",
        range: expected,
      },
    });
  });

  it("derives calendar dates from an order-constrained root", () => {
    const orders = [
      { constraintId: "lower", subjectEntityId: "root", referenceEntityId: "before", relation: "after" },
      { constraintId: "upper", subjectEntityId: "root", referenceEntityId: "after", relation: "before" },
    ].map((order) => ({
      ...scope,
      ...order,
      _id: order.constraintId,
      provenance: { kind: "authored" },
    }) as Doc<"momentConstraints">);
    const month = { ...duration, components: [{ unit: "months", value: 1 }] } as Doc<"durations">;
    const model = buildCanonicalTemporalModel({
      moments: [moment("before", "2020-01-30"), moment("after", "2020-02-01"), moment("root"), moment("end")],
      momentConstraints: orders,
      durations: [month],
      durationConstraints: [durationEdge("edge", "root", "end")],
    });
    const result = projectTimeline(model);

    expect(result.get("root")).toMatchObject({ state: "derived", date: "2020-01-31" });
    expect(result.get("end")).toMatchObject({ state: "derived", date: "2020-02-29" });
  });

  it("keeps singleton envelopes bounded for Moments and inline spans", () => {
    const event = {
      ...moment("event", "2020-01-31"),
      duration: {
        kind: "bounded",
        bounds: {
          minimum: { expression: { components: [{ unit: "days", value: 0 }] }, inclusive: true },
          maximum: { expression: { components: [{ unit: "days", value: 0 }] }, inclusive: true },
        },
        provenance: { kind: "authored" },
      },
    } as Doc<"moments">;
    const window = {
      ...scope,
      _id: "duration",
      entityId: "duration",
      name: "Month window",
      provenance: { kind: "authored" },
      bounds: {
        minimum: { expression: { components: [{ unit: "months", value: 1 }] }, inclusive: true },
        maximum: { expression: { components: [{ unit: "months", value: 2 }] }, inclusive: true },
      },
    } as Doc<"durations">;
    const model = buildCanonicalTemporalModel({
      moments: [event, moment("end"), moment("anchor", "2020-03-01")],
      durations: [window],
      durationConstraints: [durationEdge("edge", "event", "end")],
      momentConstraints: [{
        ...scope, _id: "order", constraintId: "order", subjectEntityId: "end",
        referenceEntityId: "anchor", relation: "at", provenance: { kind: "authored" },
      } as Doc<"momentConstraints">],
    });
    const projection = projectTimeline(model);
    expect(model.moments.find((entry) => entry.id === "end")?.interpretation.status).toBe("bounded");
    expect(projection.get("end")).toEqual({
      state: "derived",
      range: "Calculated bounds: on or after 2020-03-01; on or before 2020-03-01 " +
        "(dates within these bounds may not all be attainable)",
    });
    expect(projection.get("event")?.durationEnd).toEqual({
      kind: "bounded",
      range: "Calculated bounds: on or after 2020-01-31; on or before 2020-01-31 " +
        "(dates within these bounds may not all be attainable)",
    });
  });

  it("does not invent an anchor for an unresolved Duration relationship", () => {
    const unresolvedDuration = {
      ...scope,
      _id: "duration",
      entityId: "duration",
      name: "One day",
      unresolved: true,
      provenance: { kind: "authored" },
    } as Doc<"durations">;
    const model = buildCanonicalTemporalModel({
      moments: [moment("a", "2020-01-01"), moment("b")],
      momentConstraints: [],
      durations: [unresolvedDuration],
      durationConstraints: [durationEdge("ab", "a", "b")],
    });
    const result = projectTimeline(model);

    expect(model.status).toEqual({
      completeness: "partial",
      consistency: "undetermined",
      resolution: "partially-resolved",
    });
    expect(result.get("b")).toMatchObject({ state: "unresolved" });
    expect(result.get("b")?.range).toBeUndefined();
  });

  it("keeps a canonical contradiction distinct from an unresolved Moment", () => {
    const model = buildCanonicalTemporalModel({
      moments: [moment("later", "2020-01-02"), moment("earlier", "2020-01-01")],
      momentConstraints: [{
        ...scope,
        _id: "order",
        constraintId: "order",
        subjectEntityId: "later",
        referenceEntityId: "earlier",
        relation: "before",
        provenance: { kind: "authored" },
      } as Doc<"momentConstraints">],
      durations: [],
      durationConstraints: [],
    });

    expect(projectTimeline(model).get("later")).toEqual({ state: "contradiction" });
  });
});
