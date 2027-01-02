// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Doc } from "../../../convex/_generated/dataModel";
import { WorkspaceGraph } from "./WorkspaceGraph";
import { selectionKey, type GraphNode, type WorkspaceSelection } from "./workspaceModel";

const flow = vi.hoisted(() => ({
  fitViewQueued: false,
  viewportInitialized: true,
  width: 600,
  height: 400,
  getNode: vi.fn<(id: string) => {
    internals: { positionAbsolute: { x: number; y: number } };
    measured: { width: number; height: number };
  } | undefined>(),
  getViewport: vi.fn(() => ({ x: -500, y: 0, zoom: 0.65 })),
  fitBounds: vi.fn().mockResolvedValue(true),
  setCenter: vi.fn().mockResolvedValue(true),
}));

vi.mock("@xyflow/react", async (importOriginal) => ({
  ...await importOriginal<typeof import("@xyflow/react")>(),
  ReactFlow: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Controls: () => null,
  useOptionsStore: (selector: (state: { fitViewQueued: boolean }) => boolean) => selector(flow),
  useViewportStore: (selector: (state: { width: number; height: number }) => number) => selector(flow),
  useReactFlow: () => flow,
  useInternalNode: (id: string) => flow.getNode(id),
}));

const alpha: WorkspaceSelection = { kind: "moment", id: "alpha" as Doc<"moments">["_id"] };
const beta: WorkspaceSelection = { kind: "duration", id: "beta" as Doc<"durations">["_id"] };
const node = (selection: WorkspaceSelection): GraphNode => ({
  id: selectionKey(selection),
  label: selection.kind,
  subtitle: "",
  kind: selection.kind === "moment" ? "moment" : "duration",
  selection,
});
const onSelect = vi.fn();

beforeEach(() => {
  flow.fitViewQueued = false;
  flow.viewportInitialized = true;
  flow.getNode.mockReset().mockReturnValue({
    internals: { positionAbsolute: { x: 100, y: 200 } },
    measured: { width: 220, height: 84 },
  });
  flow.width = 600;
  flow.height = 400;
  flow.getViewport.mockReset().mockReturnValue({ x: -500, y: 0, zoom: 0.65 });
  flow.fitBounds.mockClear();
  flow.setCenter.mockClear();
});
afterEach(cleanup);

