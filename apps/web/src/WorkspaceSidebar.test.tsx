import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Doc } from "../../../convex/_generated/dataModel";
import { filterWorkspaceItems, WorkspaceSidebar } from "./WorkspaceSidebar";
import type { WorkspaceItem } from "./workspaceModel";

function item(id: string, name: string, typeLabel: string, createdAt: number, summary = ""): WorkspaceItem {
  return {
    key: id,
    selection: { kind: "moment", id: id as Doc<"moments">["_id"] },
    name,
    typeLabel,
    createdAt,
    summary,
  };
}

describe("workspace inventory", () => {
  const items = [
    item("second", "Alpha", "Duration", 20, "bounded"),
    item("first", "Zeta", "Moment", 10, "unresolved"),
    item("third", "Beta", "Moment", 20, "specified"),
  ];

  it("sorts the mixed inventory and breaks creation-time ties deterministically", () => {
    expect(filterWorkspaceItems(items, "", "created").map((value) => value.key))
      .toEqual(["first", "second", "third"]);
    expect(filterWorkspaceItems(items, "", "name").map((value) => value.key))
      .toEqual(["second", "third", "first"]);
    expect(filterWorkspaceItems(items, "", "type").map((value) => value.key))
      .toEqual(["second", "first", "third"]);
  });

  it("searches type and summary without regard to case or surrounding whitespace", () => {
    expect(filterWorkspaceItems(items, " BOUNDED ", "created").map((value) => value.key))
      .toEqual(["second"]);
    expect(filterWorkspaceItems(items, "moment", "created").map((value) => value.key))
      .toEqual(["first", "third"]);
  });

  it("omits redundant relationship summaries while keeping them searchable", () => {
    const relationship: WorkspaceItem = {
      ...item("edge", "Start + Delay = End", "Duration relationship", 1),
      selection: { kind: "duration-relationship", id: "edge" as Doc<"durationConstraints">["_id"] },
      summary: "Start: Start; duration: Delay; end: End",
    };
    const markup = renderToStaticMarkup(<WorkspaceSidebar
      items={[relationship]} selected={null} search="" sort="created" complete pending={false}
      onSearchChange={() => undefined} onSortChange={() => undefined}
      onSelect={() => undefined} onAdd={() => undefined}
    />);

    expect(markup).toContain("Start + Delay = End");
    expect(markup).not.toContain(relationship.summary);
    expect(filterWorkspaceItems([relationship], "duration: delay", "created")).toEqual([relationship]);
  });
});
