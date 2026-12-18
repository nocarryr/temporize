// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Doc } from "../../../convex/_generated/dataModel";
import { useWorkspaceData } from "./useWorkspaceData";

const mocks = vi.hoisted((): {
  pages: Record<string, { results: never[]; status: string; loadMore: ReturnType<typeof vi.fn> }>;
} => ({ pages: {} }));

vi.mock("convex/react", () => ({
  usePaginatedQuery: (reference: Parameters<typeof getFunctionName>[0]) =>
    mocks.pages[getFunctionName(reference)],
}));

const project = { _id: "project" } as Doc<"projects">;
const timeline = { _id: "timeline" } as Doc<"timelines">;

function TestWorkspaceData() {
  const { complete } = useWorkspaceData(project, timeline);
  return <p>{complete ? "Complete" : "Incomplete"}</p>;
}

afterEach(cleanup);

describe("workspace pagination", () => {
  it("loads pages one stream at a time and reports completeness only when all are exhausted", () => {
    const moments = vi.fn();
    const orders = vi.fn();
    const page = (status: string, loadMore = vi.fn()) => ({ results: [], status, loadMore });
    mocks.pages = {
      "moments:list": page("CanLoadMore", moments),
      "momentConstraints:list": page("CanLoadMore", orders),
      "durations:list": page("Exhausted"),
      "durations:listConstraints": page("Exhausted"),
    };
    const view = render(<TestWorkspaceData />);
    expect(screen.getByText("Incomplete")).toBeTruthy();
    expect(moments).toHaveBeenCalledWith(25);
    expect(orders).not.toHaveBeenCalled();

    mocks.pages["moments:list"] = page("LoadingMore", moments);
    view.rerender(<TestWorkspaceData />);
    expect(orders).not.toHaveBeenCalled();

    mocks.pages["moments:list"] = page("Exhausted", moments);
    view.rerender(<TestWorkspaceData />);
    expect(orders).toHaveBeenCalledWith(25);
    expect(screen.getByText("Incomplete")).toBeTruthy();

    mocks.pages["momentConstraints:list"] = page("Exhausted", orders);
    view.rerender(<TestWorkspaceData />);
    expect(screen.getByText("Complete")).toBeTruthy();
  });
});
