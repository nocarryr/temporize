import type { Id, Doc } from "../../../convex/_generated/dataModel";
import { describe, expect, it } from "vitest";
import type { GraphLink, GraphNode, WorkspaceItem } from "./workspaceModel";
import { selectionKey } from "./workspaceModel";
import {
  deriveWorkspaceGroupAvailability,
  filterWorkspaceByGroups,
  type WorkspaceGroupFilter,
} from "./workspaceGroupFilter";

const groupA = "group-a" as Id<"groups">;
const groupB = "group-b" as Id<"groups">;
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
const owned = {
  ownerId: fakeId<"users">("owner"),
  projectId: fakeId<"projects">("project"),
  timelineId: fakeId<"timelines">("timeline"),
} as const;

const moment = (
  entityId: string,
  groupId?: Id<"groups">,
): Doc<"moments"> & { groupId?: Id<"groups"> } => ({
  _id: fakeId<"moments">(`${entityId}-doc`),
  _creationTime: 1,
  ...owned,
  entityId,
  name: entityId,
  specifications: [],
  createdAt: 1,
  updatedAt: 1,
  ...(groupId === undefined ? {} : { groupId }),
});

const duration = (
  entityId: string,
  groupId?: Id<"groups">,
): Doc<"durations"> & { groupId?: Id<"groups"> } => ({
  _id: fakeId<"durations">(`${entityId}-doc`),
  _creationTime: 1,
  ...owned,
  entityId,
  name: entityId,
  unresolved: true,
  provenance: { kind: "authored" },
  createdAt: 1,
  updatedAt: 1,
  ...(groupId === undefined ? {} : { groupId }),
});

const order = (
  id: string,
  subjectEntityId: string,
  referenceEntityId: string,
): Doc<"momentConstraints"> => ({
  _id: fakeId<"momentConstraints">(`${id}-doc`),
  _creationTime: 1,
  ...owned,
  constraintId: id,
  subjectEntityId,
  referenceEntityId,
  relation: "after",
  provenance: { kind: "authored" },
  createdAt: 1,
  updatedAt: 1,
});

const durationRelationship = (
  id: string,
  startEntityId: string,
  endEntityId: string,
  durationEntityId: string,
): Doc<"durationConstraints"> => ({
  _id: fakeId<"durationConstraints">(`${id}-doc`),
  _creationTime: 1,
  ...owned,
  constraintId: id,
  startEntityId,
  endEntityId,
  durationEntityId,
  provenance: { kind: "authored" },
  createdAt: 1,
  updatedAt: 1,
});

const item = (
  selection: WorkspaceItem["selection"],
  createdAt = 1,
): WorkspaceItem => ({
  key: selectionKey(selection),
  selection,
  name: selection.kind,
  typeLabel: selection.kind,
  summary: "",
  createdAt,
});

const projectionFor = (
  items: WorkspaceItem[],
  relationships: readonly { item: WorkspaceItem; participants: readonly WorkspaceItem[] }[] = [],
) => {
  const nodes: GraphNode[] = items.map((value) => ({
    id: value.key,
    label: value.name,
    subtitle: value.typeLabel,
    kind: value.selection.kind === "moment"
      ? "moment"
      : value.selection.kind === "duration"
        ? "duration"
        : "relationship",
    selection: value.selection,
  }));
  const missing: GraphNode = {
    id: "missing",
    label: "Missing",
    subtitle: "Missing",
    kind: "missing",
  };
  nodes.push(missing);
  const links: GraphLink[] = relationships.flatMap(({ item: relationship, participants }) =>
    participants.map((participant, index) => ({
      id: `${relationship.key}-${index}`,
      source: relationship.key,
      target: participant.key,
      label: String(index),
    })),
  );
  return { items, nodes, links };
};

const all: WorkspaceGroupFilter = {
  groupIds: new Set(),
  unassigned: false,
};

