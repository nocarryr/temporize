// @vitest-environment jsdom
import { buildCanonicalTemporalModel } from "@temporize/engine";
import userEvent from "@testing-library/user-event";
import { cleanup, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Doc } from "../../../convex/_generated/dataModel";
import { filterWorkspaceItems, WorkspaceSidebar } from "./WorkspaceSidebar";
import type { WorkspaceItem } from "./workspaceModel";
import { useState } from "react";
import { afterEach } from "vitest";
import { projectWorkspace } from "./workspaceModel";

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

function ControlsHarness({
  items: workspaceItems,
  complete = true,
}: {
  items: readonly WorkspaceItem[];
  complete?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"created" | "name" | "type" | "chronology">("created");
  return <WorkspaceSidebar
    items={workspaceItems}
    selected={null}
    search={search}
    onSearchChange={setSearch}
    sort={sort}
    onSortChange={setSort}
    onSelect={() => undefined}
    onAdd={() => undefined}
    complete={complete}
    pending={false}
  />;
}

afterEach(cleanup);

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

  it("sorts chronology with Temporal dates and stable ties", () => {
    const datedMoment = (id: string, name: string, date: string, createdAt: number): Doc<"moments"> => ({
      _id: id as Doc<"moments">["_id"],
      _creationTime: createdAt,
      ownerId: "owner" as Doc<"moments">["ownerId"],
      projectId: "project" as Doc<"moments">["projectId"],
      timelineId: "timeline" as Doc<"moments">["timelineId"],
      entityId: id,
      name,
      createdAt,
      updatedAt: createdAt,
      specifications: [{
        id: `${id}-date`,
        kind: "exact",
        value: date,
        provenance: { kind: "authored" },
      }],
    });
    const dated = projectWorkspace({
      model: buildCanonicalTemporalModel({
        moments: [
          datedMoment("later", "Later", "2000-01-01", 1),
          datedMoment("earlier", "Earlier", "1999-01-01", 2),
        ],
        momentConstraints: [],
        durations: [],
        durationConstraints: [],
      }),
    }).items;
    dated.push(item("unpositioned", "Unpositioned", "Moment", 3));

    expect(filterWorkspaceItems(dated, "", "chronology").map((value) => value.key))
      .toEqual([
        '["moment","earlier"]',
        '["moment","later"]',
        "unpositioned",
      ]);
  });

  it("searches type and summary without regard to case or surrounding whitespace", () => {
    expect(filterWorkspaceItems(items, " BOUNDED ", "created").map((value) => value.key))
      .toEqual(["second"]);
    expect(filterWorkspaceItems(items, "moment", "created").map((value) => value.key))
      .toEqual(["first", "third"]);
  });

  it("distinguishes entity types and separates only visible inventory rows", async () => {
    const user = userEvent.setup();
    const typedItems: WorkspaceItem[] = [
      item("moment", "Anchor", "Moment", 1),
      { ...item("duration", "Delay", "Duration", 2),
        selection: { kind: "duration", id: "duration" as Doc<"durations">["_id"] } },
      { ...item("relation", "Link", "Duration relationship", 3),
        selection: { kind: "duration-relationship", id: "relation" as Doc<"durationConstraints">["_id"] } },
    ];
    const { container } = render(<ControlsHarness items={typedItems} />);

    expect(screen.getByText("Moment").getAttribute("data-variant")).toBe("moment");
    expect(screen.getByText("Duration").getAttribute("data-variant")).toBe("duration");
    expect(screen.getByText("Duration relationship").getAttribute("data-variant")).toBe("relationship");
    expect(container.querySelectorAll('.workspace-inventory [data-slot="separator"]')).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Search, sort, and filter options" }));
    await user.type(screen.getByLabelText("Search items"), "Delay");
    expect(screen.getByRole("button", { name: /Delay/ })).toBeTruthy();
    expect(container.querySelectorAll('.workspace-inventory [data-slot="separator"]')).toHaveLength(0);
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

  it("starts collapsed and toggles the controls from the keyboard", async () => {
    const user = userEvent.setup();
    render(<ControlsHarness items={items} />);
    const trigger = screen.getByRole("button", { name: "Search, sort, and filter options" });

    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.getAttribute("data-variant")).toBe("outline");
    expect(screen.queryByLabelText("Search items")).toBeNull();
    trigger.focus();
    await user.keyboard("{Enter}");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(trigger.getAttribute("data-variant")).toBe("default");
    expect(screen.getByLabelText("Search items")).toBeTruthy();
  });

  it("separates group controls into a keyboard-accessible tab and retains it when reopened", async () => {
    const user = userEvent.setup();
    render(<WorkspaceSidebar
      items={items} selected={null} search="" sort="created" complete pending={false}
      onSearchChange={() => undefined} onSortChange={() => undefined}
      onSelect={() => undefined} onAdd={() => undefined}
      groupFiltered groupControls={<button type="button">Group controls</button>}
    />);
    const trigger = screen.getByRole("button", { name: "Search, sort, and filter options" });
    expect(screen.queryByRole("button", { name: "Group controls" })).toBeNull();
    expect(trigger.getAttribute("data-variant")).toBe("default");
    expect(trigger.getAttribute("aria-description")).toBe("Group filters active");
    await user.click(trigger);
    const searchTab = screen.getByRole("tab", { name: "Search & sort" });
    const groupsTab = screen.getByRole("tab", { name: "Groups, filters active" });
    expect(searchTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByRole("button", { name: "Group controls" })).toBeNull();
    searchTab.focus();
    await user.keyboard("{ArrowRight}");
    expect(groupsTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("button", { name: "Group controls" })).toBeTruthy();
    expect(screen.queryByLabelText("Search items")).toBeNull();
    await user.click(trigger);
    expect(screen.queryByRole("button", { name: "Group controls" })).toBeNull();
    await user.click(trigger);
    expect(screen.getByRole("tab", { name: "Groups, filters active" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("button", { name: "Group controls" })).toBeTruthy();
  });

  it("keeps the add action label accessible with a decorative icon", async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    render(<WorkspaceSidebar
      items={items} selected={null} search="" sort="created" complete pending={false}
      onSearchChange={() => undefined} onSortChange={() => undefined}
      onSelect={() => undefined} onAdd={onAdd}
    />);
    const add = screen.getByRole("button", { name: "Add item" });
    const icon = add.querySelector("svg");

    expect(icon?.getAttribute("aria-hidden")).toBe("true");
    expect(icon?.getAttribute("data-icon")).toBe("inline-start");
    await user.click(add);
    expect(onAdd).toHaveBeenCalledOnce();
  });

  it("retains search and sort state when reopened", async () => {
    const user = userEvent.setup();
    render(<ControlsHarness items={items} />);
    const trigger = screen.getByRole("button", { name: "Search, sort, and filter options" });
    await user.click(trigger);
    await user.type(screen.getByLabelText("Search items"), "bounded");
    await user.selectOptions(screen.getByLabelText("Sort items"), "name");
    await user.click(trigger);
    await user.click(trigger);

    expect(screen.getByLabelText<HTMLInputElement>("Search items").value).toBe("bounded");
    expect(screen.getByLabelText<HTMLSelectElement>("Sort items").value).toBe("name");
  });

  it("sorts canonical items chronologically through the controls and retains the selection", async () => {
    const user = userEvent.setup();
    const datedMoment = (id: string, name: string, date: string, createdAt: number): Doc<"moments"> => ({
      _id: id as Doc<"moments">["_id"],
      _creationTime: createdAt,
      ownerId: "owner" as Doc<"moments">["ownerId"],
      projectId: "project" as Doc<"moments">["projectId"],
      timelineId: "timeline" as Doc<"moments">["timelineId"],
      entityId: id,
      name,
      createdAt,
      updatedAt: createdAt,
      specifications: [{
        id: `${id}-date`,
        kind: "exact",
        value: date,
        provenance: { kind: "authored" },
      }],
    });
    const datedItems = projectWorkspace({
      model: buildCanonicalTemporalModel({
        moments: [
          datedMoment("later", "Later", "2000-01-01", 1),
          datedMoment("earlier", "Earlier", "1999-01-01", 2),
        ],
        momentConstraints: [],
        durations: [],
        durationConstraints: [],
      }),
    }).items;
    const { container } = render(<ControlsHarness items={datedItems} />);
    const trigger = screen.getByRole("button", { name: "Search, sort, and filter options" });
    const inventoryNames = () =>
      [...container.querySelectorAll(".workspace-inventory-item .workspace-item-name")]
        .map((element) => element.textContent);

    expect(inventoryNames()).toEqual(["Later", "Earlier"]);
    await user.click(trigger);
    await user.selectOptions(screen.getByLabelText("Sort items"), "chronology");
    expect(inventoryNames()).toEqual(["Earlier", "Later"]);

    await user.click(trigger);
    await user.click(trigger);

    expect(screen.getByLabelText<HTMLSelectElement>("Sort items").value).toBe("chronology");
    expect(inventoryNames()).toEqual(["Earlier", "Later"]);
  });

  it("keeps loading warnings visible while controls are collapsed", () => {
    render(<ControlsHarness items={items} complete={false} />);

    expect(screen.getByRole("status").textContent).toContain("Loading workspace items");
    expect(screen.queryByLabelText("Search items")).toBeNull();
  });
});
