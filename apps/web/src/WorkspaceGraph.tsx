import dagre from "@dagrejs/dagre";
import {
  Controls,
  Handle,
  Position,
  ReactFlow,
  useInternalNode,
  useOptionsStore,
  useReactFlow,
  useViewportStore,
  type Edge,
  type Node,
  type NodeProps,
  type Rect,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useEffect, useMemo, useRef } from "react";
import type { GraphLink, GraphNode, WorkspaceSelection } from "./workspaceModel";
import { selectionKey } from "./workspaceModel";
import { sortChronologically } from "./workspaceOrdering";
import "./WorkspaceGraph.css";

const nodeWidth = 220;
const nodeHeight = 84;

type WorkspaceFlowNodeData = {
  graphNode: GraphNode;
  onSelect: (selection: WorkspaceSelection) => void;
};

export type WorkspaceFlowNode = Node<WorkspaceFlowNodeData, "workspace">;
export type WorkspaceFlowEdge = Edge;

export type WorkspaceGraphProps = {
  nodes: readonly GraphNode[];
  links: readonly GraphLink[];
  selected: WorkspaceSelection | null;
  onSelect: (selection: WorkspaceSelection) => void;
  incomplete: boolean;
  groupFilterKey?: string;
};

export function projectWorkspaceGraph(
  nodes: readonly GraphNode[],
  links: readonly GraphLink[],
  selected: WorkspaceSelection | null,
  onSelect: (selection: WorkspaceSelection) => void = () => undefined,
): { nodes: WorkspaceFlowNode[]; edges: WorkspaceFlowEdge[] } {
  const graph = new dagre.graphlib.Graph({ multigraph: true });
  graph.setGraph({
    rankdir: "TB",
    nodesep: 56,
    ranksep: 76,
    marginx: 24,
    marginy: 24,
  });
  graph.setDefaultEdgeLabel(() => ({}));

  const orderedNodes = sortChronologically(
    nodes,
    (node) => node.chronologicalDate,
    (node) => node.id,
  );
  for (const node of orderedNodes) {
    graph.setNode(node.id, { width: nodeWidth, height: nodeHeight });
  }

  const nodeIds = new Set(nodes.map((node) => node.id));
  for (const link of links) {
    if (nodeIds.has(link.source) && nodeIds.has(link.target)) {
      graph.setEdge(link.source, link.target, { label: link.label }, link.id);
    }
  }

  dagre.layout(graph);
  const selectedKey = selected === null ? null : selectionKey(selected);

  return {
    nodes: nodes.map((node) => {
      const layout = graph.node(node.id) as { x: number; y: number } | undefined;
      const selectable = node.kind !== "missing" && node.selection !== undefined;
      return {
        id: node.id,
        type: "workspace",
        position: {
          x: (layout?.x ?? nodeWidth / 2) - nodeWidth / 2,
          y: (layout?.y ?? nodeHeight / 2) - nodeHeight / 2,
        },
        width: nodeWidth,
        height: nodeHeight,
        data: { graphNode: node, onSelect },
        draggable: false,
        selectable: false,
        connectable: false,
        focusable: selectable,
        selected: node.selection !== undefined && selectedKey === selectionKey(node.selection),
      };
    }),
    edges: links.map((link) => ({
      id: link.id,
      source: link.source,
      target: link.target,
      label: link.label,
      ariaLabel: link.label,
      type: "smoothstep",
      selectable: false,
      focusable: false,
      deletable: false,
    })),
  };
}

function WorkspaceGraphNode({ data, selected }: NodeProps<WorkspaceFlowNode>) {
  const { graphNode, onSelect } = data;
  const selectable = graphNode.kind !== "missing" && graphNode.selection !== undefined;
  const label = `${graphNode.kind}: ${graphNode.label}${graphNode.subtitle
    ? `. ${graphNode.subtitle}` : ""}`;

  return (
    <div className={`workspace-graph-node workspace-graph-node--${graphNode.kind}`}
      data-selected={selected ? "true" : "false"}>
      <Handle type="target" position={Position.Top} isConnectable={false} />
      {selectable && graphNode.selection !== undefined ? (
        <button
          type="button"
          className="workspace-graph-node__button"
          aria-label={`Select ${label}`}
          aria-pressed={selected}
          onClick={(event) => {
            event.stopPropagation();
            if (graphNode.selection !== undefined) onSelect(graphNode.selection);
          }}
        >
          <span className="workspace-graph-node__kind">{graphNode.kind}</span>
          <strong>{graphNode.label}</strong>
          {graphNode.subtitle ? (
            <span className="workspace-graph-node__subtitle">{graphNode.subtitle}</span>
          ) : null}
        </button>
      ) : (
        <div className="workspace-graph-node__placeholder" aria-label={`Unavailable ${label}`}>
          <span className="workspace-graph-node__kind">Missing</span>
          <strong>{graphNode.label}</strong>
          {graphNode.subtitle ? (
            <span className="workspace-graph-node__subtitle">{graphNode.subtitle}</span>
          ) : null}
        </div>
      )}
      <Handle type="source" position={Position.Bottom} isConnectable={false} />
    </div>
  );
}

