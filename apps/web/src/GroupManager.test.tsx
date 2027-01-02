// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Doc, Id } from "../../../convex/_generated/dataModel";
import { GroupManager } from "./GroupManager";

const mocks = vi.hoisted(() => ({
  results: [] as Array<Record<string, unknown>>,
  status: "Exhausted",
  mutations: {} as Record<string, ReturnType<typeof vi.fn>>,
  loadMore: vi.fn(),
}));

vi.mock("convex/react", () => ({
  useMutation: (reference: Parameters<typeof getFunctionName>[0]) =>
    mocks.mutations[getFunctionName(reference)] ?? vi.fn(),
  usePaginatedQuery: () => ({
    results: mocks.results,
    status: mocks.status,
    isLoading: mocks.status === "LoadingFirstPage" ||
      mocks.status === "LoadingMore",
    loadMore: mocks.loadMore,
  }),
}));

const projectId = "project-1" as Id<"projects">;

function group(id: string, name: string): Doc<"groups"> {
  return {
    _id: id as Id<"groups">, _creationTime: 1, ownerId: "user-1" as Id<"users">,
    projectId, name, createdAt: 1, updatedAt: 1,
  };
}

afterEach(cleanup);

describe("GroupManager", () => {
  beforeEach(() => {
    mocks.results = [];
    mocks.status = "Exhausted";
    mocks.mutations = {};
    mocks.loadMore.mockReset();
  });

  it("renders and handles create, rename, and empty states", async () => {
    const create = vi.fn().mockResolvedValue(undefined);
    const rename = vi.fn().mockResolvedValue(undefined);
    mocks.mutations["groups:create"] = create;
    mocks.mutations["groups:rename"] = rename;
    mocks.results = [group("group-1", "Research")];
    render(<GroupManager projectId={projectId} />);

    const createInput = screen.getByRole("textbox", { name: "Group name" });
    fireEvent.change(createInput, { target: { value: "  Drafts  " } });
    fireEvent.click(screen.getByRole("button", { name: "Create group" }));
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({
        projectId,
        name: "Drafts",
      }),
    );

    const renameInput = screen.getByRole("textbox", { name: "Rename Research" });
    fireEvent.change(renameInput, { target: { value: "Sources" } });
    fireEvent.click(screen.getByRole("button", { name: "Rename Research" }));
    await waitFor(() =>
      expect(rename).toHaveBeenCalledWith({
        projectId,
        groupId: "group-1",
        name: "Sources",
      }),
    );
  });

  it("requires confirmation before deletion and reports failures", async () => {
    const failure = new Error("Group could not be deleted");
    const remove = vi.fn().mockRejectedValue(failure);
    mocks.mutations["groups:remove"] = remove;
    mocks.results = [group("group-1", "Research")];
    render(<GroupManager projectId={projectId} />);

    fireEvent.click(screen.getByRole("button", { name: "Delete Research" }));
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete group" }));

    await waitFor(() =>
      expect(remove).toHaveBeenCalledWith({
        projectId,
        groupId: "group-1",
      }),
    );
    expect((await within(screen.getByRole("dialog")).findByRole("alert")).textContent).toContain(
      "Group could not be deleted",
    );
    expect(
      screen.getByRole("button", { name: "Delete group" }).hasAttribute(
        "disabled",
      ),
    ).toBe(false);
  });

  it("loads all paginated groups automatically", async () => {
    mocks.status = "CanLoadMore";
    render(<GroupManager projectId={projectId} />);

    await waitFor(() => expect(mocks.loadMore).toHaveBeenCalledWith(25));
  });

  it("reports an empty name if a form is submitted despite its disabled button", () => {
    render(<GroupManager projectId={projectId} />);
    const input = screen.getByRole("textbox", { name: "Group name" });
    const form = input.closest("form");
    if (form === null) throw new Error("Missing group form");
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.submit(form);
    expect(screen.getByRole("alert").textContent).toContain("Group name cannot be empty.");
  });
});
