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
