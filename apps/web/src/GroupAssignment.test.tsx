// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Id } from "../../../convex/_generated/dataModel";
import { GroupAssignment } from "./GroupAssignment";

const mocks = vi.hoisted(() => ({
  results: [
    { _id: "group-1", name: "Research" },
    { _id: "group-2", name: "Drafts" },
  ] as Array<Record<string, unknown>>,
  mutations: {} as Record<string, ReturnType<typeof vi.fn>>,
}));

vi.mock("convex/react", () => ({
  useMutation: (reference: Parameters<typeof getFunctionName>[0]) =>
    mocks.mutations[getFunctionName(reference)] ?? vi.fn(),
  usePaginatedQuery: () => ({
    results: mocks.results,
    status: "Exhausted",
    isLoading: false,
    loadMore: vi.fn(),
  }),
}));

const projectId = "project-1" as Id<"projects">;

afterEach(cleanup);

describe("GroupAssignment", () => {
  beforeEach(() => {
    mocks.mutations = {};
  });

  it("assigns a moment and submits null when unassigned", async () => {
    const assignMoment = vi.fn().mockResolvedValue(undefined);
    mocks.mutations["groups:assignMoment"] = assignMoment;
    render(
      <GroupAssignment
        projectId={projectId}
        selection={{ kind: "moment", id: "moment-1" as Id<"moments"> }}
      />,
    );

    const select = screen.getByRole("combobox", { name: "Group for moment" });
    fireEvent.change(select, { target: { value: "group-2" } });
    await waitFor(() =>
      expect(assignMoment).toHaveBeenCalledWith({
        projectId,
        momentId: "moment-1",
        groupId: "group-2",
      }),
    );
    expect((select as HTMLSelectElement).value).toBe("group-2");

    fireEvent.change(select, { target: { value: "" } });
    await waitFor(() =>
      expect(assignMoment).toHaveBeenLastCalledWith({
        projectId,
        momentId: "moment-1",
        groupId: null,
      }),
    );
  });

  it("assigns a duration and exposes assignment errors", async () => {
    const assignDuration = vi.fn().mockRejectedValue(new Error("Assignment failed"));
    mocks.mutations["groups:assignDuration"] = assignDuration;
    render(
      <GroupAssignment
        projectId={projectId}
        selection={{ kind: "duration", id: "duration-1" as Id<"durations"> }}
        currentGroupId={"group-1" as Id<"groups">}
      />,
    );

    const select = screen.getByRole("combobox", { name: "Group for duration" });
    expect((select as HTMLSelectElement).value).toBe("group-1");
    fireEvent.change(select, { target: { value: "group-2" } });

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Assignment failed",
    );
    expect((select as HTMLSelectElement).value).toBe("group-1");
    expect(select.hasAttribute("disabled")).toBe(false);
  });
});