const nodeTypes = { workspace: WorkspaceGraphNode };

function GraphViewport({ selectedId, present, groupFilterKey, nodeKey, nodeCount, bounds }: {
  selectedId: string | null;
  present: boolean;
  groupFilterKey: string;
  nodeKey: string;
  nodeCount: number;
  bounds: Rect;
}) {
  const { fitBounds, getViewport, setCenter, viewportInitialized } = useReactFlow<WorkspaceFlowNode>();
  const node = useInternalNode<WorkspaceFlowNode>(selectedId ?? "");
  const fitViewQueued = useOptionsStore((state) => state.fitViewQueued);
  const viewportWidth = useViewportStore((state) => state.width);
  const viewportHeight = useViewportStore((state) => state.height);
  const focus = useRef<{ selection: string | null; done: boolean }>({ selection: null, done: false });
  const previousGraph = useRef({ groupFilterKey, nodeKey });
  const needsFit = useRef(false);

  useEffect(() => {
    const filterChanged = previousGraph.current.groupFilterKey !== groupFilterKey;
    const nodesChanged = previousGraph.current.nodeKey !== nodeKey;
    previousGraph.current = { groupFilterKey, nodeKey };
    if (filterChanged && nodesChanged) {
      needsFit.current = nodeCount > 0;
      focus.current = { selection: selectedId, done: true };
    }
    if (needsFit.current) {
      focus.current = { selection: selectedId, done: true };
      if (fitViewQueued || !viewportInitialized || viewportWidth <= 0 || viewportHeight <= 0) return;
      needsFit.current = false;
      void fitBounds(bounds);
      return;
    }
    if (focus.current.selection !== selectedId) {
      focus.current = { selection: selectedId, done: false };
    }
    if (selectedId === null || !present || fitViewQueued || !viewportInitialized ||
      viewportWidth <= 0 || viewportHeight <= 0 || focus.current.done) return;
    if (node === undefined) return;
    const width = node.measured?.width ?? node.width;
    const height = node.measured?.height ?? node.height;
    if (width === undefined || height === undefined) return;
    focus.current.done = true;
    const { x, y } = node.internals.positionAbsolute;
    const viewport = getViewport();
    const left = x * viewport.zoom + viewport.x;
    const top = y * viewport.zoom + viewport.y;
    if (left < viewportWidth && left + width * viewport.zoom > 0 &&
      top < viewportHeight && top + height * viewport.zoom > 0) return;
    void setCenter(x + width / 2, y + height / 2, {
      zoom: viewport.zoom,
      duration: 200,
    });
  }, [bounds, fitBounds, fitViewQueued, getViewport, groupFilterKey, node, nodeCount, nodeKey, present,
    selectedId, setCenter, viewportHeight, viewportInitialized, viewportWidth]);

  return null;
}

export function WorkspaceGraph({
  nodes,
  links,
  selected,
  onSelect,
  incomplete,
  groupFilterKey = "",
}: WorkspaceGraphProps) {
  const graph = useMemo(
    () => projectWorkspaceGraph(nodes, links, selected, onSelect),
    [links, nodes, onSelect, selected],
  );
  const selectedId = selected === null ? null : selectionKey(selected);
  const nodeKey = JSON.stringify(graph.nodes.map((node) => node.id).sort());
  const bounds = useMemo(() => {
    if (graph.nodes.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const node of graph.nodes) {
      left = Math.min(left, node.position.x);
      top = Math.min(top, node.position.y);
      right = Math.max(right, node.position.x + nodeWidth);
      bottom = Math.max(bottom, node.position.y + nodeHeight);
    }
    return { x: left, y: top, width: right - left, height: bottom - top };
  }, [graph.nodes]);

  return (
    <section className="workspace-graph" aria-label="Workspace dependency graph">
      <p className="workspace-graph__status" role="status">
        {incomplete
          ? "Incomplete data. The graph and missing-reference placeholders may change as remaining pages load."
          : "All graph data loaded."}
      </p>
      <div className="workspace-graph__canvas">
        <ReactFlow
          nodes={graph.nodes}
          edges={graph.edges}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={{ padding: 0.2 }}
          minZoom={0.1}
          maxZoom={2.5}
          nodesDraggable={false}
          nodesConnectable={false}
          edgesReconnectable={false}
          deleteKeyCode={null}
          selectionKeyCode={null}
          multiSelectionKeyCode={null}
          ariaLabelConfig={{
            "node.a11yDescription.default": "Use Tab to focus a graph item and Enter to select it.",
            "edge.a11yDescription.default": "Relationship: {{id}}",
          }}
        >
          <GraphViewport selectedId={selectedId} present={graph.nodes.some((node) => node.id === selectedId)}
            groupFilterKey={groupFilterKey} nodeKey={nodeKey} nodeCount={graph.nodes.length} bounds={bounds} />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
    </section>
  );
}
