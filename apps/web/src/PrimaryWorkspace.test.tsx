// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Doc } from "../../../convex/_generated/dataModel";
import { PrimaryWorkspace } from "./PrimaryWorkspace";
import type { GraphNode, WorkspaceSelection } from "./workspaceModel";

const mocks = vi.hoisted(() => ({
  data: {},
  mutations: {} as Record<string, ReturnType<typeof vi.fn>>,
}));

vi.mock("./useWorkspaceData", () => ({ useWorkspaceData: () => mocks.data }));
vi.mock("convex/react", () => ({
  useMutation: (reference: Parameters<typeof getFunctionName>[0]) =>
    mocks.mutations[getFunctionName(reference)] ?? vi.fn(),
}));
vi.mock("./WorkspaceFrame", () => ({
  WorkspaceFrame: ({ sidebar, editor, graph }: {
    sidebar: React.ReactNode; editor: React.ReactNode; graph: React.ReactNode;
  }) => <div>{sidebar}{editor}{graph}</div>,
}));
vi.mock("./WorkspaceGraph", () => ({
  WorkspaceGraph: ({ nodes, onSelect }: {
    nodes: GraphNode[]; onSelect: (selection: WorkspaceSelection) => void;
  }) => <div>{nodes.map((node) => node.selection ? (
    <button key={node.id} type="button" onClick={() => {
      if (node.selection) onSelect(node.selection);
    }}>Graph {node.label}</button>
  ) : null)}</div>,
}));

const project = { _id: "project", name: "Project" } as Doc<"projects">;
const timeline = { _id: "timeline", name: "Timeline" } as Doc<"timelines">;
const moment = (id: string, name: string, createdAt: number) => ({
  _id: id,
  entityId: id,
  name,
  createdAt,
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
) {
  const page = <T,>(results: T[]) => ({ results, status: "Exhausted", loadMore: vi.fn() });
  mocks.data = {
    moments: page(moments),
    orders: page(orders),
    durations: page(durations),
    durationConstraints: page(durationConstraints),
    complete,
  };
}

function workspace() {
  return <PrimaryWorkspace project={project} timeline={timeline} onBack={vi.fn()} />;
}

beforeEach(() => {
  setData([alpha, beta]);
  mocks.mutations = {};
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("primary workspace", () => {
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

    expect(within(inventory).getByRole("button", { name: /^Beta.*Unresolved/ })).toBeTruthy();
    setData([exactAlpha, beta], [], [duration], [constraint]);
    view.rerender(workspace());
    expect(within(inventory).getByRole("button", {
      name: /^Beta.*Derived: 2020-01-02/,
    })).toBeTruthy();
  });

  it("synchronizes graph selection and clears a search hiding the selected item", () => {
    render(workspace());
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
    fireEvent.change(screen.getByLabelText("Component 1 value"), { target: { value: "3" } });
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
    fireEvent.change(screen.getByLabelText("Component 1 value"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Component 1 unit"), { target: { value: "months" } });
    fireEvent.click(screen.getByRole("button", { name: "Add component" }));
    fireEvent.change(screen.getByLabelText("Component 2 value"), { target: { value: "3" } });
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
    fireEvent.change(within(specification).getByLabelText("Component 1 value"), { target: { value: "3" } });
    fireEvent.change(within(specification).getByLabelText("Component 1 unit"), { target: { value: "weeks" } });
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
    fireEvent.change(within(minimum).getByLabelText("Component 1 value"), { target: { value: "2" } });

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
    fireEvent.change(within(minimum).getByLabelText("Component 1 value"), { target: { value: "2" } });
    fireEvent.change(within(minimum).getByLabelText("Component 1 value"), { target: { value: "1" } });
    fireEvent.change(within(maximum).getByLabelText("Component 1 value"), { target: { value: "2" } });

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
    expect(within(minimum).getByLabelText("Component 1 value")).toHaveProperty("value", "3");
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
    expect(within(minimum).getByLabelText("Component 1 value")).toHaveProperty("value", "3");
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
});
