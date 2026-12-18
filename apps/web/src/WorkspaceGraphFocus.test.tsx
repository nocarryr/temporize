// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Doc } from "../../../convex/_generated/dataModel";
import { WorkspaceGraph } from "./WorkspaceGraph";
import { selectionKey, type GraphNode, type WorkspaceSelection } from "./workspaceModel";

const flow = vi.hoisted(() => ({
  fitViewQueued: false,
  viewportInitialized: true,
  getNode: vi.fn<(id: string) => {
    internals: { positionAbsolute: { x: number; y: number } };
    measured: { width: number; height: number };
  } | undefined>(),
  getZoom: vi.fn(() => 0.65),
  setCenter: vi.fn().mockResolvedValue(true),
}));

vi.mock("@xyflow/react", async (importOriginal) => ({
  ...await importOriginal<typeof import("@xyflow/react")>(),
  ReactFlow: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Controls: () => null,
  useOptionsStore: (selector: (state: { fitViewQueued: boolean }) => boolean) => selector(flow),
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
  flow.getZoom.mockClear();
  flow.setCenter.mockClear();
});
afterEach(cleanup);

describe("workspace graph selection centering", () => {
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
});
