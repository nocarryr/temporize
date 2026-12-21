import { describe, expect, it } from "vitest";
import type { Doc } from "../../../convex/_generated/dataModel";
import {
  describeMoment,
  projectWorkspace,
  selectionKey,
  type WorkspaceSelection,
} from "./workspaceModel";

const moment = (
  id: string,
  createdAt = 1,
  name = id,
  specifications?: Doc<"moments">["specifications"],
) => ({
  _id: id,
  entityId: id,
  name,
  specifications,
  createdAt,
}) as Doc<"moments">;
const duration = (id: string, createdAt = 1, name = id) => ({
  _id: id,
  entityId: id,
  name,
  unresolved: true,
  createdAt,
}) as Doc<"durations">;
const order = (
  id: string,
  subjectEntityId: string,
  referenceEntityId: string,
  createdAt = 1,
) => ({
  _id: `${id}-document`,
  constraintId: id,
  subjectEntityId,
  referenceEntityId,
  relation: "after",
  createdAt,
}) as Doc<"momentConstraints">;
const durationConstraint = (
  id: string,
  startEntityId: string,
  endEntityId: string,
  durationEntityId = "d",
  createdAt = 1,
) => ({
  _id: `${id}-document`,
  constraintId: id,
  startEntityId,
  endEntityId,
  durationEntityId,
  createdAt,
}) as Doc<"durationConstraints">;
const reference = (id: string, inclusive: boolean) => ({
  kind: "reference" as const,
  reference: { kind: "moment" as const, id },
  inclusive,
});

const emptyInput = {
  moments: [],
  durations: [],
  orders: [],
  durationConstraints: [],
  momentStatus: "Exhausted",
  durationStatus: "Exhausted",
  orderStatus: "Exhausted",
  durationConstraintStatus: "Exhausted",
};

