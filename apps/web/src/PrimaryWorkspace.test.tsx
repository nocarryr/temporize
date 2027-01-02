// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Doc } from "../../../convex/_generated/dataModel";
import { MomentWorkspaceEditor } from "./MomentWorkspaceEditor";
import { PrimaryWorkspace } from "./PrimaryWorkspace";
import type { GraphNode, WorkspaceSelection } from "./workspaceModel";

const mocks = vi.hoisted(() => ({
  data: {},
  mutations: {} as Record<string, ReturnType<typeof vi.fn>>,
  groups: [] as Doc<"groups">[],
  groupStatus: "Exhausted",
}));

vi.mock("./useWorkspaceData", () => ({ useWorkspaceData: () => mocks.data }));
vi.mock("convex/react", () => ({
  useMutation: (reference: Parameters<typeof getFunctionName>[0]) =>
    mocks.mutations[getFunctionName(reference)] ?? vi.fn(),
  usePaginatedQuery: () => ({
    results: mocks.groups,
    status: mocks.groupStatus,
    loadMore: vi.fn(),
  }),
}));
vi.mock("./WorkspaceFrame", () => ({
  WorkspaceFrame: ({ sidebar, editor, graph }: {
    sidebar: React.ReactNode; editor: React.ReactNode; graph: React.ReactNode;
  }) => <div>{sidebar}{editor}{graph}</div>,
}));
vi.mock("./WorkspaceGraph", () => ({
  WorkspaceGraph: ({ nodes, onSelect, incomplete, groupFilterKey }: {
    nodes: GraphNode[]; onSelect: (selection: WorkspaceSelection) => void; incomplete: boolean; groupFilterKey: string;
  }) => <div data-testid="workspace-graph" data-group-filter={groupFilterKey}>
    <span>{incomplete ? "Graph pages incomplete" : "All graph data loaded."}</span>{nodes.map((node) => node.selection ? (
    <button key={node.id} type="button" onClick={() => {
      if (node.selection) onSelect(node.selection);
    }}>Graph {node.label}</button>
  ) : null)}</div>,
}));

const scope = {
  ownerId: "owner",
  projectId: "project",
  timelineId: "timeline",
} as const;
const project = {
  _id: "project",
  ownerId: scope.ownerId,
  name: "Project",
  createdAt: 0,
  updatedAt: 0,
} as Doc<"projects">;
const timeline = {
  _id: "timeline",
  ownerId: scope.ownerId,
  projectId: scope.projectId,
  name: "Timeline",
  createdAt: 0,
  updatedAt: 0,
} as Doc<"timelines">;
const moment = (id: string, name: string, createdAt: number) => ({
  _id: id,
  ...scope,
  entityId: id,
  name,
  createdAt,
  updatedAt: createdAt,
  specifications: [{ id: `${id}-assertion`, kind: "unresolved", provenance: { kind: "authored" } }],
}) as Doc<"moments">;
const alpha = moment("a", "Alpha", 1);
const beta = moment("b", "Beta", 2);

function setData(
  moments: Doc<"moments">[],
  orders: Doc<"momentConstraints">[] = [],
  durations: Doc<"durations">[] = [],
  durationConstraints: Doc<"durationConstraints">[] = [],
  complete = true,
  statuses: Partial<Record<"moments" | "orders" | "durations" | "durationConstraints", string>> = {},
  dataScope: { ownerId: string; projectId: string; timelineId: string } = scope,
) {
  const withMetadata = <T extends { createdAt: number }>(result: T) => ({
    ...result,
    ...dataScope,
    updatedAt: "updatedAt" in result ? result.updatedAt : result.createdAt,
  });
  const page = <T extends { createdAt: number },>(
    kind: keyof typeof statuses,
    results: T[],
  ) => ({
    results: results.map(withMetadata),
    status: statuses[kind] ?? (complete ? "Exhausted" : "CanLoadMore"),
    loadMore: vi.fn(),
  });
  mocks.data = {
    moments: page("moments", moments),
    orders: page("orders", orders),
    durations: page("durations", durations),
    durationConstraints: page("durationConstraints", durationConstraints),
    complete,
  };
}

function workspace(
  workspaceProject = project,
  workspaceTimeline = timeline,
) {
  return <PrimaryWorkspace project={workspaceProject} timeline={workspaceTimeline} onBack={vi.fn()} />;
}

function expandWorkspaceControls() {
  const trigger = screen.getByRole("button", { name: "Search, sort, and filter options" });
  if (trigger.getAttribute("aria-expanded") !== "true") fireEvent.click(trigger);
}

