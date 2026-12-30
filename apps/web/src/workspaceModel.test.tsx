import { buildCanonicalTemporalModel } from "@temporize/engine";
import type {
  DurationConstraintDocument,
  DurationDocument,
  MomentConstraintDocument,
  MomentDocument,
} from "@temporize/persistence";
import type { Id } from "../../../convex/_generated/dataModel";
import { describe, expect, it } from "vitest";
import {
  projectWorkspace,
  selectionKey,
  type WorkspaceSelection,
} from "./workspaceModel";
import { momentResolutionLabel } from "./momentDisplay";
import { compareSidebarChronological } from "./workspaceOrdering";

const authored = { kind: "authored" } as const;
const fakeId = <
  TableName extends
    | "users"
    | "projects"
    | "timelines"
    | "moments"
    | "durations"
    | "momentConstraints"
    | "durationConstraints",
>(value: string): Id<TableName> => value as Id<TableName>;
const ownership = {
  ownerId: fakeId<"users">("owner"),
  projectId: fakeId<"projects">("project"),
  timelineId: fakeId<"timelines">("timeline"),
  createdAt: 1,
  updatedAt: 1,
};

function moment(
  entityId: string,
  createdAt = 1,
  name = entityId,
  specifications: MomentDocument["specifications"] = [],
  fields: Partial<Pick<MomentDocument, "date" | "duration">> = {},
): MomentDocument {
  return {
    _id: fakeId<"moments">(`${entityId}-document`),
    _creationTime: createdAt,
    ...ownership,
    entityId,
    name,
    specifications,
    createdAt,
    updatedAt: createdAt,
    ...fields,
  };
}

function duration(entityId: string, createdAt = 1, name = entityId): DurationDocument {
  return {
    _id: fakeId<"durations">(`${entityId}-document`),
    _creationTime: createdAt,
    ...ownership,
    entityId,
    name,
    provenance: authored,
    unresolved: true,
    createdAt,
    updatedAt: createdAt,
  };
}

function exactDuration(
  entityId: string,
  value: number,
  unit: "years" | "months" | "weeks" | "days",
): DurationDocument {
  return {
    _id: fakeId<"durations">(`${entityId}-document`),
    _creationTime: 1,
    ...ownership,
    entityId,
    name: entityId,
    provenance: authored,
    components: [{ unit, value }],
    createdAt: 1,
    updatedAt: 1,
  };
}

function order(
  id: string,
  subjectEntityId: string,
  referenceEntityId: string,
  createdAt = 1,
): MomentConstraintDocument {
  return {
    _id: fakeId<"momentConstraints">(`${id}-document`),
    _creationTime: createdAt,
    ...ownership,
    constraintId: id,
    subjectEntityId,
    referenceEntityId,
    relation: "after",
    provenance: authored,
    createdAt,
    updatedAt: createdAt,
  };
}

function durationConstraint(
  id: string,
  startEntityId: string,
  endEntityId: string,
  durationEntityId = "d",
  createdAt = 1,
): DurationConstraintDocument {
  return {
    _id: fakeId<"durationConstraints">(`${id}-document`),
    _creationTime: createdAt,
    ...ownership,
    constraintId: id,
    startEntityId,
    endEntityId,
    durationEntityId,
    provenance: authored,
    createdAt,
    updatedAt: createdAt,
  };
}

const reference = (id: string, inclusive: boolean) => ({
  kind: "reference" as const,
  reference: { kind: "moment" as const, id },
  inclusive,
});

function model(input: {
  moments?: readonly MomentDocument[];
  durations?: readonly DurationDocument[];
  momentConstraints?: readonly MomentConstraintDocument[];
  durationConstraints?: readonly DurationConstraintDocument[];
} = {}) {
  return buildCanonicalTemporalModel({
    moments: input.moments ?? [],
    durations: input.durations ?? [],
    momentConstraints: input.momentConstraints ?? [],
    durationConstraints: input.durationConstraints ?? [],
  });
}

