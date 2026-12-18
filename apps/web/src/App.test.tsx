import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Doc, Id } from "../../../convex/_generated/dataModel";
import App, { TimelineManager } from "./App";

const queryState = vi.hoisted(() => ({
  results: [] as Array<Record<string, unknown>>,
  status: "Exhausted",
}));

vi.mock("@convex-dev/auth/react", () => ({
  useAuthActions: () => ({ signOut: vi.fn() }),
}));

vi.mock("@convex-dev/auth/methods/username-password/react", () => ({
  useSignInWithUsernamePassword: () => ({
    pending: false,
    signIn: vi.fn(),
  }),
  useSignUpWithUsernamePassword: () => ({
    pending: false,
    signUp: vi.fn(),
  }),
}));

vi.mock("convex/react", () => ({
  Authenticated: ({ children }: { children: ReactNode }) => children,
  AuthLoading: () => null,
  Unauthenticated: () => null,
  useConvex: () => ({ query: vi.fn() }),
  useMutation: () => vi.fn(),
  usePaginatedQuery: () => ({
    results: queryState.results,
    status: queryState.status,
    loadMore: vi.fn(),
  }),
}));

describe("App", () => {
  beforeEach(() => {
    queryState.results = [];
    queryState.status = "Exhausted";
  });

  it("renders the signed-in project workspace", () => {
    queryState.results = [
      {
        _id: "project-1",
        _creationTime: 1,
        ownerId: "user-1",
        name: "A project",
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const markup = renderToStaticMarkup(<App />);

    expect(markup).toContain("<h1>Temporize</h1>");
    expect(markup).toContain("Your projects");
    expect(markup).toContain('aria-label="Open A project"');
    expect(markup).toContain("Rename A project");
    expect(markup).toContain("Import project JSON");
  });

  it("renders accessible timeline management controls", () => {
    queryState.results = [
      {
        _id: "timeline-1",
        _creationTime: 2,
        ownerId: "user-1",
        projectId: "project-1",
        name: "Main timeline",
        createdAt: 2,
        updatedAt: 2,
      },
    ];
    const project: Doc<"projects"> = {
      _id: "project-1" as Id<"projects">,
      _creationTime: 1,
      ownerId: "user-1" as Id<"users">,
      name: "A project",
      createdAt: 1,
      updatedAt: 1,
    };

    const markup = renderToStaticMarkup(
      <TimelineManager project={project} onBack={vi.fn()} />,
    );

    expect(markup).toContain("Back to projects");
    expect(markup).toContain("Export project JSON");
    expect(markup).toContain("Create timeline");
    expect(markup).toContain("Timeline name");
    expect(markup).toContain("Rename Main timeline");
    expect(markup).toContain('aria-label="Rename Main timeline"');
    expect(markup).toContain('aria-label="Open Main timeline"');
    expect(markup).toContain('aria-label="Delete Main timeline"');
    expect(markup).toContain("Delete");
  });
});