describe("workspace group filter", () => {
  it("derives available groups and unassigned from loaded entities only", () => {
    const available = deriveWorkspaceGroupAvailability({
      moments: [moment("a", groupA), moment("b")],
      durations: [duration("d", groupB)],
    });

    expect([...available.groupIds]).toEqual([groupA, groupB]);
    expect(available.unassigned).toBe(true);
  });

  it("preserves the full projection object when no groups are selected", () => {
    const a = moment("a", groupA);
    const first = item({ kind: "moment", id: a._id });
    const projection = projectionFor([first]);

    expect(filterWorkspaceByGroups({
      projection,
      filter: all,
      moments: [a],
      durations: [],
    })).toBe(projection);
  });

  it("matches selected group IDs and unassigned as OR", () => {
    const momentA = moment("a", groupA);
    const momentB = moment("b", groupB);
    const momentC = moment("c");
    const a = item({ kind: "moment", id: momentA._id });
    const b = item({ kind: "moment", id: momentB._id });
    const c = item({ kind: "moment", id: momentC._id });
    const projection = projectionFor([a, b, c]);

    const filtered = filterWorkspaceByGroups({
      projection,
      filter: { groupIds: new Set([groupA]), unassigned: true },
      moments: [momentA, momentB, momentC],
      durations: [],
    });

    expect(filtered.items.map((value) => value.key)).toEqual([a.key, c.key]);
    expect(filtered.nodes.map((node) => node.id)).toEqual([a.key, c.key]);
  });

  it("filters duplicate authored IDs individually without guessing relationship participants", () => {
    const first = moment("duplicate", groupA);
    const second = { ...moment("duplicate", groupB), _id: fakeId<"moments">("second-doc") };
    const authoredOrder = order("ambiguous", "duplicate", "duplicate");
    const a = item({ kind: "moment", id: first._id });
    const b = item({ kind: "moment", id: second._id });
    const relationship = item({ kind: "order", id: authoredOrder._id });
    const filtered = filterWorkspaceByGroups({
      projection: projectionFor([a, b, relationship]),
      filter: { groupIds: new Set([groupA]), unassigned: false },
      moments: [first, second],
      durations: [],
      momentConstraints: [authoredOrder],
    });

    expect(filtered.items).toEqual([a]);
  });

  it("shows a relationship only when every participant is visible", () => {
    const momentA = moment("a", groupA);
    const momentB = moment("b", groupB);
    const authoredOrder = order("ab", "a", "b");
    const a = item({ kind: "moment", id: momentA._id });
    const b = item({ kind: "moment", id: momentB._id });
    const relationship = item({ kind: "order", id: authoredOrder._id });
    const projection = projectionFor(
      [a, b, relationship],
      [{ item: relationship, participants: [a, b] }],
    );

    const hidden = filterWorkspaceByGroups({
      projection,
      filter: { groupIds: new Set([groupA]), unassigned: false },
      moments: [momentA, momentB],
      durations: [],
      momentConstraints: [authoredOrder],
    });
    const visible = filterWorkspaceByGroups({
      projection,
      filter: { groupIds: new Set([groupA, groupB]), unassigned: false },
      moments: [momentA, momentB],
      durations: [],
      momentConstraints: [authoredOrder],
    });

    expect(hidden.items).toEqual([a]);
    expect(hidden.links).toEqual([]);
    expect(visible.items).toEqual([a, b, relationship]);
    expect(visible.links).toHaveLength(2);
  });

  it("hides missing participants and placeholders while filtering", () => {
    const momentA = moment("a", groupA);
    const authoredOrder = order("missing", "a", "not-loaded");
    const a = item({ kind: "moment", id: momentA._id });
    const relationship = item({ kind: "order", id: authoredOrder._id });
    const projection = projectionFor([a, relationship], [{
      item: relationship,
      participants: [a],
    }]);
    projection.links.push({
      id: "missing-link",
      source: relationship.key,
      target: "missing",
      label: "reference",
    });

    const filtered = filterWorkspaceByGroups({
      projection,
      filter: { groupIds: new Set([groupA]), unassigned: false },
      moments: [momentA],
      durations: [],
      momentConstraints: [authoredOrder],
    });

    expect(filtered.items).toEqual([a]);
    expect(filtered.nodes.some((node) => node.kind === "missing")).toBe(false);
    expect(filtered.links).toEqual([]);
  });

  it("uses authored relationship sources when analysis links are absent", () => {
    const momentA = moment("a", groupA);
    const momentB = moment("b", groupB);
    const authoredOrder = order("ab", "a", "b");
    const a = item({ kind: "moment", id: momentA._id });
    const b = item({ kind: "moment", id: momentB._id });
    const relationship = item({ kind: "order", id: authoredOrder._id });
    const projection = { items: [a, b, relationship], nodes: [], links: [] };

    const filtered = filterWorkspaceByGroups({
      projection,
      filter: { groupIds: new Set([groupA]), unassigned: false },
      moments: [momentA, momentB],
      durations: [],
      momentConstraints: [authoredOrder],
    });

    expect(filtered.items).toEqual([a]);
  });

  it("requires visible Moments and Duration for a duration relationship", () => {
    const start = moment("start", groupA);
    const end = moment("end", groupA);
    const span = duration("span", groupB);
    const authored = durationRelationship("span-edge", "start", "end", "span");
    const startItem = item({ kind: "moment", id: start._id });
    const endItem = item({ kind: "moment", id: end._id });
    const spanItem = item({ kind: "duration", id: span._id });
    const relationship = item({ kind: "duration-relationship", id: authored._id });

    const filtered = filterWorkspaceByGroups({
      projection: {
        items: [startItem, endItem, spanItem, relationship],
        nodes: [],
        links: [],
      },
      filter: { groupIds: new Set([groupA]), unassigned: false },
      moments: [start, end],
      durations: [span],
      durationConstraints: [authored],
    });

    expect(filtered.items).toEqual([startItem, endItem]);
  });

  it("uses embedded Moment bounds to filter fallback sidebar items", () => {
    const owner = moment("owner", groupA);
    owner.specifications = [{
      id: "owner-bound",
      kind: "bounded",
      range: {
        minimum: {
          kind: "reference",
          reference: { kind: "moment", id: "reference" },
          inclusive: true,
        },
      },
      provenance: { kind: "authored" },
    }];
    const ownerItem = item({ kind: "moment", id: owner._id });
    const reference = moment("reference", groupB);
    const referenceItem = item({ kind: "moment", id: reference._id });
    const boundItem = item({
      kind: "bound",
      momentId: owner._id,
      assertionId: "owner-bound",
      side: "minimum",
    });

    const hidden = filterWorkspaceByGroups({
      projection: { items: [ownerItem, referenceItem, boundItem], nodes: [], links: [] },
      filter: { groupIds: new Set([groupA]), unassigned: false },
      moments: [owner, reference],
      durations: [],
    });
    const visible = filterWorkspaceByGroups({
      projection: { items: [ownerItem, referenceItem, boundItem], nodes: [], links: [] },
      filter: { groupIds: new Set([groupA, groupB]), unassigned: false },
      moments: [owner, reference],
      durations: [],
    });

    expect(hidden.items).toEqual([ownerItem]);
    expect(visible.items).toEqual([ownerItem, referenceItem, boundItem]);
  });
});
