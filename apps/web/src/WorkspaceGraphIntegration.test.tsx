// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, assert, beforeEach, expect, it, vi } from "vitest";
import type { Doc } from "../../../convex/_generated/dataModel";
import { projectWorkspaceGraph, WorkspaceGraph } from "./WorkspaceGraph";
import { selectionKey, type GraphNode, type WorkspaceSelection } from "./workspaceModel";

class TestResizeObserver {
  constructor(private callback: ResizeObserverCallback) {}

  observe(target: Element) {
    queueMicrotask(() => this.callback([{ target } as ResizeObserverEntry], this));
  }

  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", TestResizeObserver);
  vi.stubGlobal("DOMMatrixReadOnly", class {
    m22: number;
    constructor(transform: string) {
      this.m22 = Number(/scale\(([-.\d]+)\)/.exec(transform)?.[1] ?? 1);
    }
  });
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this.classList.contains("react-flow__node") ? 220 : 600;
  });
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.classList.contains("react-flow__node") ? 84 : 400;
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("keeps visible selections still and centers an offscreen node", async () => {
  const selections: WorkspaceSelection[] = Array.from({ length: 10 }, (_, index) => ({
    kind: "moment",
    id: `moment-${index}` as Doc<"moments">["_id"],
  }));
  const nodes: GraphNode[] = selections.map((selection, index) => ({
    id: selectionKey(selection),
    selection,
    kind: "moment",
    label: `Moment ${index}`,
    subtitle: "",
  }));
  const onSelect = vi.fn();
  const view = render(<div style={{ width: 600, height: 400 }}>
    <WorkspaceGraph nodes={nodes} links={[]} selected={null} onSelect={onSelect} incomplete={false} />
  </div>);
  const viewport = view.container.querySelector<HTMLElement>(".react-flow__viewport");
  assert(viewport !== null);
  await waitFor(() => expect(viewport.style.transform).not.toBe("translate(0px,0px) scale(1)"));
  const overview = viewport.style.transform;
  view.rerender(<div style={{ width: 600, height: 400 }}>
    <WorkspaceGraph nodes={nodes} links={[]} selected={selections[0]!} onSelect={onSelect} incomplete={false} />
  </div>);
  expect(viewport.style.transform).toBe(overview);
  const before = viewport.style.transform;
  const initialZoom = /scale\(([-.\d]+)\)/.exec(before)?.[1];
  const selection = selections[9]!;
  view.rerender(<div style={{ width: 600, height: 400 }}>
    <WorkspaceGraph nodes={nodes} links={[]} selected={selection} onSelect={onSelect} incomplete={false} />
  </div>);
  await waitFor(() => expect(viewport.style.transform).not.toBe(before));
  const target = projectWorkspaceGraph(nodes, [], selection).nodes.find(
    (item) => item.id === selectionKey(selection),
  )!;
  await waitFor(() => {
    const transform = /translate\(([-.\d]+)px,\s*([-.\d]+)px\) scale\(([-.\d]+)\)/.exec(viewport.style.transform);
    assert(transform !== null);
    const [, x, y, zoom] = transform;
    expect(zoom).toBe(initialZoom);
    expect(Number(x) + (target.position.x + 110) * Number(zoom)).toBeCloseTo(300, 0);
    expect(Number(y) + (target.position.y + 42) * Number(zoom)).toBeCloseTo(200, 0);
  });
});

it("fits the updated graph when group filtering hides and restores nodes", async () => {
  const nodes: GraphNode[] = Array.from({ length: 8 }, (_, index) => {
    const selection: WorkspaceSelection = {
      kind: "moment",
      id: `filtered-${index}` as Doc<"moments">["_id"],
    };
    return {
      id: selectionKey(selection),
      selection,
      kind: "moment",
      label: `Moment ${index}`,
      subtitle: "",
    };
  });
  const onSelect = vi.fn();
  const graph = (visibleNodes: GraphNode[], groupFilterKey: string) => (
    <div style={{ width: 600, height: 400 }}>
      <WorkspaceGraph nodes={visibleNodes} links={[]} selected={null} onSelect={onSelect}
        incomplete={false} groupFilterKey={groupFilterKey} />
    </div>
  );
  const view = render(graph(nodes, "all"));
  const viewport = view.container.querySelector<HTMLElement>(".react-flow__viewport");
  assert(viewport !== null);
  await waitFor(() => expect(view.container.querySelectorAll(".react-flow__node")).toHaveLength(8));
  fireEvent.click(screen.getByRole("button", { name: "Fit View" }));
  await waitFor(() => {
    const zoom = /scale\(([-.\d]+)\)/.exec(viewport.style.transform)?.[1];
    expect(Number(zoom)).toBeLessThan(1);
  });
  const overview = viewport.style.transform;

  const filtered = nodes.slice(0, 2);
  view.rerender(graph(filtered, "group"));
  await waitFor(() => expect(viewport.style.transform).not.toBe(overview));
  const fitted = viewport.style.transform;
  const layout = projectWorkspaceGraph(filtered, [], null).nodes;
  const left = Math.min(...layout.map((item) => item.position.x));
  const right = Math.max(...layout.map((item) => item.position.x + 220));
  await waitFor(() => {
    const transform = /translate\(([-.\d]+)px,\s*([-.\d]+)px\) scale\(([-.\d]+)\)/.exec(viewport.style.transform);
    assert(transform !== null);
    expect(Math.abs(Number(transform[1]) + (left + right) / 2 * Number(transform[3]) - 300)).toBeLessThan(2);
  });

  view.rerender(graph(nodes, "all"));
  await waitFor(() => expect(viewport.style.transform).not.toBe(fitted));
  await waitFor(() => expect(viewport.style.transform).toBe(overview));
});