beforeEach(() => {
  setData([alpha, beta]);
  mocks.mutations = {};
  mocks.groups = [];
  mocks.groupStatus = "Exhausted";
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("primary workspace", () => {
  it("edits a legacy Moment with the shared authored specification adapter", async () => {
    const save = vi.fn().mockResolvedValue(null);
    mocks.mutations["moments:saveEditor"] = save;
    const legacy: Doc<"moments"> = {
      ...alpha,
      assertionId: "legacy-assertion",
      date: "1999-12-31",
      provenanceSource: "family record",
    };
    delete legacy.specifications;
    render(
      <MomentWorkspaceEditor
        project={project}
        timeline={timeline}
        selection={{ kind: "moment", id: legacy._id }}
        moments={[legacy, beta]}
        orders={[]}
        momentStatus="Exhausted"
        orderStatus="Exhausted"
        onDeleted={vi.fn()}
        onDirtyChange={vi.fn()}
      />,
    );

    expect(screen.getByLabelText("Exact date")).toHaveProperty("value", "1999-12-31");
    fireEvent.change(screen.getByLabelText("Exact date"), {
      target: { value: "2000-01-02" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(save).toHaveBeenCalledWith({
      projectId: project._id,
      timelineId: timeline._id,
      momentId: legacy._id,
      name: legacy.name,
      changes: [{
        kind: "exact",
        assertionId: "legacy-assertion",
        date: "2000-01-02",
      }],
    }));
  });

  it("reports malformed authored Moment data instead of silently omitting it", () => {
    const malformed: Doc<"moments"> = {
      ...alpha,
      assertionId: "missing-date",
    };
    delete malformed.specifications;
    delete malformed.date;
    render(
      <MomentWorkspaceEditor
        project={project}
        timeline={timeline}
        selection={{ kind: "moment", id: malformed._id }}
        moments={[malformed, beta]}
        orders={[]}
        momentStatus="Exhausted"
        orderStatus="Exhausted"
        onDeleted={vi.fn()}
        onDirtyChange={vi.fn()}
      />,
    );

    expect(screen.getByRole("alert").textContent).toContain(
      "Moment is missing its authored specification.",
    );
    expect(screen.queryByText("This Moment has no editable authored specification."))
      .toBeNull();
    expect(screen.getByRole("button", { name: "Save" })).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("updates Moment summaries when complete temporal analysis derives dates", () => {
    const exactAlpha = {
      ...alpha,
      specifications: [{
        id: "a-assertion",
        kind: "exact",
        value: "2020-01-01",
        provenance: { kind: "authored" },
      }],
    } as Doc<"moments">;
    const duration = {
      _id: "day",
      entityId: "day",
      name: "One day",
      components: [{ value: 1, unit: "days" }],
      createdAt: 3,
      provenance: { kind: "authored" },
    } as Doc<"durations">;
    const constraint = {
      _id: "edge-document",
      constraintId: "edge",
      startEntityId: alpha.entityId,
      endEntityId: beta.entityId,
      durationEntityId: duration.entityId,
      createdAt: 4,
      provenance: { kind: "authored" },
    } as Doc<"durationConstraints">;
    setData([exactAlpha, beta], [], [duration], [constraint], false);
    const view = render(workspace());
    const inventory = screen.getByRole("complementary", { name: "Timeline inventory" });

    expect(within(inventory).queryByRole("button", { name: /Beta/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Graph Alpha" })).toBeNull();
    expect(screen.getByText("Loading workspace relationships...")).toBeTruthy();
    setData([exactAlpha, beta], [], [duration], [constraint]);
    view.rerender(workspace());
    expect(within(inventory).getByRole("button", {
      name: /^Beta.*Derived: 2020-01-02/,
    })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Graph Alpha + One day = Beta" })).toBeTruthy();
  });

  it("hides incomplete-analysis alerts without obscuring independently derived dates or graph loading", () => {
    const exactAlpha = {
      ...alpha,
      specifications: [{
        id: "a-assertion", kind: "exact", value: "2020-01-01",
        provenance: { kind: "authored" },
      }],
    } as Doc<"moments">;
    const day = {
      _id: "day", entityId: "day", name: "One day",
      components: [{ value: 1, unit: "days" }], createdAt: 3,
      provenance: { kind: "authored" },
    } as Doc<"durations">;
    const edge = {
      _id: "edge", constraintId: "edge", startEntityId: "a", endEntityId: "b",
      durationEntityId: "day", createdAt: 4, provenance: { kind: "authored" },
    } as Doc<"durationConstraints">;
    const missing = {
      _id: "missing-order", constraintId: "missing-order", subjectEntityId: "a",
      referenceEntityId: "missing", relation: "before", createdAt: 5,
      provenance: { kind: "authored" },
    } as Doc<"momentConstraints">;
    setData([exactAlpha, beta], [missing], [day], [edge]);
    render(workspace());

    expect(screen.queryByText("Temporal analysis is incomplete; some information could not be analyzed."))
      .toBeNull();
    expect(screen.queryByText("Overall temporal consistency could not be determined.")).toBeNull();
    expect(screen.getByText("All graph data loaded.")).toBeTruthy();
    const inventory = screen.getByRole("complementary", { name: "Timeline inventory" });
    expect(within(inventory).getByRole("button", { name: /^Beta.*Derived: 2020-01-02/ })).toBeTruthy();
  });

  it("still alerts when complete analysis has undetermined consistency", () => {
    const bounded = {
      _id: "bounded", entityId: "bounded", name: "Calendar bounds",
      bounds: {
        minimum: { expression: { components: [{ unit: "months", value: 1 }] }, inclusive: true },
        maximum: { expression: { components: [{ unit: "days", value: 1 }] }, inclusive: true },
      },
      createdAt: 1, provenance: { kind: "authored" },
    } as Doc<"durations">;
    setData([], [], [bounded]);
    render(workspace());

    expect(screen.getByText("Overall temporal consistency could not be determined.")
      .closest('p.error-message[role="alert"]')).not.toBeNull();
  });

  it("still alerts for contradictions when unrelated analysis is incomplete", () => {
    const exact = (item: Doc<"moments">, value: string) => ({
      ...item,
      specifications: [{
        id: `${item.entityId}-exact`, kind: "exact" as const, value,
        provenance: { kind: "authored" as const },
      }],
    });
    const order = (constraintId: string, subjectEntityId: string, referenceEntityId: string) => ({
      _id: constraintId, constraintId, subjectEntityId, referenceEntityId,
      relation: "before", createdAt: 1, provenance: { kind: "authored" },
    }) as Doc<"momentConstraints">;
    setData(
      [exact(alpha, "2020-01-02"), exact(beta, "2020-01-01")],
      [order("contradiction", "a", "b"), order("missing", "a", "missing")],
    );
    render(workspace());

    expect(screen.getByText("Temporal analysis found a contradiction.")
      .closest('p.error-message[role="alert"]')).not.toBeNull();
    expect(screen.queryByText("Overall temporal consistency could not be determined.")).toBeNull();
  });

  it("waits for every page before projecting a canonical graph", () => {
    const order = {
      _id: "order-document",
      constraintId: "order-domain",
      subjectEntityId: alpha.entityId,
      referenceEntityId: beta.entityId,
      relation: "before",
      createdAt: 3,
      provenance: { kind: "authored" },
    } as Doc<"momentConstraints">;
    setData([alpha, beta], [order], [], [], false, {
      durationConstraints: "CanLoadMore",
    });
    const view = render(workspace());

    expect(screen.queryByRole("button", { name: "Graph Alpha" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Graph Alpha is before Beta" })).toBeNull();
    expect(screen.getByText("Loading workspace relationships...")).toBeTruthy();

    setData([alpha, beta], [order]);
    view.rerender(workspace());

    expect(screen.getByRole("button", { name: "Graph Alpha is before Beta" })).toBeTruthy();
    expect(screen.queryByText("Loading workspace relationships...")).toBeNull();
  });

  it("does not call an incompletely loaded relationship target missing", () => {
    const order = {
      _id: "order-document",
      constraintId: "order-domain",
      subjectEntityId: alpha.entityId,
      referenceEntityId: beta.entityId,
      relation: "before",
      createdAt: 3,
      provenance: { kind: "authored" },
    } as Doc<"momentConstraints">;
    setData([alpha], [order], [], [], false, {
      moments: "CanLoadMore",
    });
    const view = render(workspace());

    expect(screen.queryByText(/Moment missing/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Alpha is before/ })).toBeNull();

    setData([alpha], [order]);
    view.rerender(workspace());

    expect(screen.getByRole("button", {
      name: "Graph Alpha is before Moment missing (b)",
    })).toBeTruthy();
  });

  it("shows canonical build errors and never keeps a stale graph", () => {
    const view = render(workspace());
    expect(screen.getByRole("button", { name: "Graph Alpha" })).toBeTruthy();

    setData([alpha, { ...beta, entityId: alpha.entityId }]);
    view.rerender(workspace());

    expect(screen.getAllByRole("alert").some((alert) =>
      alert.textContent?.includes(
        "Temporal analysis could not be calculated: Duplicate Moment ID a.",
      ),
    )).toBe(true);
    expect(screen.queryByRole("button", { name: "Graph Alpha" })).toBeNull();
    expect(screen.getByText("Graph unavailable because temporal analysis failed.")).toBeTruthy();
  });

  it("keeps independently named items selectable and exposes malformed Duration recovery", async () => {
    const removeDuration = vi.fn().mockResolvedValue(null);
    mocks.mutations["durations:remove"] = removeDuration;
    const malformedDuration = {
      _id: "malformed-duration-document",
      entityId: "malformed-duration",
      name: "Repairable Duration",
      components: [{ value: 1, unit: "days" }],
      bounds: {
        minimum: {
          expression: { components: [{ value: 1, unit: "days" }] },
          inclusive: true,
        },
      },
      createdAt: 3,
      provenance: { kind: "authored" },
    } as Doc<"durations">;
    setData([alpha, beta], [], [malformedDuration]);
    render(workspace());

    expect(screen.getAllByRole("alert").some((alert) =>
      alert.textContent?.includes(
        "Temporal analysis could not be calculated: Duration must have exactly one specification.",
      ),
    )).toBe(true);
    expect(screen.queryByRole("button", { name: /^Graph / })).toBeNull();
    expect(screen.getByText("Graph unavailable because temporal analysis failed.")).toBeTruthy();

    const inventory = screen.getByRole("complementary", { name: "Timeline inventory" });
    expect(within(inventory).getByRole("button", { name: /^Alpha/ })).toBeTruthy();
    fireEvent.click(within(inventory).getByRole("button", { name: /^Repairable Duration/ }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getAllByRole("alert").some((alert) =>
      alert.textContent?.includes(
        "Duration Repairable Duration has an invalid specification and cannot be edited.",
      ),
    )).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Delete Repairable Duration" }));

    await waitFor(() => expect(removeDuration).toHaveBeenCalledWith({
      projectId: project._id,
      timelineId: timeline._id,
      durationId: malformedDuration._id,
    }));
    expect(screen.getAllByRole("alert").some((alert) =>
      alert.textContent?.includes("Duration must have exactly one specification."),
    )).toBe(true);
  });

  it("navigates saved Duration references for recovery without rendering a graph", async () => {
    const removeRelationship = vi.fn().mockResolvedValue(null);
    mocks.mutations["durations:removeConstraint"] = removeRelationship;
    const malformedDuration = {
      _id: "malformed-duration-document",
      entityId: "malformed-duration",
      name: "Repairable Duration",
      components: [{ value: 1, unit: "days" }],
      unresolved: true,
      createdAt: 3,
      provenance: { kind: "authored" },
    } as Doc<"durations">;
    const relationship = {
      _id: "repair-relationship-document",
      constraintId: "repair-relationship",
      startEntityId: alpha.entityId,
      endEntityId: beta.entityId,
      durationEntityId: malformedDuration.entityId,
      createdAt: 4,
      provenance: { kind: "authored" },
    } as Doc<"durationConstraints">;
    setData([alpha, beta], [], [malformedDuration], [relationship]);
    render(workspace());

    const inventory = screen.getByRole("complementary", { name: "Timeline inventory" });
    fireEvent.click(within(inventory).getByRole("button", { name: /^Repairable Duration/ }));
    expect(screen.getByText(/saved references, not interpreted relationships/)).toBeTruthy();
    const detail = screen.getByRole("region", { name: "Item detail" });
    fireEvent.click(within(detail).getByRole("button", { name: "Duration relationship (repair-relationship)" }));
    fireEvent.click(within(detail).getByRole("button", { name: "Edit" }));
    fireEvent.click(within(detail).getByRole("button", { name: /Delete duration relationship/ }));

    await waitFor(() => expect(removeRelationship).toHaveBeenCalledWith({
      projectId: project._id,
      timelineId: timeline._id,
      constraintId: relationship.constraintId,
    }));
    expect(screen.queryByRole("button", { name: /^Graph / })).toBeNull();
  });

  it("does not show exhausted data from another workspace in recovery inventory", () => {
    const staleProject = { ...project, _id: "stale-project" } as Doc<"projects">;
    const staleTimeline = {
      ...timeline,
      _id: "stale-timeline",
      projectId: staleProject._id,
    } as Doc<"timelines">;
    const staleScope = {
      ownerId: scope.ownerId,
      projectId: staleProject._id,
      timelineId: staleTimeline._id,
    };
    const staleMoment = moment("stale-moment", "Stale Moment", 10);
    setData([staleMoment], [], [], [], true, {}, staleScope);
    render(workspace());

    expect(screen.getAllByRole("alert").some((alert) =>
      alert.textContent?.includes(
        "Workspace data does not belong to the selected timeline.",
      ),
    )).toBe(true);
    const inventory = screen.getByRole("complementary", { name: "Timeline inventory" });
    expect(within(inventory).queryByText(/Stale Moment/)).toBeNull();
    expect(within(inventory).queryByRole("button", { name: /Stale Moment/ })).toBeNull();
    expect(screen.getByText("Graph unavailable because temporal analysis failed.")).toBeTruthy();
    expect(screen.getByText("No items yet.")).toBeTruthy();
  });

  it("removes the prior graph while a different workspace is loading", () => {
    const secondProject = {
      ...project,
      _id: "project-two",
      name: "Second project",
    } as Doc<"projects">;
    const secondTimeline = {
      ...timeline,
      _id: "timeline-two",
      projectId: secondProject._id,
      name: "Second timeline",
    } as Doc<"timelines">;
    const secondScope = {
      ownerId: scope.ownerId,
      projectId: secondProject._id,
      timelineId: secondTimeline._id,
    };
    const gamma = moment("g", "Gamma", 10);
    const view = render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Graph Alpha" }));

    setData([], [], [], [], false, {}, secondScope);
    view.rerender(workspace(secondProject, secondTimeline));

    expect(screen.getByText("Second project / Second timeline")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Graph Alpha" })).toBeNull();
    expect(screen.getByText("Loading workspace relationships...")).toBeTruthy();

    setData([gamma], [], [], [], true, {}, secondScope);
    view.rerender(workspace(secondProject, secondTimeline));

    expect(screen.getByRole("button", { name: "Graph Gamma" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Graph Alpha" })).toBeNull();
  });

  it("synchronizes graph selection and clears a search hiding the selected item", () => {
    render(workspace());
    expandWorkspaceControls();
    fireEvent.change(screen.getByLabelText("Search items"), { target: { value: "Alpha" } });
    const inventory = screen.getByRole("complementary", { name: "Timeline inventory" });
    expect(within(inventory).queryByRole("button", { name: /Beta/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Graph Beta" }));
    expect(screen.getByLabelText("Search items")).toHaveProperty("value", "");
    expect(within(inventory).getByRole("button", { name: /^Beta/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByLabelText("Moment name")).toBeNull();
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
  });

  it("keeps internal Moment and assertion IDs out of the detail editor", () => {
    render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Graph Alpha" }));

    const detail = screen.getByRole("region", { name: "Item detail" });
    expect(within(detail).queryByText(/Document ID|entity ID/i)).toBeNull();
    expect(within(detail).queryByText(/a-assertion/)).toBeNull();
  });

  it("places Edit beside the detail heading and groups editing actions", () => {
    render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Graph Alpha" }));
    const heading = screen.getByRole("heading", { name: "Alpha", level: 3 });
    const edit = screen.getByRole("button", { name: "Edit" });
    expect(heading.parentElement).toBe(edit.parentElement);
    fireEvent.click(edit);
    const actions = screen.getByRole("button", { name: "Save" }).parentElement!;
    expect(within(actions).getAllByRole("button").map((button) =>
      button.textContent)).toEqual(["Save", "Cancel", "Delete Moment"]);
    expect(within(actions).getByRole("button", { name: "Delete Moment" })).toBeTruthy();
    expect(within(actions).getByRole("button", { name: "Cancel" })).toBeTruthy();
  });

  it("saves the name and visible specification together", async () => {
    const save = vi.fn().mockResolvedValue(null);
    mocks.mutations["moments:saveEditor"] = save;
    render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Graph Alpha" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const specification = screen.getByRole("group", { name: "Authored specification" });
    expect(within(specification).getByLabelText("Specification type")).toHaveProperty("value", "unresolved");
    fireEvent.change(screen.getByLabelText("Moment name"), { target: { value: "Renamed" } });
    fireEvent.change(within(specification).getByLabelText("Specification type"), { target: { value: "exact" } });
    fireEvent.change(within(specification).getByLabelText("Exact date"), { target: { value: "2001-02-03" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({
      projectId: project._id, timelineId: timeline._id, momentId: alpha._id,
      name: "Renamed", changes: [{ kind: "exact", assertionId: "a-assertion", date: "2001-02-03" }],
    }));
    await waitFor(() => expect(screen.queryByLabelText("Moment name")).toBeNull());
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
  });

  it("saves an exact Moment duration with the shared duration components", async () => {
    const save = vi.fn().mockResolvedValue(null);
    mocks.mutations["moments:saveEditor"] = save;
    render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Graph Alpha" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Duration specification"), { target: { value: "exact" } });
    fireEvent.change(screen.getByLabelText("Duration step 1 value"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({
      duration: {
        kind: "exact",
        expression: { components: [{ unit: "days", value: 3 }] },
        provenance: { kind: "authored" },
      },
    })));
  });

  it("does not submit a stale persisted duration with an unrelated Moment edit", async () => {
    const save = vi.fn().mockResolvedValue(null);
    mocks.mutations["moments:saveEditor"] = save;
    const view = render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Graph Alpha" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Moment name"), { target: { value: "Renamed" } });

    const updatedAlpha = {
      ...alpha,
      duration: {
        kind: "exact" as const,
        expression: { components: [{ unit: "days" as const, value: 3 }] },
        provenance: { kind: "authored" as const },
      },
    } as Doc<"moments">;
    setData([updatedAlpha, beta]);
    view.rerender(workspace());
    await waitFor(() => expect(screen.getByLabelText("Duration specification")).toHaveProperty("value", "exact"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({
      projectId: project._id,
      timelineId: timeline._id,
      momentId: alpha._id,
      name: "Renamed",
      changes: [],
    }));
  });

  it("retains name and specification drafts when saving fails", async () => {
    mocks.mutations["moments:saveEditor"] = vi.fn().mockRejectedValue(new Error("Save failed"));
    render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Graph Alpha" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Moment name"), { target: { value: "Renamed" } });
    fireEvent.change(screen.getByLabelText("Specification type"), { target: { value: "exact" } });
    fireEvent.change(screen.getByLabelText("Exact date"), { target: { value: "2001-02-03" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Save failed");
    expect(screen.getByLabelText("Moment name")).toHaveProperty("value", "Renamed");
    expect(screen.getByLabelText("Exact date")).toHaveProperty("value", "2001-02-03");
  });

  it("saves edits to multiple specifications in one request", async () => {
    const save = vi.fn().mockResolvedValue(null);
    mocks.mutations["moments:saveEditor"] = save;
    setData([{
      ...alpha,
      specifications: ["first", "second"].map((id) => ({
        id, kind: "bounded", provenance: { kind: "authored" },
        range: { minimum: { kind: "value", value: "2000-01-01", inclusive: true } },
      })),
    }, beta]);
    render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Graph Alpha" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const groups = screen.getAllByRole("group", { name: /^Authored specification \d/ });
    fireEvent.change(within(groups[0]!).getByLabelText("Minimum date"), { target: { value: "2001-01-01" } });
    fireEvent.change(within(groups[1]!).getByLabelText("Minimum date"), { target: { value: "2002-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({
      projectId: project._id, timelineId: timeline._id, momentId: alpha._id, name: "Alpha",
      changes: [
        { kind: "bounded", assertionId: "first", minimum: { kind: "value", value: "2001-01-01", inclusive: true } },
        { kind: "bounded", assertionId: "second", minimum: { kind: "value", value: "2002-01-01", inclusive: true } },
      ],
    }));
  });

  it("does not discard a draft if its specification disappears", async () => {
    const save = vi.fn().mockResolvedValue(null);
    mocks.mutations["moments:saveEditor"] = save;
    const view = render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Graph Alpha" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Specification type"), { target: { value: "exact" } });
    fireEvent.change(screen.getByLabelText("Exact date"), { target: { value: "2001-02-03" } });
    setData([{ ...alpha, specifications: [] }, beta]);
    view.rerender(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByText(/edited specification no longer exists/)).toBeTruthy());
    expect(save).not.toHaveBeenCalled();
  });

  it("reveals an already selected item when it is chosen again from the graph", () => {
    render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Graph Alpha" }));
    expandWorkspaceControls();
    fireEvent.change(screen.getByLabelText("Search items"), { target: { value: "Beta" } });
    fireEvent.click(screen.getByRole("button", { name: "Graph Alpha" }));
    expect(screen.getByLabelText("Search items")).toHaveProperty("value", "");
    const inventory = screen.getByRole("complementary", { name: "Timeline inventory" });
    expect(within(inventory).getByRole("button", { name: /Alpha/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("navigates from relationship details to a participant and reveals it in the inventory", () => {
    const order = {
      _id: "order", constraintId: "order", subjectEntityId: "a", referenceEntityId: "b",
      relation: "before", createdAt: 3, provenance: { kind: "authored" },
    } as Doc<"momentConstraints">;
    setData([alpha, beta], [order]);
    render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Graph Alpha is before Beta" }));
    expandWorkspaceControls();
    fireEvent.change(screen.getByLabelText("Search items"), { target: { value: "Alpha" } });
    const detail = screen.getByRole("region", { name: "Item detail" });
    fireEvent.click(within(detail).getByRole("button", { name: "Beta" }));
    expect(screen.getByLabelText("Search items")).toHaveProperty("value", "");
    const inventory = screen.getByRole("complementary", { name: "Timeline inventory" });
    expect(within(inventory).getByRole("button", { name: /^Beta/ }).getAttribute("aria-pressed")).toBe("true");
    expect(within(detail).getByRole("button", { name: "Edit" })).toBeTruthy();
    expect(within(detail).queryByLabelText("Moment name")).toBeNull();
  });

  it("groups order relationship edit actions", () => {
    const order = {
      _id: "order", constraintId: "order", subjectEntityId: "a", referenceEntityId: "b",
      relation: "before", createdAt: 3, provenance: { kind: "authored" },
    } as Doc<"momentConstraints">;
    setData([alpha, beta], [order]);
    render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Graph Alpha is before Beta" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const actions = screen.getByRole("button", { name: "Save relationship" }).parentElement!;
    expect(within(actions).getByRole("button", { name: "Delete relationship" })).toBeTruthy();
    expect(within(actions).getByRole("button", { name: "Cancel" })).toBeTruthy();
  });

  it("distinguishes duplicate relationships in an entity's reverse links", () => {
    const orders = ["first", "second"].map((id) => ({
      _id: id, constraintId: id, subjectEntityId: "a", referenceEntityId: "b",
      relation: "before", createdAt: 3, provenance: { kind: "authored" },
    } as Doc<"momentConstraints">));
    setData([alpha, beta], orders);
    render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Graph Alpha" }));
    const detail = screen.getByRole("region", { name: "Item detail" });
    expect(within(detail).getByRole("button", { name: /Alpha is before Beta \(first\)/ })).toBeTruthy();
    expect(within(detail).getByRole("button", { name: /Alpha is before Beta \(second\)/ })).toBeTruthy();
  });

  it("confirms before discarding an edited Moment", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(workspace());
    const inventory = screen.getByRole("complementary", { name: "Timeline inventory" });
    fireEvent.click(within(inventory).getByRole("button", { name: /Alpha/ }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Moment name"), { target: { value: "Changed" } });
    fireEvent.click(within(inventory).getByRole("button", { name: /Beta/ }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(screen.getByLabelText("Moment name")).toHaveProperty("value", "Changed");
    expect(within(inventory).getByRole("button", { name: /Alpha/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps a draft when cancel is declined and returns to detail when confirmed", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Graph Alpha" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Moment name"), { target: { value: "Changed" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("Moment name")).toHaveProperty("value", "Changed");
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Moment name")).toBeNull();
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
  });

  it("preserves unsaved reference-bound edits when selection is cancelled", async () => {
    const bounded = {
      ...alpha,
      specifications: [{
        id: "bound",
        kind: "bounded",
        provenance: { kind: "authored" },
        range: { minimum: {
          kind: "reference", reference: { kind: "moment", id: beta.entityId }, inclusive: true,
        } },
      }],
    } as Doc<"moments">;
    setData([bounded, beta]);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Graph Minimum bound for Alpha" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Minimum condition"));
    fireEvent.change(screen.getByLabelText("Minimum condition"), { target: { value: "date-inclusive" } });
    fireEvent.change(screen.getByLabelText("Minimum date"), { target: { value: "2001-02-03" } });
    fireEvent.click(screen.getByRole("button", { name: "Graph Beta" }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(screen.getByLabelText("Minimum date")).toHaveProperty("value", "2001-02-03");
  });

  it("reconciles a removed reference-bound selection to its owning Moment", async () => {
    const bounded = {
      ...alpha,
      specifications: [{
        id: "bound",
        kind: "bounded",
        provenance: { kind: "authored" },
        range: { minimum: {
          kind: "reference", reference: { kind: "moment", id: beta.entityId }, inclusive: true,
        } },
      }],
    } as Doc<"moments">;
    setData([bounded, beta]);
    const view = render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Graph Minimum bound for Alpha" }));
    setData([alpha, beta]);
    view.rerender(workspace());
    const inventory = screen.getByRole("complementary", { name: "Timeline inventory" });
    await waitFor(() =>
      expect(within(inventory).getByRole("button", { name: /Alpha/ }).getAttribute("aria-pressed")).toBe("true"),
    );
    expect(screen.queryByLabelText("Moment name")).toBeNull();
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
  });

  it("creates only after submit and selects the returned document when it arrives", async () => {
    const create = vi.fn().mockResolvedValue("new-id");
    mocks.mutations["moments:create"] = create;
    const view = render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));
    fireEvent.click(screen.getByRole("button", { name: "Moment" }));
    expect(create).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Moment name"), { target: { value: "New Moment" } });
    fireEvent.change(screen.getByLabelText("Initial authored specification"), { target: { value: "unresolved" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Moment" }));
    await screen.findByText(/Created successfully/);
    expect(create).toHaveBeenCalledOnce();
    setData([alpha, beta, moment("new-id", "New Moment", 3)]);
    view.rerender(workspace());
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy());
    const inventory = screen.getByRole("complementary", { name: "Timeline inventory" });
    expect(within(inventory).getByRole("button", { name: /New Moment/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps the creation draft and reports mutation errors", async () => {
    mocks.mutations["moments:create"] = vi.fn().mockRejectedValue(new Error("Cannot create Moment"));
    render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));
    fireEvent.click(screen.getByRole("button", { name: "Moment" }));
    fireEvent.change(screen.getByLabelText("Moment name"), { target: { value: "Unsaved" } });
    fireEvent.change(screen.getByLabelText("Initial authored specification"), { target: { value: "unresolved" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Moment" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Cannot create Moment");
    expect(screen.getByLabelText("Moment name")).toHaveProperty("value", "Unsaved");
  });

  it("creates an ordered calendar Duration without flattening its components", async () => {
    const create = vi.fn().mockResolvedValue("duration-id");
    mocks.mutations["durations:create"] = create;
    render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));
    fireEvent.click(screen.getByRole("button", { name: "Duration" }));
    fireEvent.change(screen.getByLabelText("Duration name"), { target: { value: "Interval" } });
    fireEvent.change(screen.getByLabelText("Duration step 1 value"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Duration step 1 unit"), { target: { value: "months" } });
    fireEvent.click(screen.getByRole("button", { name: "Add step" }));
    fireEvent.change(screen.getByLabelText("Duration step 2 value"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Duration" }));
    await screen.findByText(/Created successfully/);
    expect(create).toHaveBeenCalledWith({
      projectId: project._id,
      timelineId: timeline._id,
      name: "Interval",
      components: [{ unit: "months", value: 2 }, { unit: "days", value: 3 }],
    });
  });

  it("creates an order relationship using entity IDs and selects its returned record", async () => {
    const create = vi.fn().mockResolvedValue("order-document");
    mocks.mutations["momentConstraints:create"] = create;
    const view = render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));
    fireEvent.click(screen.getByRole("button", { name: "Relationship" }));
    fireEvent.click(screen.getByRole("button", { name: "Moment order" }));
    fireEvent.click(screen.getByRole("button", { name: "Create relationship" }));
    await screen.findByText(/Created successfully/);
    expect(create).toHaveBeenCalledWith({
      projectId: project._id, timelineId: timeline._id,
      subjectEntityId: "a", referenceEntityId: "b", relation: "before",
    });
    const order = {
      _id: "order-document", constraintId: "order-domain",
      subjectEntityId: "a", referenceEntityId: "b", relation: "before", createdAt: 3,
      provenance: { kind: "authored" },
    } as Doc<"momentConstraints">;
    setData([alpha, beta], [order]);
    view.rerender(workspace());
    const inventory = screen.getByRole("complementary", { name: "Timeline inventory" });
    await waitFor(() => expect(within(inventory).getByRole("button", {
      name: /Alpha is before Beta/,
    }).getAttribute("aria-pressed")).toBe("true"));
  });

  it("authors an exact duration offset through a Moment reference bound", async () => {
    const save = vi.fn().mockResolvedValue(null);
    mocks.mutations["moments:saveEditor"] = save;
    render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Graph Alpha" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const specification = screen.getByRole("group", { name: "Authored specification" });
    fireEvent.change(within(specification).getByLabelText("Specification type"), { target: { value: "bounded" } });
    fireEvent.change(within(specification).getByLabelText("Minimum condition"), { target: { value: "moment-inclusive" } });
    fireEvent.change(within(specification).getByLabelText("Minimum Moment"), { target: { value: "b" } });
    const durationSpecifications = within(specification).getAllByLabelText("Duration specification");
    fireEvent.change(durationSpecifications[0]!, { target: { value: "exact" } });
    fireEvent.change(within(specification).getByLabelText("Duration step 1 value"), { target: { value: "3" } });
    fireEvent.change(within(specification).getByLabelText("Duration step 1 unit"), { target: { value: "weeks" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({
      momentId: "a",
      changes: [{
        kind: "bounded",
        assertionId: "a-assertion",
        minimum: {
          kind: "reference",
          reference: { kind: "moment", id: "b" },
          inclusive: true,
          offset: {
        kind: "exact",
        expression: { components: [{ unit: "weeks", value: 3 }] },
        provenance: { kind: "authored" },
          },
        },
      }],
    })));
  });

  it("refreshes an untouched reference offset after editing the opposite bound", async () => {
    const save = vi.fn().mockResolvedValue(null);
    mocks.mutations["moments:saveEditor"] = save;
    const offset = (value: number) => ({
      kind: "exact" as const,
      expression: { components: [{ unit: "days" as const, value }] },
      provenance: { kind: "authored" as const },
    });
    const boundSpecification = {
      id: "a-assertion",
      kind: "bounded" as const,
      provenance: { kind: "authored" as const },
      range: {
        minimum: {
          kind: "reference" as const,
          reference: { kind: "moment" as const, id: beta.entityId },
          inclusive: true,
          offset: offset(1),
        },
        maximum: {
          kind: "reference" as const,
          reference: { kind: "moment" as const, id: beta.entityId },
          inclusive: true,
          offset: offset(1),
        },
      },
    };
    const bounded = {
      ...alpha,
      specifications: [boundSpecification],
    } as Doc<"moments">;
    setData([bounded, beta]);
    const view = render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Graph Alpha" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const specification = screen.getByRole("group", { name: "Authored specification" });
    const minimum = within(specification).getByRole("group", { name: "Minimum" });
    fireEvent.change(within(minimum).getByLabelText("Duration step 1 value"), { target: { value: "2" } });

    setData([{
      ...bounded,
      specifications: [{
        ...boundSpecification,
        range: {
          ...boundSpecification.range,
          maximum: {
            ...boundSpecification.range.maximum,
            offset: offset(3),
          },
        },
      }],
    }, beta]);
    view.rerender(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(save).toHaveBeenCalledWith({
      projectId: project._id,
      timelineId: timeline._id,
      momentId: alpha._id,
      name: "Alpha",
      changes: [{
        kind: "bounded",
        assertionId: "a-assertion",
        minimum: {
          kind: "reference",
          reference: { kind: "moment", id: beta.entityId },
          inclusive: true,
          offset: offset(2),
        },
        maximum: {
          kind: "reference",
          reference: { kind: "moment", id: beta.entityId },
          inclusive: true,
          offset: offset(3),
        },
      }],
    }));
  });

  it("preserves explicit offset removal while refreshing the opposite bound", async () => {
    const save = vi.fn().mockResolvedValue(null);
    mocks.mutations["moments:saveEditor"] = save;
    const offset = (value: number) => ({
      kind: "exact" as const,
      expression: { components: [{ unit: "days" as const, value }] },
      provenance: { kind: "authored" as const },
    });
    const boundSpecification = {
      id: "a-assertion",
      kind: "bounded" as const,
      provenance: { kind: "authored" as const },
      range: {
        minimum: {
          kind: "reference" as const,
          reference: { kind: "moment" as const, id: beta.entityId },
          inclusive: true,
          offset: offset(1),
        },
        maximum: {
          kind: "reference" as const,
          reference: { kind: "moment" as const, id: beta.entityId },
          inclusive: true,
          offset: offset(1),
        },
      },
    };
    const bounded = {
      ...alpha,
      specifications: [boundSpecification],
    } as Doc<"moments">;
    setData([bounded, beta]);
    const view = render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Graph Alpha" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const specification = screen.getByRole("group", { name: "Authored specification" });
    const minimum = within(specification).getByRole("group", { name: "Minimum" });
    fireEvent.change(within(minimum).getByLabelText("Duration specification"), { target: { value: "none" } });

    setData([{
      ...bounded,
      specifications: [{
        ...boundSpecification,
        range: {
          ...boundSpecification.range,
          maximum: {
            ...boundSpecification.range.maximum,
            offset: offset(3),
          },
        },
      }],
    }, beta]);
    view.rerender(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(save).toHaveBeenCalledWith({
      projectId: project._id,
      timelineId: timeline._id,
      momentId: alpha._id,
      name: "Alpha",
      changes: [{
        kind: "bounded",
        assertionId: "a-assertion",
        minimum: {
          kind: "reference",
          reference: { kind: "moment", id: beta.entityId },
          inclusive: true,
        },
        maximum: {
          kind: "reference",
          reference: { kind: "moment", id: beta.entityId },
          inclusive: true,
          offset: offset(3),
        },
      }],
    }));
  });

  it("treats a reverted reference offset as untouched", async () => {
    const save = vi.fn().mockResolvedValue(null);
    mocks.mutations["moments:saveEditor"] = save;
    const offset = (value: number) => ({
      kind: "exact" as const,
      expression: { components: [{ unit: "days" as const, value }] },
      provenance: { kind: "authored" as const },
    });
    const boundSpecification = {
      id: "a-assertion",
      kind: "bounded" as const,
      provenance: { kind: "authored" as const },
      range: {
        minimum: {
          kind: "reference" as const,
          reference: { kind: "moment" as const, id: beta.entityId },
          inclusive: true,
          offset: offset(1),
        },
        maximum: {
          kind: "reference" as const,
          reference: { kind: "moment" as const, id: beta.entityId },
          inclusive: true,
          offset: offset(1),
        },
      },
    };
    const bounded = {
      ...alpha,
      specifications: [boundSpecification],
    } as Doc<"moments">;
    setData([bounded, beta]);
    const view = render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Graph Alpha" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const specification = screen.getByRole("group", { name: "Authored specification" });
    const minimum = within(specification).getByRole("group", { name: "Minimum" });
    const maximum = within(specification).getByRole("group", { name: "Maximum" });
    fireEvent.change(within(minimum).getByLabelText("Duration step 1 value"), { target: { value: "2" } });
    fireEvent.change(within(minimum).getByLabelText("Duration step 1 value"), { target: { value: "1" } });
    fireEvent.change(within(maximum).getByLabelText("Duration step 1 value"), { target: { value: "2" } });

    setData([{
      ...bounded,
      specifications: [{
        ...boundSpecification,
        range: {
          ...boundSpecification.range,
          minimum: {
            ...boundSpecification.range.minimum,
            offset: offset(3),
          },
        },
      }],
    }, beta]);
    view.rerender(workspace());
    expect(within(minimum).getByLabelText("Duration step 1 value")).toHaveProperty("value", "3");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(save).toHaveBeenCalledWith({
      projectId: project._id,
      timelineId: timeline._id,
      momentId: alpha._id,
      name: "Alpha",
      changes: [{
        kind: "bounded",
        assertionId: "a-assertion",
        minimum: {
          kind: "reference",
          reference: { kind: "moment", id: beta.entityId },
          inclusive: true,
          offset: offset(3),
        },
        maximum: {
          kind: "reference",
          reference: { kind: "moment", id: beta.entityId },
          inclusive: true,
          offset: offset(2),
        },
      }],
    }));
  });

  it.each(["minimum", "maximum"] as const)(
    "preserves a %s offset reset through an endpoint condition change",
    async (side) => {
      const save = vi.fn().mockResolvedValue(null);
      mocks.mutations["moments:saveEditor"] = save;
      const offset = {
        kind: "exact" as const,
        expression: { components: [{ unit: "days" as const, value: 1 }] },
        provenance: { kind: "authored" as const },
      };
      const reference = {
        kind: "reference" as const,
        reference: { kind: "moment" as const, id: beta.entityId },
        inclusive: true,
        offset,
      };
      const boundSpecification = {
        id: "a-assertion",
        kind: "bounded" as const,
        provenance: { kind: "authored" as const },
        range: { minimum: reference, maximum: reference },
      };
      setData([{
        ...alpha,
        specifications: [boundSpecification],
      }, beta]);
      render(workspace());
      fireEvent.click(screen.getByRole("button", { name: "Graph Alpha" }));
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      const specification = screen.getByRole("group", { name: "Authored specification" });
      const label = side === "minimum" ? "Minimum" : "Maximum";
      const endpoint = within(specification).getByRole("group", { name: label });
      fireEvent.change(within(endpoint).getByLabelText(`${label} condition`), {
        target: { value: "none" },
      });
      fireEvent.change(within(endpoint).getByLabelText(`${label} condition`), {
        target: { value: "moment-inclusive" },
      });
      fireEvent.change(within(endpoint).getByLabelText(`${label} Moment`), {
        target: { value: beta.entityId },
      });
      expect(within(endpoint).getByLabelText("Duration specification")).toHaveProperty("value", "none");
      fireEvent.click(screen.getByRole("button", { name: "Save" }));

      const withoutOffset = {
        kind: "reference" as const,
        reference: { kind: "moment" as const, id: beta.entityId },
        inclusive: true,
      };
      await waitFor(() => expect(save).toHaveBeenCalledWith({
        projectId: project._id,
        timelineId: timeline._id,
        momentId: alpha._id,
        name: "Alpha",
        changes: [{
          kind: "bounded",
          assertionId: "a-assertion",
          minimum: side === "minimum" ? withoutOffset : reference,
          maximum: side === "maximum" ? withoutOffset : reference,
        }],
      }));
    },
  );

  it("refreshes an offset after changing only reference inclusivity", async () => {
    const save = vi.fn().mockResolvedValue(null);
    mocks.mutations["moments:saveEditor"] = save;
    const offset = (value: number) => ({
      kind: "exact" as const,
      expression: { components: [{ unit: "days" as const, value }] },
      provenance: { kind: "authored" as const },
    });
    const boundSpecification = {
      id: "a-assertion",
      kind: "bounded" as const,
      provenance: { kind: "authored" as const },
      range: {
        minimum: {
          kind: "reference" as const,
          reference: { kind: "moment" as const, id: beta.entityId },
          inclusive: true,
          offset: offset(1),
        },
      },
    };
    const bounded = {
      ...alpha,
      specifications: [boundSpecification],
    } as Doc<"moments">;
    setData([bounded, beta]);
    const view = render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Graph Alpha" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const specification = screen.getByRole("group", { name: "Authored specification" });
    fireEvent.change(within(specification).getByLabelText("Minimum condition"), {
      target: { value: "moment-exclusive" },
    });

    setData([{
      ...bounded,
      specifications: [{
        ...boundSpecification,
        range: {
          minimum: {
            ...boundSpecification.range.minimum,
            offset: offset(3),
          },
        },
      }],
    }, beta]);
    view.rerender(workspace());
    const minimum = within(specification).getByRole("group", { name: "Minimum" });
    expect(within(minimum).getByLabelText("Duration step 1 value")).toHaveProperty("value", "3");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(save).toHaveBeenCalledWith({
      projectId: project._id,
      timelineId: timeline._id,
      momentId: alpha._id,
      name: "Alpha",
      changes: [{
        kind: "bounded",
        assertionId: "a-assertion",
        minimum: {
          kind: "reference",
          reference: { kind: "moment", id: beta.entityId },
          inclusive: false,
          offset: offset(3),
        },
      }],
    }));
  });

  it("blocks selection changes while creation is in flight", async () => {
    let resolveCreate: (id: string) => void = () => { throw new Error("Missing resolver"); };
    mocks.mutations["moments:create"] = vi.fn().mockReturnValue(new Promise<string>((resolve) => {
      resolveCreate = resolve;
    }));
    render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));
    fireEvent.click(screen.getByRole("button", { name: "Moment" }));
    fireEvent.change(screen.getByLabelText("Moment name"), { target: { value: "Pending" } });
    fireEvent.change(screen.getByLabelText("Initial authored specification"), { target: { value: "unresolved" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Moment" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Add item" })).toHaveProperty("disabled", true));
    fireEvent.click(screen.getByRole("button", { name: "Graph Beta" }));
    expect(screen.getByLabelText("Moment name")).toHaveProperty("value", "Pending");
    await act(async () => {
      resolveCreate("new-id");
      await Promise.resolve();
    });
    expect(await screen.findByText(/Created successfully/)).toBeTruthy();
  });

  it("uses the same group filter for inventory and graph without altering relationships", () => {
    const group = { _id: "group-one", projectId: project._id, name: "One" } as Doc<"groups">;
    mocks.groups = [group];
    const grouped = { ...alpha, groupId: group._id };
    const order = {
      _id: "order", ...scope, constraintId: "order", subjectEntityId: "a",
      referenceEntityId: "b", relation: "before", createdAt: 3, updatedAt: 3,
      provenance: { kind: "authored" },
    } as Doc<"momentConstraints">;
    setData([grouped, beta], [order]);
    render(workspace());
    const graph = screen.getByTestId("workspace-graph");
    const allGroupsKey = graph.getAttribute("data-group-filter");
    expandWorkspaceControls();
    fireEvent.click(screen.getByRole("tab", { name: "Groups" }));
    fireEvent.click(screen.getByLabelText("One"));
    expect(graph.getAttribute("data-group-filter")).not.toBe(allGroupsKey);
    expect(screen.getByRole("button", { name: "Graph Alpha" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Graph Beta" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Graph Alpha is before Beta" })).toBeNull();
    const inventory = screen.getByRole("complementary", { name: "Timeline inventory" });
    expect(within(inventory).getByRole("button", { name: /Alpha/ })).toBeTruthy();
    expect(within(inventory).queryByRole("button", { name: /Beta/ })).toBeNull();
    const options = screen.getByRole("button", { name: "Search, sort, and filter options" });
    fireEvent.click(options);
    expect(screen.queryByLabelText("One")).toBeNull();
    expect(options.getAttribute("aria-description")).toBe("Group filters active");
    expect(screen.queryByRole("button", { name: "Graph Beta" })).toBeNull();
    expandWorkspaceControls();
    expect(screen.getByRole("tab", { name: "Groups, filters active" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByLabelText("One")).toHaveProperty("checked", true);
    fireEvent.click(screen.getByRole("tab", { name: "Search & sort" }));
    expect(screen.getByRole("tab", { name: "Groups, filters active" })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Groups, filters active" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(graph.getAttribute("data-group-filter")).toBe(allGroupsKey);
    expect(screen.getByRole("button", { name: "Graph Beta" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Graph Alpha is before Beta" })).toBeTruthy();
  });

  it("keeps a dirty editor and filter unchanged when hiding it is cancelled", () => {
    const group = { _id: "group-one", projectId: project._id, name: "One" } as Doc<"groups">;
    mocks.groups = [group];
    setData([{ ...alpha, groupId: group._id }, beta]);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(workspace());
    const graph = screen.getByTestId("workspace-graph");
    const allGroupsKey = graph.getAttribute("data-group-filter");
    fireEvent.click(screen.getByRole("button", { name: "Graph Beta" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Moment name"), { target: { value: "Draft" } });
    expandWorkspaceControls();
    fireEvent.click(screen.getByRole("tab", { name: "Groups" }));
    fireEvent.click(screen.getByLabelText("One"));
    expect(confirm).toHaveBeenCalled();
    expect(graph.getAttribute("data-group-filter")).toBe(allGroupsKey);
    expect(screen.getByLabelText("Moment name")).toHaveProperty("value", "Draft");
    expect(screen.getByLabelText("One")).toHaveProperty("checked", false);
    expect(screen.getByRole("button", { name: "Graph Beta" })).toBeTruthy();
  });

  it("waits for complete data before pruning a filter whose group disappeared", async () => {
    const group = { _id: "group-one", projectId: project._id, name: "One" } as Doc<"groups">;
    mocks.groups = [group];
    setData([{ ...alpha, groupId: group._id }, beta]);
    const view = render(workspace());
    expandWorkspaceControls();
    fireEvent.click(screen.getByRole("tab", { name: "Groups" }));
    fireEvent.click(screen.getByLabelText("One"));
    setData([beta], [], [], [], false);
    mocks.groupStatus = "LoadingMore";
    view.rerender(workspace());
    expect(screen.getByRole("tab", { name: "Groups, filters active" })).toBeTruthy();
    setData([beta]);
    mocks.groupStatus = "Exhausted";
    view.rerender(workspace());
    await waitFor(() => expect(screen.getByRole("tab", { name: "Groups" })).toBeTruthy());
  });

  it("preserves dirty edits when a reactive group reassignment hides the item", () => {
    const group = { _id: "group-one", projectId: project._id, name: "One" } as Doc<"groups">;
    mocks.groups = [group];
    setData([{ ...alpha, groupId: group._id }, beta]);
    const view = render(workspace());
    expandWorkspaceControls();
    fireEvent.click(screen.getByRole("tab", { name: "Groups" }));
    fireEvent.click(screen.getByLabelText("Unassigned"));
    fireEvent.click(screen.getByRole("button", { name: "Graph Beta" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Moment name"), { target: { value: "Draft" } });
    setData([{ ...alpha, groupId: group._id }, { ...beta, groupId: group._id }, moment("c", "Unassigned", 4)]);
    view.rerender(workspace());
    expect(screen.getByText("This item is hidden by the active group filters.")).toBeTruthy();
    expect(screen.getByLabelText("Moment name")).toHaveProperty("value", "Draft");
    expect(screen.queryByRole("button", { name: "Graph Beta" })).toBeNull();
  });

  it("allows grouping a selected entity and blocks navigation while saving", async () => {
    const group = { _id: "group-one", projectId: project._id, name: "One" } as Doc<"groups">;
    mocks.groups = [group];
    let finish: (value: null) => void = () => { throw new Error("Missing resolver"); };
    const assign = vi.fn().mockReturnValue(new Promise<null>((resolve) => { finish = resolve; }));
    mocks.mutations["groups:assignMoment"] = assign;
    render(workspace());
    fireEvent.click(screen.getByRole("button", { name: "Graph Alpha" }));
    fireEvent.change(screen.getByLabelText("Group for moment"), { target: { value: group._id } });
    expect(assign).toHaveBeenCalledWith({ projectId: project._id, momentId: alpha._id, groupId: group._id });
    expect(screen.getByRole("button", { name: "Back to timelines" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "Edit" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByLabelText("Group for moment")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Graph Beta" }));
    expect(screen.getByRole("heading", { name: "Alpha", level: 2 })).toBeTruthy();
    await act(async () => { finish(null); await Promise.resolve(); });
    expect(screen.getByRole("button", { name: "Back to timelines" })).toHaveProperty("disabled", false);
    expect(screen.getByRole("button", { name: "Edit" })).toHaveProperty("disabled", false);
  });

  it("keeps a newly created unassigned item selected when a group filter hides it", async () => {
    const group = { _id: "group-one", projectId: project._id, name: "One" } as Doc<"groups">;
    mocks.groups = [group];
    const grouped = { ...alpha, groupId: group._id };
    setData([grouped, beta]);
    mocks.mutations["moments:create"] = vi.fn().mockResolvedValue("new-id");
    const view = render(workspace());
    expandWorkspaceControls();
    fireEvent.click(screen.getByRole("tab", { name: "Groups" }));
    fireEvent.click(screen.getByLabelText("One"));
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));
    fireEvent.click(screen.getByRole("button", { name: "Moment" }));
    fireEvent.change(screen.getByLabelText("Moment name"), { target: { value: "New Moment" } });
    fireEvent.change(screen.getByLabelText("Initial authored specification"), { target: { value: "unresolved" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Moment" }));
    await screen.findByText(/Created successfully/);

    setData([grouped, beta, moment("new-id", "New Moment", 3)]);
    view.rerender(workspace());
    const inventory = screen.getByRole("complementary", { name: "Timeline inventory" });
    await waitFor(() => expect(within(inventory).getByRole("button", { name: /New Moment/ })
      .getAttribute("aria-pressed")).toBe("true"));
    expect(screen.getByLabelText("Group for moment")).toBeTruthy();
    expect(screen.getByLabelText("One")).toHaveProperty("checked", false);
  });

  it("opens project group management from the workspace", () => {
    render(workspace());
    expandWorkspaceControls();
    fireEvent.click(screen.getByRole("tab", { name: "Groups" }));
    fireEvent.click(screen.getByRole("button", { name: "Manage groups" }));
    expect(screen.getByRole("dialog", { name: "Manage project groups" })).toBeTruthy();
    expect(screen.getByLabelText("Group name")).toBeTruthy();
  });
});
