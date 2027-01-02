// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { Doc, Id } from "../../../convex/_generated/dataModel";
import { WorkspaceGroupFilters } from "./WorkspaceGroupFilters";

const first = { _id: "first", name: "First" } as Doc<"groups">;
const second = { _id: "second", name: "Second" } as Doc<"groups">;
const empty = { _id: "empty", name: "Empty" } as Doc<"groups">;

function Example() {
  const [selected, setSelected] = useState<{
    groupIds: ReadonlySet<Id<"groups">>;
    unassigned: boolean;
  }>({ groupIds: new Set(), unassigned: false });
  return <WorkspaceGroupFilters
    groups={[first, second, empty]}
    available={{ groupIds: new Set([first._id, second._id]), unassigned: true }}
    selected={selected}
    onChange={setSelected}
    disabled={false}
  />;
}

afterEach(cleanup);

describe("workspace group filters", () => {
  it("offers represented groups, allows multiple selections, and clears to All", () => {
    render(<Example />);
    expect(screen.queryByLabelText("Empty")).toBeNull();
    fireEvent.click(screen.getByLabelText("First"));
    fireEvent.click(screen.getByLabelText("Unassigned"));
    expect(screen.getByLabelText("First")).toHaveProperty("checked", true);
    expect(screen.getByLabelText("Unassigned")).toHaveProperty("checked", true);
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByLabelText("First")).not.toHaveProperty("checked", true);
    expect(screen.getByLabelText("Unassigned")).not.toHaveProperty("checked", true);
  });

  it("returns to All when the final choice is deselected", () => {
    render(<Example />);
    fireEvent.click(screen.getByLabelText("Second"));
    fireEvent.click(screen.getByLabelText("Second"));
    expect(screen.getByRole("button", { name: "Clear filters" })).toHaveProperty("disabled", true);
  });
});