describe("workspace model", () => {
  it("projects inline Moment duration and its resolved end into the workspace summary", () => {
    const event = {
      ...moment("event", 1, "Event", [{ id: "start", kind: "exact", value: "2020-01-01", provenance: { kind: "authored" } }]),
      duration: {
        kind: "bounded" as const,
        bounds: {
          minimum: { expression: { components: [{ unit: "days" as const, value: 1 }] }, inclusive: true },
          maximum: { expression: { components: [{ unit: "days" as const, value: 6 }] }, inclusive: true },
        },
        provenance: { kind: "authored" as const },
      },
    } as Doc<"moments">;
    const projected = projectWorkspace({
      ...emptyInput,
      moments: [event],
      momentResolutions: new Map([["event", {
        state: "specified" as const,
        date: "2020-01-01",
        durationEnd: { kind: "bounded" as const, range: "Calculated feasible range: on or after 2020-01-02; on or before 2020-01-07" },
      }]]),
    });
    expect(projected.items[0]?.summary).toBe("2020-01-01; Duration: At least 1 day; At most 6 days; End: Calculated feasible range: on or after 2020-01-02; on or before 2020-01-07");
  });

  it("describes authored, derived, conditional, and unresolved Moment dates", () => {
    const exact = moment("exact", 1, "Exact", [{
      id: "exact-assertion",
      kind: "exact",
      value: "2020-01-02",
      provenance: { kind: "authored" },
    }]);
    const unresolved = moment("unresolved");

    expect(describeMoment(exact, {
      state: "derived",
      date: "2020-01-03",
      conditional: true,
    })).toBe("2020-01-02");
    expect(describeMoment(unresolved, {
      state: "derived",
      date: "2020-01-03",
    })).toBe("Derived: 2020-01-03");
    expect(describeMoment(unresolved, {
      state: "derived",
      date: "2020-01-03",
      conditional: true,
    })).toBe("Derived: 2020-01-03 (conditional)");
    expect(describeMoment(unresolved)).toBe("Unresolved");
    expect(describeMoment(unresolved, {
      state: "derived",
      range: "Calculated feasible range: after 2020-01-01",
    })).toBe("Unresolved");
  });

  it("projects Moment resolutions into sidebar and graph summaries", () => {
    const exact = moment("exact", 1, "Exact", [{
      id: "exact-assertion",
      kind: "exact",
      value: "2020-01-02",
      provenance: { kind: "authored" },
    }]);
    const derived = moment("derived", 2, "Derived");
    const projected = projectWorkspace({
      ...emptyInput,
      moments: [exact, derived],
      momentResolutions: new Map([
        ["derived", { state: "derived", date: "2020-01-03" }],
        ["exact", { state: "derived", date: "2020-01-04" }],
      ]),
    });

    expect(projected.items.map((item) => item.summary)).toEqual([
      "2020-01-02",
      "Derived: 2020-01-03",
    ]);
    expect(projected.nodes.map((node) => node.subtitle)).toEqual([
      "Moment · Derived: 2020-01-03",
      "Moment · 2020-01-02",
    ]);
  });

  it("uses typed stable keys that cannot collide across selection kinds or bound sides", () => {
    const selections: WorkspaceSelection[] = [
      { kind: "moment", id: "same" as Doc<"moments">["_id"] },
      { kind: "duration", id: "same" as Doc<"durations">["_id"] },
      { kind: "order", id: "same" as Doc<"momentConstraints">["_id"] },
      { kind: "duration-relationship", id: "same" as Doc<"durationConstraints">["_id"] },
      { kind: "bound", momentId: "same" as Doc<"moments">["_id"], assertionId: "a", side: "minimum" },
      { kind: "bound", momentId: "same" as Doc<"moments">["_id"], assertionId: "a", side: "maximum" },
    ];
    expect(new Set(selections.map(selectionKey)).size).toBe(selections.length);
    expect(selectionKey(selections[0]!)).toBe(selectionKey(selections[0]!));
  });

  it("disambiguates duplicate entity and relationship names and sorts stable ties", () => {
    const moments = [moment("b", 2, "Same"), moment("a", 2, "Same")];
    const projected = projectWorkspace({
      ...emptyInput,
      moments,
      durations: [duration("d", 2, "Delay")],
      orders: [
        order("first", "a", "b", 2),
        order("second", "a", "b", 2),
      ],
      durationConstraints: [
        durationConstraint("edge-one", "a", "b", "d", 2),
        durationConstraint("edge-two", "a", "b", "d", 2),
      ],
    });

    expect(projected.items.filter((item) => item.typeLabel === "Moment").map((item) => item.name))
      .toEqual(["Same (a)", "Same (b)"]);
    expect(projected.items.filter((item) => item.typeLabel === "Order relationship").map((item) => item.name))
      .toEqual([
        "Same (a) is after Same (b) (first)",
        "Same (a) is after Same (b) (second)",
      ]);
    expect(projected.items
      .filter((item) => item.typeLabel === "Duration relationship")
      .map((item) => item.name))
      .toEqual([
        "Same (a) + Delay = Same (b) (edge-one)",
        "Same (a) + Delay = Same (b) (edge-two)",
      ]);
    expect(projected.items.map((item) => item.createdAt)).toEqual(
      projected.items.map((item) => item.createdAt).sort((a, b) => a - b),
    );
  });

  it("projects both reference-bound sides with owner time and missing endpoint placeholders", () => {
    const projected = projectWorkspace({
      ...emptyInput,
      moments: [moment("owner", 7, "Owner", [{
        id: "assertion",
        kind: "bounded",
        provenance: { kind: "authored" },
        range: {
          minimum: {
            ...reference("earlier", false),
            offset: { kind: "exact", expression: { components: [{ unit: "days", value: 3 }] }, provenance: { kind: "authored" } },
          },
          maximum: reference("later", true),
        },
      }])],
    });

    const bounds = projected.items.filter((item) => item.selection.kind === "bound");
    expect(bounds.map((item) => [item.name, item.createdAt])).toEqual([
      ["Maximum bound for Owner", 7],
      ["Minimum bound for Owner", 7],
    ]);
    expect(bounds.map((item) => item.summary)).toEqual([
      "Owner is on or before Moment missing (later) (inclusive)",
      "Owner is after Moment missing (earlier) (exclusive) by 3 days",
    ]);
    expect(projected.nodes.filter((node) => node.kind === "missing").map((node) => node.label))
      .toEqual(["Moment missing (earlier)", "Moment missing (later)"]);
    expect(projected.links.filter((link) => link.label.endsWith("reference"))).toHaveLength(2);
  });

  it("distinguishes unloaded endpoints from missing endpoints by entity stream status", () => {
    const incomplete = projectWorkspace({
      ...emptyInput,
      moments: [moment("a")],
      orders: [order("order", "a", "unknown")],
      durationConstraints: [durationConstraint("edge", "unknown", "a", "unknown-duration")],
      momentStatus: "LoadingMore",
      durationStatus: "CanLoadMore",
    });
    expect(incomplete.nodes.filter((node) => node.kind === "missing").map((node) => node.label))
      .toEqual([
        "Duration not loaded (or missing) (unknown-duration)",
        "Moment not loaded (or missing) (unknown)",
      ]);

    const complete = projectWorkspace({
      ...emptyInput,
      momentStatus: "Exhausted",
      durationStatus: "Exhausted",
      moments: [moment("a")],
      durations: [],
      orders: [order("order", "a", "unknown")],
      durationConstraints: [durationConstraint("edge", "unknown", "a", "unknown-duration")],
    });
    expect(complete.nodes.filter((node) => node.kind === "missing").map((node) => node.label))
      .toEqual(["Duration missing (unknown-duration)", "Moment missing (unknown)"]);
  });

  it("preserves self links, duplicate relationships, and every participant role", () => {
    const projected = projectWorkspace({
      ...emptyInput,
      moments: [moment("same")],
      durations: [duration("d")],
      orders: [order("first", "same", "same"), order("second", "same", "same")],
      durationConstraints: [
        durationConstraint("edge-one", "same", "same", "d"),
        durationConstraint("edge-two", "same", "same", "d"),
      ],
    });

    expect(projected.links).toHaveLength(10);
    expect(projected.links.filter((link) => link.label === "subject")).toHaveLength(2);
    expect(projected.links.filter((link) => link.label === "reference")).toHaveLength(2);
    expect(projected.links.filter((link) => link.label === "start")).toHaveLength(2);
    expect(projected.links.filter((link) => link.label === "end")).toHaveLength(2);
    expect(projected.links.filter((link) => link.label === "duration")).toHaveLength(2);
    expect(new Set(projected.links.map((link) => link.id)).size).toBe(projected.links.length);
  });
});