describe("workspace graph selection centering", () => {
  it("does not recenter when a selected node is fully or partially visible", () => {
    flow.getViewport.mockReturnValue({ x: 0, y: 0, zoom: 0.65 });
    const nodes = [node(alpha), node(beta)];
    const view = render(<WorkspaceGraph nodes={nodes} links={[]} selected={alpha}
      onSelect={onSelect} incomplete={false} />);
    expect(flow.setCenter).not.toHaveBeenCalled();
    flow.getViewport.mockReturnValue({ x: -200, y: 0, zoom: 0.65 });
    view.rerender(<WorkspaceGraph nodes={nodes} links={[]} selected={beta}
      onSelect={onSelect} incomplete={false} />);
    expect(flow.setCenter).not.toHaveBeenCalled();
    flow.getViewport.mockReturnValue({ x: -500, y: 0, zoom: 0.65 });
    view.rerender(<WorkspaceGraph nodes={[...nodes]} links={[]} selected={beta}
      onSelect={onSelect} incomplete />);
    expect(flow.setCenter).not.toHaveBeenCalled();
  });

  it("waits for the graph viewport to have dimensions", () => {
    flow.width = 0;
    const nodes = [node(alpha)];
    const view = render(<WorkspaceGraph nodes={nodes} links={[]} selected={alpha}
      onSelect={onSelect} incomplete={false} />);
    expect(flow.setCenter).not.toHaveBeenCalled();
    flow.width = 600;
    view.rerender(<WorkspaceGraph nodes={nodes} links={[]} selected={alpha}
      onSelect={onSelect} incomplete={false} />);
    expect(flow.setCenter).toHaveBeenCalledOnce();
  });

  it("centers changed selections at the current zoom without refocusing on unrelated updates", () => {
    const nodes = [node(alpha), node(beta)];
    const view = render(<WorkspaceGraph nodes={nodes} links={[]} selected={alpha}
      onSelect={onSelect} incomplete={false} />);
    expect(flow.setCenter).toHaveBeenCalledWith(210, 242, { zoom: 0.65, duration: 200 });
    view.rerender(<WorkspaceGraph nodes={[...nodes]} links={[]} selected={alpha}
      onSelect={onSelect} incomplete />);
    expect(flow.setCenter).toHaveBeenCalledTimes(1);
    view.rerender(<WorkspaceGraph nodes={nodes} links={[]} selected={beta}
      onSelect={onSelect} incomplete={false} />);
    expect(flow.getNode).toHaveBeenLastCalledWith(selectionKey(beta));
    expect(flow.setCenter).toHaveBeenCalledTimes(2);
    view.rerender(<WorkspaceGraph nodes={nodes} links={[]} selected={null}
      onSelect={onSelect} incomplete={false} />);
    expect(flow.setCenter).toHaveBeenCalledTimes(2);
  });

  it("waits for the selected node and viewport to become available", () => {
    flow.viewportInitialized = false;
    const view = render(<WorkspaceGraph nodes={[]} links={[]} selected={alpha}
      onSelect={onSelect} incomplete />);
    expect(flow.setCenter).not.toHaveBeenCalled();
    flow.viewportInitialized = true;
    view.rerender(<WorkspaceGraph nodes={[node(alpha)]} links={[]} selected={alpha}
      onSelect={onSelect} incomplete={false} />);
    expect(flow.setCenter).toHaveBeenCalledOnce();
  });

  it("waits for the initial fit without requiring every controlled node to be measured", () => {
    flow.fitViewQueued = true;
    const nodes = [node(alpha)];
    const view = render(<WorkspaceGraph nodes={nodes} links={[]} selected={alpha}
      onSelect={onSelect} incomplete={false} />);
    expect(flow.setCenter).not.toHaveBeenCalled();
    flow.fitViewQueued = false;
    view.rerender(<WorkspaceGraph nodes={nodes} links={[]} selected={alpha}
      onSelect={onSelect} incomplete={false} />);
    expect(flow.setCenter).toHaveBeenCalledOnce();
  });

  it("waits for the selected node to reach the React Flow store", () => {
    flow.getNode.mockReturnValueOnce(undefined);
    const nodes = [node(alpha)];
    const view = render(<WorkspaceGraph nodes={nodes} links={[]} selected={alpha}
      onSelect={onSelect} incomplete={false} />);
    expect(flow.setCenter).not.toHaveBeenCalled();
    view.rerender(<WorkspaceGraph nodes={nodes} links={[]} selected={alpha}
      onSelect={onSelect} incomplete={false} />);
    expect(flow.setCenter).toHaveBeenCalledOnce();
  });

  it("fits only when a group filter changes the visible nodes", () => {
    const nodes = [node(alpha), node(beta)];
    const view = render(<WorkspaceGraph nodes={nodes} links={[]} selected={null}
      onSelect={onSelect} incomplete={false} groupFilterKey="all" />);
    view.rerender(<WorkspaceGraph nodes={[...nodes]} links={[]} selected={null}
      onSelect={onSelect} incomplete={false} groupFilterKey="all" />);
    view.rerender(<WorkspaceGraph nodes={nodes} links={[]} selected={null}
      onSelect={onSelect} incomplete={false} groupFilterKey="same-nodes" />);
    expect(flow.fitBounds).not.toHaveBeenCalled();

    view.rerender(<WorkspaceGraph nodes={[node(alpha)]} links={[]} selected={alpha}
      onSelect={onSelect} incomplete={false} groupFilterKey="one-group" />);
    expect(flow.fitBounds).toHaveBeenCalledWith({ x: 24, y: 24, width: 220, height: 84 });
    expect(flow.setCenter).not.toHaveBeenCalled();
    view.rerender(<WorkspaceGraph nodes={[]} links={[]} selected={null}
      onSelect={onSelect} incomplete={false} groupFilterKey="empty" />);
    expect(flow.fitBounds).toHaveBeenCalledTimes(1);
    view.rerender(<WorkspaceGraph nodes={nodes} links={[]} selected={null}
      onSelect={onSelect} incomplete={false} groupFilterKey="all" />);
    expect(flow.fitBounds).toHaveBeenCalledTimes(2);
  });

  it("waits for the viewport and initial fit before fitting a filtered graph", () => {
    flow.viewportInitialized = false;
    flow.fitViewQueued = true;
    const view = render(<WorkspaceGraph nodes={[node(alpha), node(beta)]} links={[]} selected={null}
      onSelect={onSelect} incomplete={false} groupFilterKey="all" />);
    view.rerender(<WorkspaceGraph nodes={[node(alpha)]} links={[]} selected={null}
      onSelect={onSelect} incomplete={false} groupFilterKey="group" />);
    expect(flow.fitBounds).not.toHaveBeenCalled();
    flow.viewportInitialized = true;
    view.rerender(<WorkspaceGraph nodes={[node(alpha)]} links={[]} selected={alpha}
      onSelect={onSelect} incomplete={false} groupFilterKey="group" />);
    expect(flow.fitBounds).not.toHaveBeenCalled();
    flow.fitViewQueued = false;
    view.rerender(<WorkspaceGraph nodes={[node(alpha)]} links={[]} selected={alpha}
      onSelect={onSelect} incomplete={false} groupFilterKey="group" />);
    expect(flow.fitBounds).toHaveBeenCalledOnce();
    view.rerender(<WorkspaceGraph nodes={[node(alpha)]} links={[]} selected={alpha}
      onSelect={onSelect} incomplete={false} groupFilterKey="group" />);
    expect(flow.setCenter).not.toHaveBeenCalled();
  });
});