describe("workspace model", () => {
  it("projects inline Moment duration and its resolved end into the workspace summary", () => {
    const event = moment("event", 1, "Event", [{
      id: "start",
      kind: "exact",
      value: "2020-01-01",
      provenance: authored,
    }], {
      duration: {
        kind: "bounded",
        bounds: {
          minimum: { expression: { components: [{ unit: "days", value: 1 }] }, inclusive: true },
          maximum: { expression: { components: [{ unit: "days", value: 6 }] }, inclusive: true },
        },
        provenance: authored,
      },
    });
    const projected = projectWorkspace({
      model: model({ moments: [event] }),
      momentResolutions: new Map([["event", {
        state: "specified",
        date: "2020-01-01",
        durationEnd: {
          kind: "bounded",
          range: "Calculated bounds: on or after 2020-01-02; on or before 2020-01-07 (dates within these bounds may not all be attainable)",
        },
      }]]),
    });
    expect(projected.items[0]?.summary).toBe(
      "2020-01-01; Duration: At least 1 day; At most 6 days; End: Calculated bounds: on or after 2020-01-02; on or before 2020-01-07 (dates within these bounds may not all be attainable)",
    );
  });

  it("projects unresolved, bounded, and contradictory Moment evidence", () => {
    const canonical = model({ moments: [moment("unresolved")] });

    expect(projectWorkspace({ model: canonical }).items[0]?.summary)
      .toBe("Unresolved");
    expect(projectWorkspace({
      model: canonical,
      momentResolutions: new Map([["unresolved", {
        state: "derived",
        range: "Calculated bounds: after 2020-01-01 (dates within these bounds may not all be attainable)",
      }]]),
    }).items[0]?.summary).toBe("Unresolved");
    expect(projectWorkspace({
      model: canonical,
      momentResolutions: new Map([["unresolved", { state: "contradiction" }]]),
    }).items[0]?.summary).toBe("Contradiction");
  });

  it("presents exact and ranged Moment resolution labels", () => {
    const unresolved = moment("unresolved");

    expect(momentResolutionLabel(unresolved, {
      state: "derived",
      date: "2020-01-03",
    })).toBe("Derived, 2020-01-03");
    expect(momentResolutionLabel(unresolved, {
      state: "derived",
      range: "Calculated bounds: after 2020-01-01 (dates within these bounds may not all be attainable)",
    })).toBe("Derived, Calculated bounds: after 2020-01-01 (dates within these bounds may not all be attainable)");
    expect(momentResolutionLabel(unresolved, {
      state: "specified",
      date: "2020-01-03",
    })).toBe("Specified, 2020-01-03");
  });

  it("projects Moment resolutions into sidebar and graph summaries", () => {
    const exact = moment("exact", 1, "Exact", [{
      id: "exact-assertion",
      kind: "exact",
      value: "2020-01-02",
      provenance: authored,
    }]);
    const derived = moment("derived", 2, "Derived");
    const projected = projectWorkspace({
      model: model({ moments: [exact, derived] }),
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

  it("uses canonical interpretations without requiring a separate resolution", () => {
    const start = moment("start", 1, "Start", [{
      id: "start-date",
      kind: "exact",
      value: "2020-01-01",
      provenance: authored,
    }]);
    const end = moment("end", 2, "End");
    const projected = projectWorkspace({
      model: model({
        moments: [start, end],
        durations: [exactDuration("delay", 3, "days")],
        durationConstraints: [durationConstraint("span", "start", "end", "delay")],
      }),
    });

    expect(projected.items.find((item) => item.name === "End")?.summary)
      .toBe("Derived: 2020-01-04");
    expect(projected.items.find((item) => item.name === "End")?.chronologicalDate)
      .toBe("2020-01-04");
  });

  it("projects sidebar dates only from canonical exact interpretations", () => {
    const specified = moment("specified", 1, "Specified", [{
      id: "specified-date",
      kind: "exact",
      value: "2020-01-01",
      provenance: authored,
    }]);
    const derived = moment("derived", 2, "Derived");
    const bounded = moment("bounded", 3, "Bounded", [{
      id: "bounded-date",
      kind: "bounded",
      range: {
        minimum: { kind: "value", value: "2020-01-01", inclusive: true },
        maximum: { kind: "value", value: "2020-01-10", inclusive: true },
      },
      provenance: authored,
    }]);
    const unresolved = moment("unresolved", 4, "Unresolved");
    const contradictory = moment("contradictory", 5, "Contradictory");
    const canonical = model({
      moments: [specified, derived, bounded, unresolved, contradictory],
      durations: [exactDuration("delay", 3, "days")],
      durationConstraints: [durationConstraint("derived-span", "specified", "derived", "delay")],
      momentConstraints: [
        order("self-contradiction", "contradictory", "contradictory"),
        order("missing-target", "specified", "missing"),
      ],
    });

    const projection = projectWorkspace({
      model: canonical,
      momentResolutions: new Map([
        ["bounded", { state: "derived", date: "1999-01-01" }],
        ["unresolved", { state: "derived", date: "1998-01-01" }],
        ["contradictory", { state: "specified", date: "1997-01-01" }],
      ]),
    });
    const sidebarDate = (name: string) =>
      projection.items.find((item) => item.name === name)?.sidebarChronologicalDate?.toString();

    expect(canonical.status.completeness).toBe("partial");
    expect(sidebarDate("Specified")).toBe("2020-01-01");
    expect(sidebarDate("Derived")).toBe("2020-01-04");
    expect(sidebarDate("Bounded")).toBeUndefined();
    expect(sidebarDate("Unresolved")).toBeUndefined();
    expect(sidebarDate("Contradictory")).toBeUndefined();
  });

  it("projects relationship dates from resolved exact participants and bound owners", () => {
    const projected = projectWorkspace({
      model: model({
        moments: [
          moment("early", 1, "Early", [{
            id: "early-date",
            kind: "exact",
            value: "2020-01-05",
            provenance: authored,
          }]),
          moment("late", 2, "Late", [{
            id: "late-date",
            kind: "exact",
            value: "2020-01-09",
            provenance: authored,
          }]),
          moment("owner", 3, "Owner", [{
            id: "owner-date",
            kind: "exact",
            value: "2020-01-07",
            provenance: authored,
          }, {
            id: "owner-bound",
            kind: "bounded",
            range: {
              minimum: reference("missing", true),
            },
            provenance: authored,
          }]),
          moment("unknown", 4, "Unknown"),
        ],
        durations: [duration("standalone")],
        momentConstraints: [
          order("known-order", "late", "early"),
          order("partly-missing", "late", "missing"),
          order("non-exact", "late", "unknown"),
        ],
        durationConstraints: [
          durationConstraint("known-edge", "late", "early", "standalone"),
          durationConstraint("missing-edge", "missing", "late", "standalone"),
        ],
      }),
    });
    const sidebarDate = (typeLabel: string, namePart: string) =>
      projected.items.find((item) =>
        item.typeLabel === typeLabel && item.name.includes(namePart),
      )?.sidebarChronologicalDate?.toString();

    expect(sidebarDate("Order relationship", "Early")).toBe("2020-01-05");
    expect(sidebarDate("Order relationship", "Moment missing")).toBe("2020-01-09");
    expect(sidebarDate("Order relationship", "Unknown")).toBe("2020-01-09");
    expect(sidebarDate("Duration relationship", "Late + standalone = Early")).toBe("2020-01-05");
    expect(sidebarDate("Duration relationship", "Moment missing")).toBe("2020-01-09");
    expect(sidebarDate("Reference bound", "Owner")).toBe("2020-01-07");
    expect(sidebarDate("Duration", "standalone")).toBeUndefined();
  });

  it("compares canonical sidebar dates across negative and extended years", () => {
    const projected = projectWorkspace({
      model: model({
        moments: [
          moment("extended", 1, "Extended", [{
            id: "extended-date",
            kind: "exact",
            value: "2020-01-01",
            provenance: authored,
          }]),
          moment("negative", 2, "Negative", [{
            id: "negative-date",
            kind: "exact",
            value: "2020-01-01",
            provenance: authored,
          }]),
          moment("positive", 3, "Positive", [{
            id: "positive-date",
            kind: "exact",
            value: "2020-02-01",
            provenance: authored,
          }]),
          moment("unpositioned", 4, "Unpositioned"),
        ],
      }),
    });
    const sorted = [...projected.items].sort((left, right) =>
      compareSidebarChronological(
        left.name === "Extended"
          ? left.sidebarChronologicalDate?.add({ years: 10_000 })
          : left.name === "Negative"
            ? left.sidebarChronologicalDate?.subtract({ years: 2_021 })
            : left.sidebarChronologicalDate,
        left.key,
        right.name === "Extended"
          ? right.sidebarChronologicalDate?.add({ years: 10_000 })
          : right.name === "Negative"
            ? right.sidebarChronologicalDate?.subtract({ years: 2_021 })
            : right.sidebarChronologicalDate,
        right.key,
      ),
    );

    expect(sorted.map((item) => item.name)).toEqual([
      "Negative",
      "Positive",
      "Extended",
      "Unpositioned",
    ]);
    const equal = projected.items.find((item) => item.name === "Positive");
    expect(equal?.sidebarChronologicalDate).toBeDefined();
    if (equal?.sidebarChronologicalDate === undefined) throw new Error("Expected exact date");
    expect(compareSidebarChronological(
      equal.sidebarChronologicalDate,
      "b",
      equal.sidebarChronologicalDate,
      "a",
    )).toBeGreaterThan(0);
  });

  it("shows a specified exact date from an inclusive singleton bound", () => {
    const bounded = moment("bounded", 1, "Bounded", [{
      id: "bound",
      kind: "bounded",
      range: {
        minimum: { kind: "value", value: "2020-01-01", inclusive: true },
        maximum: { kind: "value", value: "2020-01-01", inclusive: true },
      },
      provenance: authored,
    }]);
    const canonical = model({ moments: [bounded] });
    for (const momentResolutions of [
      undefined,
      new Map([["bounded", { state: "specified" as const, date: "2020-01-01" }]]),
    ]) {
      const projection = projectWorkspace({ model: canonical, momentResolutions });
      expect(projection.items[0]?.summary).toBe("2020-01-01");
      expect(projection.nodes[0]?.subtitle).toBe("Moment · 2020-01-01");
    }
  });

  it("uses typed stable keys that cannot collide across selection kinds or bound sides", () => {
    const selections: WorkspaceSelection[] = [
      { kind: "moment", id: "same" as Id<"moments"> },
      { kind: "duration", id: "same" as Id<"durations"> },
      { kind: "order", id: "same" as Id<"momentConstraints"> },
      { kind: "duration-relationship", id: "same" as Id<"durationConstraints"> },
      { kind: "bound", momentId: "same" as Id<"moments">, assertionId: "a", side: "minimum" },
      { kind: "bound", momentId: "same" as Id<"moments">, assertionId: "a", side: "maximum" },
    ];
    expect(new Set(selections.map(selectionKey)).size).toBe(selections.length);
    expect(selectionKey(selections[0]!)).toBe(selectionKey(selections[0]!));
  });

  it("disambiguates duplicate entity and relationship names and sorts stable ties", () => {
    const projected = projectWorkspace({
      model: model({
        moments: [moment("b", 2, "Same"), moment("a", 2, "Same")],
        durations: [duration("d", 2, "Delay")],
        momentConstraints: [
          order("first", "a", "b", 2),
          order("second", "a", "b", 2),
        ],
        durationConstraints: [
          durationConstraint("edge-one", "a", "b", "d", 2),
          durationConstraint("edge-two", "a", "b", "d", 2),
        ],
      }),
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

  it("projects canonical reference-bound consequences with owner time and missing endpoints", () => {
    const projected = projectWorkspace({
      model: model({
        moments: [moment("owner", 7, "Owner", [{
          id: "assertion",
          kind: "bounded",
          provenance: authored,
          range: {
            minimum: {
              ...reference("earlier", false),
              offset: {
                kind: "exact",
                expression: { components: [{ unit: "days", value: 3 }] },
                provenance: authored,
              },
            },
            maximum: reference("later", true),
          },
        }])],
      }),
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

  it("treats absent canonical targets as missing because callers provide a complete model", () => {
    const projected = projectWorkspace({
      model: model({
        moments: [moment("a")],
        momentConstraints: [order("order", "a", "unknown")],
        durationConstraints: [durationConstraint("edge", "unknown", "a", "unknown-duration")],
      }),
    });

    expect(projected.nodes.filter((node) => node.kind === "missing").map((node) => node.label))
      .toEqual([
        "Duration missing (unknown-duration)",
        "Moment missing (unknown)",
      ]);
    expect(projected.items.find((item) => item.typeLabel === "Order relationship")?.name)
      .toBe("a is after Moment missing (unknown)");
  });

  it("preserves standalone resolution contradictions in canonical presentation", () => {
    const projected = projectWorkspace({
      model: model({ moments: [moment("moment")] }),
      momentResolutions: new Map([["moment", { state: "contradiction" }]]),
    });
    expect(projected.items[0]?.summary).toBe("Contradiction");
  });

  it("preserves canonical Moment contradictions without a standalone resolution", () => {
    const contradicted = model({
      moments: [moment("moment", 1, "Moment", [{
        id: "date",
        kind: "exact",
        value: "2020-01-01",
        provenance: authored,
      }])],
      momentConstraints: [order("self-after", "moment", "moment")],
    });
    expect(contradicted.moments[0]?.interpretation.status).toBe("contradiction");

    const projected = projectWorkspace({
      model: contradicted,
    });

    expect(projected.items[0]?.summary).toBe("Contradiction");
    expect(projected.items[0]?.chronologicalDate).toBeUndefined();
    expect(projected.nodes.find((node) => node.selection?.kind === "moment")?.chronologicalDate)
      .toBeUndefined();
  });

  it("preserves self links, duplicate relationships, and every participant role", () => {
    const projected = projectWorkspace({
      model: model({
        moments: [moment("same")],
        durations: [duration("d")],
        momentConstraints: [
          order("first", "same", "same"),
          order("second", "same", "same"),
        ],
        durationConstraints: [
          durationConstraint("edge-one", "same", "same", "d"),
          durationConstraint("edge-two", "same", "same", "d"),
        ],
      }),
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
