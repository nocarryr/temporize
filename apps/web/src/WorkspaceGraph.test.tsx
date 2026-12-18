import { describe, expect, it } from "vitest";
import type { GraphLink, GraphNode } from "./workspaceModel";
import { projectWorkspaceGraph } from "./WorkspaceGraph";

const node = (id: string, kind: GraphNode["kind"] = "moment"): GraphNode => ({
  id,
  label: id.toUpperCase(),
  subtitle: `${kind} ${id}`,
  kind,
});

describe("projectWorkspaceGraph", () => {
  it("preserves cycles, self loops, parallel edges, and disconnected nodes", () => {
    const nodes = [node("a"), node("b"), node("c"), node("isolated")];
    const links: GraphLink[] = [
      { id: "a-b-1", source: "a", target: "b", label: "first" },
      { id: "b-a", source: "b", target: "a", label: "cycle" },
      { id: "a-a", source: "a", target: "a", label: "self" },
      { id: "a-b-2", source: "a", target: "b", label: "duplicate" },
      { id: "b-c", source: "b", target: "c", label: "continues" },
    ];

    const graph = projectWorkspaceGraph(nodes, links, null);

    expect(graph.nodes.map(({ id }) => id)).toEqual(nodes.map(({ id }) => id));
    expect(graph.edges.map(({ id }) => id)).toEqual(links.map(({ id }) => id));
    expect(graph.edges.filter(({ source, target }) => source === "a" && target === "b"))
      .toHaveLength(2);
    expect(graph.edges.filter(({ source, target }) => source === target)).toHaveLength(1);
    expect(graph.nodes.every(({ position }) =>
      Number.isFinite(position.x) && Number.isFinite(position.y))).toBe(true);
    expect(graph.nodes.find(({ id }) => id === "isolated")?.position).toBeDefined();
  });

  it("keeps links whose endpoints are not present in the current projection", () => {
    const links: GraphLink[] = [{
      id: "not-loaded",
      source: "known",
      target: "not-loaded",
      label: "pending endpoint",
    }];

    const graph = projectWorkspaceGraph([node("known")], links, null);

    expect(graph.nodes).toHaveLength(1);
    expect(graph.edges).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "not-loaded", source: "known", target: "not-loaded" }),
    ]));
  });

  it("projects type labels and makes missing nodes unselectable", () => {
    const graph = projectWorkspaceGraph(
      [node("moment"), node("duration", "duration"), node("relationship", "relationship"),
        node("missing", "missing")],
      [],
      null,
    );

    expect(graph.nodes.map(({ data }) => data.graphNode.kind))
      .toEqual(["moment", "duration", "relationship", "missing"]);
    expect(graph.nodes.find(({ id }) => id === "missing")).toMatchObject({
      selectable: false,
      focusable: false,
      selected: false,
    });
    expect(graph.nodes.filter(({ id }) => id !== "missing")
      .every((item) => item.selectable === false)).toBe(true);
  });
});
